"""Calibration math, ported from lib/command-vision/calibration.ts so the CV
service computes plate_x/plate_y in the exact same coordinate system the
frontend calibration preview uses.

World coordinates (inches), origin at the back-edge center of the plate:
  +x  toward the batter's right
  +z  (called "y" in the 2D Point2D pairs below) toward the pitcher
"""

from __future__ import annotations

from dataclasses import dataclass

from app.homography import Point2D, apply_homography, solve_homography

# Official NCAA/USA Softball home plate: 17" wide back edge, two 8.5" sides
# perpendicular to the back edge, then two 12" sides at 45 degrees converging
# to the front point. Back-edge-to-front-point depth works out to ~17" too.
PLATE_WIDTH_INCHES = 17.0
PLATE_DEPTH_INCHES = 17.0
DEFAULT_ZONE_HEIGHT_INCHES = 24.0

PLATE_WORLD_POINTS: dict[str, Point2D] = {
    "plateBack": (0.0, 0.0),
    "plateLeft": (-PLATE_WIDTH_INCHES / 2, 0.0),
    "plateRight": (PLATE_WIDTH_INCHES / 2, 0.0),
    "plateFront": (0.0, PLATE_DEPTH_INCHES),
}

CALIBRATION_POINT_IDS = ["plateLeft", "plateRight", "plateFront", "plateBack", "zoneTop", "zoneBottom"]


@dataclass
class CalibrationResult:
    # 9-element row-major homography mapping pixel coords -> ground-plane world inches (x, z).
    homography: list[float]
    vertical_inches_per_pixel: float
    # Pixel-space reference points, kept for the plate-width-at-calibration-frame
    # apparent-size baseline used by the tracking/plate-crossing solver.
    plate_left_px: Point2D
    plate_right_px: Point2D
    zone_top_px: Point2D
    zone_bottom_px: Point2D


def _to_pixel(point: dict[str, float], width: float, height: float) -> Point2D:
    return (point["x"] * width, point["y"] * height)


def compute_calibration_result(
    points: dict[str, dict[str, float]],
    frame_width: float,
    frame_height: float,
    zone_height_inches: float,
) -> CalibrationResult | None:
    """Mirrors calibration.ts's computeCalibrationResult. `points` maps each of
    the 6 CalibrationPointIds to a normalized {x, y} dict (0-1 of frame size).
    """
    if not all(pid in points for pid in CALIBRATION_POINT_IDS):
        return None
    if frame_width <= 0 or frame_height <= 0 or zone_height_inches <= 0:
        return None

    px = {pid: _to_pixel(points[pid], frame_width, frame_height) for pid in CALIBRATION_POINT_IDS}

    src = [px["plateLeft"], px["plateRight"], px["plateFront"], px["plateBack"]]
    dst = [
        PLATE_WORLD_POINTS["plateLeft"],
        PLATE_WORLD_POINTS["plateRight"],
        PLATE_WORLD_POINTS["plateFront"],
        PLATE_WORLD_POINTS["plateBack"],
    ]

    homography = solve_homography(src, dst)
    if homography is None:
        return None

    zone_pixel_height = abs(px["zoneBottom"][1] - px["zoneTop"][1])
    if zone_pixel_height < 1:
        return None
    vertical_inches_per_pixel = zone_height_inches / zone_pixel_height

    return CalibrationResult(
        homography=homography,
        vertical_inches_per_pixel=vertical_inches_per_pixel,
        plate_left_px=px["plateLeft"],
        plate_right_px=px["plateRight"],
        zone_top_px=px["zoneTop"],
        zone_bottom_px=px["zoneBottom"],
    )


def project_to_plate_inches(homography: list[float], pixel: Point2D) -> Point2D:
    return apply_homography(homography, pixel)
