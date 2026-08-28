"""Standalone Command Vision FastAPI/OpenCV service."""
from __future__ import annotations

import logging
import time
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from app.calibration import compute_calibration_result
from app.config import settings
from app.schemas import (
    AnalyzeFailureResponse,
    AnalyzeSuccessResponse,
    CalibrationPayload,
    ErrorResponse,
    FrameMetaResponse,
    REQUIRED_CALIBRATION_POINTS,
    StrikeZoneConfig,
    TrackingDiagnostics,
    TrackedPoint,
    VideoInfoResponse,
    VideoUploadResponse,
)
from app.tracking import track_pitch
from app.video_processing import (
    FrameNotFoundError,
    VideoNotFoundError,
    delete_video,
    get_frame_jpeg_bytes,
    get_metadata,
    read_all_frames,
    save_upload,
    validate_upload,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("command-vision")

app = FastAPI(
    title="Command Vision CV Service",
    version="0.2.0",
    description="Standalone OpenCV pitch-video analysis service.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins_list,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": "Invalid request payload.", "code": "VALIDATION_ERROR", "errors": exc.errors()})


@app.get("/health")
def health() -> dict:
    import cv2
    return {
        "status": "ok",
        "service": "command-vision-cv",
        "version": app.version,
        "opencv_version": cv2.__version__,
        "ffmpeg_backend": "available" if "FFMPEG" in cv2.getBuildInformation() else "unknown",
        "limits": {
            "max_upload_mb": settings.max_upload_mb,
            "max_duration_seconds": settings.max_duration_seconds,
            "max_frames": settings.max_frames,
        },
    }


async def _read_bounded_upload(file: UploadFile) -> bytes:
    validate_upload(file, 0)
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > settings.max_upload_bytes:
            raise HTTPException(status_code=413, detail={"code": "UPLOAD_TOO_LARGE", "message": f"File exceeds the {settings.max_upload_mb}MB limit."})
        chunks.append(chunk)
    validate_upload(file, total)
    if total == 0:
        raise HTTPException(status_code=400, detail={"code": "EMPTY_UPLOAD", "message": "The uploaded video is empty."})
    return b"".join(chunks)


def _validate_calibration(calibration: CalibrationPayload, width: int, height: int) -> None:
    missing = REQUIRED_CALIBRATION_POINTS - calibration.points.keys()
    if missing:
        raise HTTPException(status_code=422, detail={"code": "INVALID_CALIBRATION", "message": f"Missing calibration points: {', '.join(sorted(missing))}."})
    points = {key: point.model_dump() for key, point in calibration.points.items()}
    result = compute_calibration_result(points, width, height, calibration.zone_height_inches)
    if result is None:
        raise HTTPException(status_code=422, detail={"code": "INVALID_CALIBRATION", "message": "Calibration geometry is degenerate or cannot be solved."})


def _metadata_or_error(path: Path):
    from app.video_processing import _probe_metadata
    return _probe_metadata(path)


def _failure(code: str, message: str, diagnostics: TrackingDiagnostics, status: int = 200):
    return JSONResponse(status_code=status, content=AnalyzeFailureResponse(code=code, message=message, diagnostics=diagnostics).model_dump())


@app.post("/video-info", response_model=VideoInfoResponse, responses={400: {"model": ErrorResponse}, 413: {"model": ErrorResponse}, 422: {"model": ErrorResponse}})
async def video_info(file: UploadFile = File(...)) -> VideoInfoResponse:
    contents = await _read_bounded_upload(file)
    video_id = None
    started = time.perf_counter()
    try:
        video_id, metadata, _, _ = save_upload(file, contents)
        if metadata.duration_seconds > settings.max_duration_seconds:
            raise HTTPException(status_code=422, detail={"code": "VIDEO_TOO_LONG", "message": f"Video exceeds the {settings.max_duration_seconds:g}-second limit."})
        if metadata.frame_count > settings.max_frames:
            raise HTTPException(status_code=422, detail={"code": "TOO_MANY_FRAMES", "message": f"Video exceeds the {settings.max_frames}-frame limit."})
        return VideoInfoResponse(metadata=metadata, diagnostics={"processing_time_ms": round((time.perf_counter() - started) * 1000)})
    finally:
        if video_id:
            delete_video(video_id)


