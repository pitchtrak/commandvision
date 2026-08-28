// Shared types for the Command Vision prototype.
// Kept intentionally small right now — only what Step 1 (upload) needs.
// Later steps (calibration, tracking, results) will extend this file rather
// than replace it, so the eventual /analyze-pitch API contract stays stable.

export type PitchVideoMeta = {
  fileName: string
  sizeBytes: number
  durationSeconds: number
  width: number
  height: number
}

export type PitchVideoUpload = {
  meta: PitchVideoMeta
  /** The original File — kept so Step 4 (processing) can upload it to the CV service. In-memory only, never persisted. */
  file: File
  objectUrl: string
  firstFrameDataUrl: string | null
}

// --- Calibration (Step 3) ---
// The camera is assumed stationary for the whole clip, so a single set of
// image-space reference points is valid across every frame — the user only
// has to place these once, and can scrub frames beforehand to find a moment
// where the plate/zone aren't obscured by the catcher or batter.

/** The 6 reference points the user places on a single frame. */
export type CalibrationPointId = 'plateLeft' | 'plateRight' | 'plateFront' | 'plateBack' | 'zoneTop' | 'zoneBottom'

/** Coordinates normalized to 0–1 of the frame's native width/height, so calibration stays valid regardless of display size. */
export type NormalizedPoint = { x: number; y: number }

export type CalibrationData = {
  /** Video timestamp (seconds) of the frame the points were placed on — for reference/re-editing only. */
  frameTimeSeconds: number
  points: Record<CalibrationPointId, NormalizedPoint>
  /** User-adjustable assumed strike zone height in inches, used to derive vertical inches-per-pixel scale. */
  zoneHeightInches: number
}

// --- Tracking / analysis result (Steps 4-5) ---
// Mirrors cv-service's TrackResponse (app/schemas.py). Field names are
// converted from snake_case to camelCase by the /api/command-vision/analyze
// route so the rest of the frontend never touches snake_case.

export type TrackedPoint = {
  frameIndex: number
  timeSeconds: number
  xPx: number
  yPx: number
  radiusPx: number
  confidence: number
  inferred: boolean
}

export type PlateCrossing = {
  timeSeconds: number
  xPx: number
  yPx: number
  /** Horizontal position in inches, relative to plate center. Negative = batter's left. */
  plateXInches: number
  /** Height in inches above the calibrated zone bottom. */
  plateYInches: number
  confidence: number
  /** True when the plate-crossing time fell outside the window of observed ball detections. */
  extrapolated: boolean
}

export type AnalysisResult = {
  success: boolean
  pitchDetected: boolean
  plateCrossing: PlateCrossing | null
  plateXInches: number | null
  plateYInches: number | null
  zone: number | null
  strike: boolean | null
  confidence: number | null
  fps: number | null
  framesAnalyzed: number
  directDetectionFrames: number
  inferredFrames: number
  points: TrackedPoint[]
  detections: TrackedPoint[]
  trajectory: Array<{ timeSeconds: number; xPx: number; yPx: number }>
  processingTimeMs: number
  warnings: string[]
  failure: { code: string; message: string; diagnostics: unknown } | null
}
