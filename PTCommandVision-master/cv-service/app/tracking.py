"""Ball detection + tracking + plate-crossing trajectory solver.

Pipeline (per the architecture plan):
  1. Detect ball candidates per frame via frame-differencing + contour/blob
     analysis (fast, no ML dependency — a fastpitch softball is small, fast,
     and high-contrast against a stationary background, so this is a
     reasonable MVP before reaching for YOLO/TrackNet).
  2. Feed accepted detections into a Kalman filter (constant-velocity model)
     for outlier gating and gap-filling ("inferred" frames) — this does NOT
     replace the final trajectory fit, it just keeps the fit from ingesting
     spurious detections (birds, glove, catcher motion, etc).
  3. Fit smooth curves through the *measured* (non-inferred) points:
       x(t)        -> linear   (near-constant horizontal velocity)
       y(t)        -> quadratic (gravity-influenced vertical drop)
       1/radius(t) -> linear   (apparent radius grows ~ 1/distance, and
                                 distance closes at a roughly constant rate)
  4. Solve for the time t* where the fitted apparent radius equals the
     *expected* apparent radius of the ball AT the plate's depth (derived
     from the known plate width in inches vs. its measured width in pixels
     at the calibration frame — since the plate and the plate-crossing point
     are, by definition, at the same depth). This is the single-camera depth
     proxy called out as the biggest technical risk in the architecture plan.
  5. Evaluate x(t*), y(t*), map through the calibration homography + vertical
     scale to get plate_x_inches / plate_y_inches, with a confidence score
     derived from fit quality and how far t* had to be extrapolated.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import cv2
import numpy as np

from app.calibration import CalibrationResult, project_to_plate_inches

# Regulation 11" fastpitch softball circumference is ~11.5", giving a diameter
# of roughly 3.66". Used only to sanity-bound candidate detections — the
# actual plate-crossing depth solve is self-calibrating via plate width, so
# small errors here don't bias the final inches-per-pixel math.
BALL_DIAMETER_INCHES = 3.7

MIN_CANDIDATE_RADIUS_PX = 2.0
MAX_CANDIDATE_RADIUS_PX = 80.0
MIN_CIRCULARITY = 0.55
GATING_DISTANCE_PX = 120.0  # max jump allowed from Kalman prediction to accept a detection as "this" ball


@dataclass
class FramePoint:
    frame_index: int
    time_seconds: float
    x_px: float
    y_px: float
    radius_px: float
    confidence: float
    inferred: bool


@dataclass
class TrajectoryFit:
    x_coeffs: list[float]  # [slope, intercept], x(t) = x_coeffs[0]*t + x_coeffs[1]
    y_coeffs: list[float]  # [a, b, c], y(t) = a*t^2 + b*t + c
    inv_radius_coeffs: list[float]  # [slope, intercept], 1/r(t) = m*t + b
    x_r2: float
    y_r2: float
    inv_radius_r2: float
    t_min: float
    t_max: float
    n_points: int


@dataclass
class PlateCrossingResult:
    time_seconds: float
    frame_index_estimate: float
    x_px: float
    y_px: float
    plate_x_inches: float
    plate_y_inches: float
    confidence: float
    extrapolated: bool


@dataclass
class TrackingResult:
    points: list[FramePoint] = field(default_factory=list)
    fit: TrajectoryFit | None = None
    plate_crossing: PlateCrossingResult | None = None
    warnings: list[str] = field(default_factory=list)


def _detect_candidates(diff_gray: np.ndarray) -> list[tuple[float, float, float, float]]:
    """Returns (x, y, radius, circularity_score) for each plausible ball blob."""
    _, thresh = cv2.threshold(diff_gray, 25, 255, cv2.THRESH_BINARY)
    thresh = cv2.dilate(thresh, np.ones((3, 3), np.uint8), iterations=1)
    contours, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    candidates: list[tuple[float, float, float, float]] = []
    for c in contours:
        area = cv2.contourArea(c)
        if area < np.pi * MIN_CANDIDATE_RADIUS_PX**2:
            continue
        (x, y), radius = cv2.minEnclosingCircle(c)
        if radius < MIN_CANDIDATE_RADIUS_PX or radius > MAX_CANDIDATE_RADIUS_PX:
            continue
        circle_area = np.pi * radius**2
        circularity = area / circle_area if circle_area > 0 else 0.0
        if circularity < MIN_CIRCULARITY:
            continue
        candidates.append((float(x), float(y), float(radius), float(circularity)))
    return candidates


def _make_kalman() -> cv2.KalmanFilter:
    kf = cv2.KalmanFilter(4, 2)
    kf.measurementMatrix = np.array([[1, 0, 0, 0], [0, 1, 0, 0]], dtype=np.float32)
    kf.transitionMatrix = np.array(
        [[1, 0, 1, 0], [0, 1, 0, 1], [0, 0, 1, 0], [0, 0, 0, 1]], dtype=np.float32
    )
    kf.processNoiseCov = np.eye(4, dtype=np.float32) * 1e-1
    kf.measurementNoiseCov = np.eye(2, dtype=np.float32) * 2.0
    return kf


def _seed_kalman(kf: cv2.KalmanFilter, x: float, y: float) -> None:
    """Seeds the filter directly from the first real detection instead of
    running predict()/correct() against a meaningless (0, 0, 0, 0) prior.

    Running correct() from a zero prior is a classic Kalman pitfall here: the
    transition matrix's position<-velocity coupling means a large uniform
    errorCovPost still lets a *single* correction inject spurious velocity —
    it partially reads the jump from (0, 0) to the real position as if it
    were real motion, sending later predictions rocketing off in that
    direction. Seeding statePost directly (position from the measurement,
    velocity unknown) avoids that: velocity is only ever estimated from two
    or more real consecutive measurements, which is the only data that can
    actually support a velocity estimate.
    """
    kf.statePost = np.array([[x], [y], [0.0], [0.0]], dtype=np.float32)
    kf.errorCovPost = np.diag([4.0, 4.0, 1e4, 1e4]).astype(np.float32)


def _build_background_model(grays: list[np.ndarray]) -> np.ndarray:
    """Median image across a sample of frames — robust to the ball passing
    through any single pixel only briefly, since the camera is stationary and
    everything except the ball (and minor motion like the catcher) is static.

    Diffing each frame against this *static* background — instead of against
    the previous frame — is what keeps each detected blob a solid ball-shaped
    region. Differencing against the previous frame instead produces two thin
    crescent-shaped "uncovered/newly-covered" slivers whenever the ball moves
    more than a fraction of its own radius per frame (the normal case for a
    genuinely fast pitch), which fails the circularity screen far more often
    than a real ball silhouette would.
    """
    sample_idx = np.linspace(0, len(grays) - 1, num=min(25, len(grays)), dtype=int)
    stack = np.stack([grays[i] for i in sample_idx], axis=0)
    return np.median(stack, axis=0).astype(np.uint8)


def detect_and_track(frames: list[np.ndarray], fps: float) -> list[FramePoint]:
    """Runs background-model differencing detection + Kalman gating/gap-fill."""
    if len(frames) < 3:
        return []

    grays = [cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) if f.ndim == 3 else f for f in frames]
    grays = [cv2.GaussianBlur(g, (5, 5), 0) for g in grays]
    background = _build_background_model(grays)

    kf = _make_kalman()
    initialized = False
    results: list[FramePoint] = []

    for i in range(1, len(grays)):
        diff = cv2.absdiff(grays[i], background)
        candidates = _detect_candidates(diff)

        predicted = kf.predict()
        pred_x, pred_y = float(predicted[0]), float(predicted[1])

        chosen: tuple[float, float, float, float] | None = None
        if not initialized:
            # No prior — pick the most circular, reasonably sized candidate.
            if candidates:
                chosen = max(candidates, key=lambda c: c[3])
        elif candidates:
            in_range = [c for c in candidates if np.hypot(c[0] - pred_x, c[1] - pred_y) <= GATING_DISTANCE_PX]
            if in_range:
                chosen = min(in_range, key=lambda c: np.hypot(c[0] - pred_x, c[1] - pred_y))

        t = i / fps
        if chosen is not None:
            x, y, radius, circularity = chosen
            if not initialized:
                _seed_kalman(kf, x, y)
            else:
                measurement = np.array([[np.float32(x)], [np.float32(y)]])
                kf.correct(measurement)
            initialized = True
            results.append(
                FramePoint(
                    frame_index=i,
                    time_seconds=t,
                    x_px=x,
                    y_px=y,
                    radius_px=radius,
                    confidence=min(1.0, circularity),
                    inferred=False,
                )
            )
        elif initialized:
            # Gap-fill from the Kalman prediction only — not used in the final
            # polynomial fit (which only trusts real detections), but keeps
            # the filter's internal state coherent across brief occlusions.
            results.append(
                FramePoint(
                    frame_index=i,
                    time_seconds=t,
                    x_px=pred_x,
                    y_px=pred_y,
                    radius_px=0.0,
                    confidence=0.0,
                    inferred=True,
                )
            )

    return results


def fit_trajectory(points: list[FramePoint]) -> TrajectoryFit | None:
    measured = [p for p in points if not p.inferred]
    if len(measured) < 4:
        return None

    t = np.array([p.time_seconds for p in measured])
    x = np.array([p.x_px for p in measured])
    y = np.array([p.y_px for p in measured])
    inv_r = np.array([1.0 / p.radius_px if p.radius_px > 0.5 else np.nan for p in measured])

    def r2(actual: np.ndarray, predicted: np.ndarray) -> float:
        ss_res = float(np.sum((actual - predicted) ** 2))
        ss_tot = float(np.sum((actual - np.mean(actual)) ** 2))
        return 1.0 - ss_res / ss_tot if ss_tot > 1e-9 else 0.0

    x_coeffs = np.polyfit(t, x, 1)
    x_r2 = r2(x, np.polyval(x_coeffs, t))

    y_coeffs = np.polyfit(t, y, 2)
    y_r2 = r2(y, np.polyval(y_coeffs, t))

    valid = ~np.isnan(inv_r)
    if valid.sum() >= 3:
        inv_r_coeffs = np.polyfit(t[valid], inv_r[valid], 1)
        inv_r_r2 = r2(inv_r[valid], np.polyval(inv_r_coeffs, t[valid]))
    else:
        inv_r_coeffs = np.array([0.0, float(np.nanmean(inv_r)) if valid.any() else 0.0])
        inv_r_r2 = 0.0

    return TrajectoryFit(
        x_coeffs=x_coeffs.tolist(),
        y_coeffs=y_coeffs.tolist(),
        inv_radius_coeffs=inv_r_coeffs.tolist(),
        x_r2=x_r2,
        y_r2=y_r2,
        inv_radius_r2=inv_r_r2,
        t_min=float(t.min()),
        t_max=float(t.max()),
        n_points=len(measured),
    )


def solve_plate_crossing(
    fit: TrajectoryFit,
    calibration: CalibrationResult,
) -> tuple[PlateCrossingResult | None, list[str]]:
    warnings: list[str] = []

    plate_width_px = abs(calibration.plate_right_px[0] - calibration.plate_left_px[0])
    if plate_width_px < 1:
        return None, ["Plate width at calibration frame is too small to derive an apparent-size reference."]

    from app.calibration import PLATE_WIDTH_INCHES

    expected_radius_px = (BALL_DIAMETER_INCHES / PLATE_WIDTH_INCHES) * plate_width_px / 2

    m, b = fit.inv_radius_coeffs
    if abs(m) < 1e-9:
        return None, ["Ball's apparent size doesn't change enough across the clip to solve for plate depth."]

    inv_target = 1.0 / expected_radius_px
    t_star = (inv_target - b) / m

    extrapolated = t_star < fit.t_min or t_star > fit.t_max
    if extrapolated:
        warnings.append(
            "Plate-crossing time falls outside the observed detection window — result is extrapolated "
            "and less reliable. Try a clip that keeps the ball in frame closer to the plate."
        )

    x_star = float(np.polyval(fit.x_coeffs, t_star))
    y_star = float(np.polyval(fit.y_coeffs, t_star))

    plate_x_in, _ = project_to_plate_inches(calibration.homography, (x_star, y_star))
    zone_bottom_y = calibration.zone_bottom_px[1]
    plate_y_in = (zone_bottom_y - y_star) * calibration.vertical_inches_per_pixel

    fit_quality = (fit.x_r2 + fit.y_r2 + fit.inv_radius_r2) / 3
    confidence = max(0.0, min(1.0, fit_quality * (0.6 if extrapolated else 1.0)))

    if fit.n_points < 8:
        warnings.append(f"Only {fit.n_points} confident detections — trajectory fit may be noisy.")
        confidence *= 0.75

    result = PlateCrossingResult(
        time_seconds=t_star,
        frame_index_estimate=t_star * (fit.n_points / max(fit.t_max - fit.t_min, 1e-6)),
        x_px=x_star,
        y_px=y_star,
        plate_x_inches=plate_x_in,
        plate_y_inches=plate_y_in,
        confidence=confidence,
        extrapolated=extrapolated,
    )
    return result, warnings


def track_pitch(frames: list[np.ndarray], fps: float, calibration: CalibrationResult) -> TrackingResult:
    result = TrackingResult()
    points = detect_and_track(frames, fps)
    result.points = points

    measured_count = sum(1 for p in points if not p.inferred)
    if measured_count < 4:
        result.warnings.append(
            f"Only detected the ball in {measured_count} frame(s) — not enough to fit a trajectory. "
            "Check lighting/contrast against the background, or confirm the ball stays in frame."
        )
        return result

    fit = fit_trajectory(points)
    if fit is None:
        result.warnings.append("Trajectory fit failed despite having detections — this shouldn't normally happen.")
        return result
    result.fit = fit

    crossing, warnings = solve_plate_crossing(fit, calibration)
    result.plate_crossing = crossing
    result.warnings.extend(warnings)
    return result
