"""
Video ingestion + frame extraction.

Uses OpenCV's VideoCapture (backed by ffmpeg under the hood) rather than
shelling out to the ffmpeg CLI directly. Reasoning: Step 4 (ball tracking)
needs per-frame numpy arrays for blob detection / Kalman filtering anyway,
so reading frames through cv2 now means the extraction code and the future
tracking code share the same frame-access path instead of two separate
pipelines (ffmpeg-to-disk-images, then cv2.imread back).

Frames are decoded on demand and cached to disk as JPEGs the first time
they're requested, rather than eagerly dumping every frame on upload — a
120fps clip of a few seconds is still a few hundred frames, and most of the
prototype workflow (calibration) only ever needs frame 0.
"""
from __future__ import annotations

import shutil
import uuid
from pathlib import Path

import cv2
import numpy as np
from fastapi import HTTPException, UploadFile

from app.config import settings
from app.schemas import VideoMetadata


class VideoNotFoundError(Exception):
    pass


class FrameNotFoundError(Exception):
    pass


def _video_dir(video_id: str) -> Path:
    return settings.storage_dir / video_id


def _source_path(video_id: str) -> Path:
    video_dir = _video_dir(video_id)
    if not video_dir.exists():
        raise VideoNotFoundError(video_id)
    matches = list(video_dir.glob("source.*"))
    if not matches:
        raise VideoNotFoundError(video_id)
    return matches[0]


def _frame_cache_path(video_id: str, frame_index: int) -> Path:
    return _video_dir(video_id) / "frames" / f"{frame_index:06d}.jpg"


def validate_upload(file: UploadFile, size_bytes: int) -> None:
    ext = Path(file.filename or "").suffix.lower()
    content_type = (file.content_type or "").lower()
    if ext not in settings.allowed_extensions:
        raise HTTPException(
            status_code=400,
            detail={"code": "UNSUPPORTED_VIDEO_TYPE", "message": f"Unsupported file extension '{ext or 'unknown'}'. Allowed: {', '.join(settings.allowed_extensions)}"},
        )
    if content_type and content_type not in settings.allowed_mime_types:
        raise HTTPException(
            status_code=400,
            detail={"code": "UNSUPPORTED_VIDEO_MIME", "message": f"Unsupported video MIME type '{content_type}'."},
        )
    if size_bytes > settings.max_upload_bytes:
        raise HTTPException(
            status_code=413,
            detail={"code": "UPLOAD_TOO_LARGE", "message": f"File exceeds the {settings.max_upload_mb}MB limit."},
        )


def validate_metadata_limits(metadata: VideoMetadata) -> None:
    if metadata.duration_seconds > settings.max_duration_seconds:
        raise HTTPException(status_code=422, detail={"code": "VIDEO_TOO_LONG", "message": f"Video exceeds the {settings.max_duration_seconds:g}-second limit."})
    if metadata.frame_count > settings.max_frames:
        raise HTTPException(status_code=422, detail={"code": "TOO_MANY_FRAMES", "message": f"Video exceeds the {settings.max_frames}-frame limit."})


def _probe_metadata(path: Path) -> VideoMetadata:
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        cap.release()
        raise HTTPException(
            status_code=422,
            detail="Could not decode video. File may be corrupt or use an unsupported codec.",
        )

    fps = cap.get(cv2.CAP_PROP_FPS) or 0.0
    frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    cap.release()

    if fps <= 0 or frame_count <= 0 or width <= 0 or height <= 0:
        raise HTTPException(
            status_code=422,
            detail="Video metadata could not be read (fps/frame count/dimensions invalid).",
        )

    return VideoMetadata(
        duration_seconds=round(frame_count / fps, 3),
        width=width,
        height=height,
        fps=round(fps, 3),
        frame_count=frame_count,
    )


def _encode_jpeg_base64(frame: np.ndarray) -> str:
    import base64

    ok, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 88])
    if not ok:
        raise HTTPException(status_code=500, detail="Failed to encode frame as JPEG.")
    return base64.b64encode(buf.tobytes()).decode("ascii")


def read_frame(video_id: str, frame_index: int) -> np.ndarray:
    """Read a single frame by index, using the on-disk JPEG cache when present."""
    cache_path = _frame_cache_path(video_id, frame_index)
    if cache_path.exists():
        frame = cv2.imread(str(cache_path))
        if frame is not None:
            return frame

    source = _source_path(video_id)
    cap = cv2.VideoCapture(str(source))
    if not cap.isOpened():
        cap.release()
        raise VideoNotFoundError(video_id)

    cap.set(cv2.CAP_PROP_POS_FRAMES, frame_index)
    ok, frame = cap.read()
    cap.release()

    if not ok or frame is None:
        raise FrameNotFoundError(f"{video_id}:{frame_index}")

    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(cache_path), frame)
    return frame


def save_upload(file: UploadFile, contents: bytes) -> tuple[str, VideoMetadata, str, str | None]:
    """
    Persist an uploaded video, probe its metadata, and extract a first-frame
    thumbnail. Returns (video_id, metadata, first_frame_jpeg_base64, fps_warning).
    """
    video_id = uuid.uuid4().hex
    ext = Path(file.filename or "").suffix.lower()
    video_dir = _video_dir(video_id)
    video_dir.mkdir(parents=True, exist_ok=True)

    dest = video_dir / f"source{ext}"
    with open(dest, "wb") as f:
        f.write(contents)

    try:
        metadata = _probe_metadata(dest)
        first_frame = read_frame(video_id, 0)
    except HTTPException:
        shutil.rmtree(video_dir, ignore_errors=True)
        raise

    fps_warning = None
    if metadata.fps < settings.min_acceptable_fps:
        fps_warning = (
            f"Video is {metadata.fps:.0f} FPS, below the {settings.min_acceptable_fps:.0f} FPS "
            "recommended floor. Trajectory fitting accuracy may be reduced — see the camera "
            "setup guidance on the upload screen."
        )

    return video_id, metadata, _encode_jpeg_base64(first_frame), fps_warning


def get_frame_jpeg_bytes(video_id: str, frame_index: int) -> bytes:
    frame = read_frame(video_id, frame_index)
    ok, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 92])
    if not ok:
        raise HTTPException(status_code=500, detail="Failed to encode frame as JPEG.")
    return buf.tobytes()


def get_metadata(video_id: str) -> VideoMetadata:
    source = _source_path(video_id)
    return _probe_metadata(source)


def read_all_frames(video_id: str, max_frames: int = 2000) -> list[np.ndarray]:
    """Decode every frame of the source video, in order, for tracking.

    Bypasses the per-frame JPEG cache (tracking needs the full sequence once,
    not random access) and caps at `max_frames` as a safety limit against an
    oversized upload slipping past the byte-size check.
    """
    source = _source_path(video_id)
    cap = cv2.VideoCapture(str(source))
    if not cap.isOpened():
        cap.release()
        raise VideoNotFoundError(video_id)

    frames: list[np.ndarray] = []
    while len(frames) < max_frames:
        ok, frame = cap.read()
        if not ok:
            break
        frames.append(frame)
    cap.release()
    return frames


def delete_video(video_id: str) -> None:
    shutil.rmtree(_video_dir(video_id), ignore_errors=True)
