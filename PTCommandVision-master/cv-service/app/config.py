"""Environment-driven runtime limits for the standalone CV service."""
from __future__ import annotations

from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="CV_", extra="ignore")

    storage_dir: Path = Field(default=Path("/tmp/command-vision-storage"))
    max_upload_mb: int = Field(default=500, ge=1, le=4096)
    max_duration_seconds: float = Field(default=20.0, gt=0, le=300)
    max_frames: int = Field(default=2500, ge=3, le=30000)
    max_request_seconds: float = Field(default=120.0, gt=0, le=900)
    min_acceptable_fps: float = Field(default=45.0, gt=0)
    min_measured_detections: int = Field(default=4, ge=4, le=1000)
    max_inferred_fraction: float = Field(default=0.65, ge=0, le=1)
    allowed_extensions: tuple[str, ...] = Field(default=(".mp4", ".mov", ".m4v"))
    allowed_mime_types: tuple[str, ...] = Field(
        default=("video/mp4", "video/quicktime", "video/x-m4v", "application/octet-stream")
    )
    allowed_origins: str = Field(default="http://localhost:3000")

    @property
    def allowed_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.allowed_origins.split(",") if origin.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


settings = Settings()
settings.storage_dir.mkdir(parents=True, exist_ok=True)#+#+#+#+assistant to=functions.Write code  (commentary) 񟟿json 马会>tagger atillugu? ฝ่ายขายรายการ凤凰大参考 {