@app.post("/analyze-pitch", response_model=AnalyzeSuccessResponse | AnalyzeFailureResponse)
async def analyze_pitch(
    file: UploadFile = File(...),
    calibration: str = Form(...),
    strike_zone: str | None = Form(default=None),
):
    contents = await _read_bounded_upload(file)
    try:
        calibration_payload = CalibrationPayload.model_validate_json(calibration)
        zone_config = StrikeZoneConfig.model_validate_json(strike_zone) if strike_zone else StrikeZoneConfig()
        if zone_config.zone_height_inches is not None:
            calibration_payload.zone_height_inches = zone_config.zone_height_inches
    except Exception as exc:
        raise HTTPException(status_code=422, detail={"code": "INVALID_CALIBRATION", "message": "Calibration or strike-zone configuration is invalid.", "reason": str(exc)})

    video_id = None
    started = time.perf_counter()
    try:
        video_id, metadata, _, _ = save_upload(file, contents)
        if metadata.duration_seconds > settings.max_duration_seconds:
            return _failure("VIDEO_TOO_LONG", f"Video exceeds the {settings.max_duration_seconds:g}-second limit.", TrackingDiagnostics(frames_analyzed=metadata.frame_count), 422)
        if metadata.frame_count > settings.max_frames:
            return _failure("TOO_MANY_FRAMES", f"Video exceeds the {settings.max_frames}-frame limit.", TrackingDiagnostics(frames_analyzed=metadata.frame_count), 422)
        _validate_calibration(calibration_payload, metadata.width, metadata.height)
        calibration_result = compute_calibration_result({key: point.model_dump() for key, point in calibration_payload.points.items()}, metadata.width, metadata.height, calibration_payload.zone_height_inches)
        frames = read_all_frames(video_id, settings.max_frames)
        diagnostics = TrackingDiagnostics(frames_analyzed=len(frames))
        if len(frames) < 3:
            return _failure("VIDEO_DECODE_ERROR", "Not enough decodable frames were found in the uploaded video.", diagnostics)
        result = track_pitch(frames, metadata.fps, calibration_result)
        measured = [point for point in result.points if not point.inferred]
        inferred = [point for point in result.points if point.inferred]
        detections = [TrackedPoint(**point.__dict__) for point in result.points]
        diagnostics = TrackingDiagnostics(
            frames_analyzed=len(frames), candidate_detections=len(result.points), accepted_detections=len(measured),
            direct_detection_frames=len(measured), inferred_frames=len(inferred), warnings=result.warnings, detections=detections,
            trajectory=([{"time_seconds": p.time_seconds, "x_px": p.x_px, "y_px": p.y_px} for p in measured]),
            processing_time_ms=round((time.perf_counter() - started) * 1000),
        )
        if len(measured) < settings.min_measured_detections:
            return _failure("INSUFFICIENT_TRACK", "Not enough reliable softball observations to fit a trajectory.", diagnostics)
        if result.plate_crossing is None:
            return _failure("NO_PLATE_CROSSING", "A reliable front-of-home-plate crossing could not be solved from the observations.", diagnostics)
        if inferred and len(inferred) / max(len(result.points), 1) > settings.max_inferred_fraction:
            return _failure("INSUFFICIENT_TRACK", "Too much of the trajectory was inferred rather than directly observed.", diagnostics)
        crossing = result.plate_crossing
        return AnalyzeSuccessResponse(
            plate_x_inches=crossing.plate_x_inches, plate_y_inches=crossing.plate_y_inches,
            zone=None, strike=None, confidence=crossing.confidence, fps=metadata.fps,
            frames_analyzed=len(frames), direct_detection_frames=len(measured), inferred_frames=len(inferred),
            detections=detections, trajectory=diagnostics.trajectory, processing_time_ms=diagnostics.processing_time_ms,
            warnings=result.warnings,
        )
    finally:
        if video_id:
            delete_video(video_id)


# Compatibility helpers for the original upload/frame workflow.
@app.post("/videos", response_model=VideoUploadResponse)
async def upload_video(file: UploadFile = File(...)) -> VideoUploadResponse:
    contents = await _read_bounded_upload(file)
    video_id, metadata, first_frame_b64, fps_warning = save_upload(file, contents)
    return VideoUploadResponse(video_id=video_id, file_name=file.filename or "unknown", size_bytes=len(contents), metadata=metadata, first_frame_jpeg_base64=first_frame_b64, fps_warning=fps_warning)


@app.get("/videos/{video_id}/meta", response_model=FrameMetaResponse)
def video_meta(video_id: str, frame_index: int = 0) -> FrameMetaResponse:
    try:
        metadata = get_metadata(video_id)
    except VideoNotFoundError:
        raise HTTPException(status_code=404, detail="Video not found.")
    return FrameMetaResponse(video_id=video_id, frame_index=frame_index, frame_count=metadata.frame_count, width=metadata.width, height=metadata.height)


@app.get("/videos/{video_id}/frames/{frame_index}")
def video_frame(video_id: str, frame_index: int):
    try:
        return Response(content=get_frame_jpeg_bytes(video_id, frame_index), media_type="image/jpeg")
    except VideoNotFoundError:
        raise HTTPException(status_code=404, detail="Video not found.")
    except FrameNotFoundError:
        raise HTTPException(status_code=404, detail="Frame index out of range.")


@app.delete("/videos/{video_id}", status_code=204, response_model=None)
def remove_video(video_id: str) -> None:
    delete_video(video_id)

