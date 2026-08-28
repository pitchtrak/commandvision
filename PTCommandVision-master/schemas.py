from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class VideoMetadata(BaseModel):
    duration_seconds: float
    width: int
    height: int
    fps: float
    frame_count: int


class VideoUploadResponse(BaseModel):
    video_id: str
    file_name: str
    size_bytes: int
    metadata: VideoMetadata
    first_frame_jpeg_base64: str
    fps_warning: str | None = None


class FrameMetaResponse(BaseModel):
    video_id: str
    frame_index: int
    frame_count: int
    width: int
    height: int


class ErrorResponse(BaseModel):
    detail: str
    code: str | None = None


class NormalizedPoint(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)


REQUIRED_CALIBRATION_POINTS = {
    "plateLeft", "plateRight", "plateFront", "plateBack", "zoneTop", "zoneBottom"
}


class CalibrationPayload(BaseModel):
    frame_time_seconds: float = Field(ge=0)
    points: dict[str, NormalizedPoint]
    zone_height_inches: float = Field(default=24, gt=0, le=60)


class StrikeZoneConfig(BaseModel):
    zone_height_inches: float | None = Field(default=None, gt=0, le=60)


class TrackedPoint(BaseModel):
    frame_index: int
    time_seconds: float
    x_px: float
    y_px: float
    radius_px: float
    confidence: float
    inferred: bool


class PlateCrossingResult(BaseModel):
    time_seconds: float
    x_px: float
    y_px: float
    plate_x_inches: float
    plate_y_inches: float
    confidence: float
    extrapolated: bool


class TrackingDiagnostics(BaseModel):
    frames_analyzed: int = 0
    candidate_detections: int = 0
    accepted_detections: int = 0
    direct_detection_frames: int = 0
    inferred_frames: int = 0
    warnings: list[str] = Field(default_factory=list)
    detections: list[TrackedPoint] = Field(default_factory=list)
    trajectory: list[dict[str, float]] = Field(default_factory=list)
    processing_time_ms: int = 0


class VideoInfoResponse(BaseModel):
    success: bool = True
    metadata: VideoMetadata
    diagnostics: dict[str, Any] = Field(default_factory=dict)


class AnalyzeFailureResponse(BaseModel):
    success: bool = False
    pitch_detected: bool = False
    code: str
    message: str
    diagnostics: TrackingDiagnostics


class AnalyzeSuccessResponse(BaseModel):
    success: bool = True
    pitch_detected: bool = True
    plate_x_inches: float
    plate_y_inches: float
    zone: int | None = None
    strike: bool | None = None
    confidence: float
    fps: float
    frames_analyzed: int
    direct_detection_frames: int
    inferred_frames: int
    detections: list[TrackedPoint]
    trajectory: list[dict[str, float]]
    processing_time_ms: int
    warnings: list[str] = Field(default_factory=list)


TrackResponse = AnalyzeSuccessResponse


class CalibrationResponse(BaseModel):
    # Compatibility model retained for older clients.
    video_id: str
    points: list[TrackedPoint]
    plate_crossing: PlateCrossingResult | None
    warnings: list[str]

