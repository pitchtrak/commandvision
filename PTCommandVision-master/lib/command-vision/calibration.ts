import { applyHomography, solveHomography, type Point2D } from '@/lib/command-vision/homography'
import type { CalibrationData, CalibrationPointId, NormalizedPoint } from '@/lib/command-vision/types'

// Official NCAA/USA Softball home plate: 17" wide back edge, two 8.5" sides
// perpendicular to the back edge, then two 12" sides at 45° converging to the
// front point. Back-edge-to-front-point depth works out to ~17" as well.
export const PLATE_WIDTH_INCHES = 17
export const PLATE_DEPTH_INCHES = 17

export const DEFAULT_ZONE_HEIGHT_INCHES = 24

/** World coordinates (inches) for each plate reference point, origin at the back-edge center, +x toward the batter's right, +z toward the pitcher. */
export const PLATE_WORLD_POINTS: Record<'plateLeft' | 'plateRight' | 'plateFront' | 'plateBack', Point2D> = {
  plateBack: { x: 0, y: 0 },
  plateLeft: { x: -PLATE_WIDTH_INCHES / 2, y: 0 },
  plateRight: { x: PLATE_WIDTH_INCHES / 2, y: 0 },
  plateFront: { x: 0, y: PLATE_DEPTH_INCHES },
}

export type CalibrationStep = {
  id: CalibrationPointId
  order: number
  group: 'plate' | 'zone'
  label: string
  instruction: string
}

export const CALIBRATION_STEPS: CalibrationStep[] = [
  {
    id: 'plateLeft',
    order: 1,
    group: 'plate',
    label: 'Plate — left edge',
    instruction: "Click the left edge of home plate's back corner (batter's right-side box).",
  },
  {
    id: 'plateRight',
    order: 2,
    group: 'plate',
    label: 'Plate — right edge',
    instruction: "Click the right edge of home plate's back corner.",
  },
  {
    id: 'plateFront',
    order: 3,
    group: 'plate',
    label: 'Plate — front point',
    instruction: 'Click the front point of home plate, closest to the pitcher.',
  },
  {
    id: 'plateBack',
    order: 4,
    group: 'plate',
    label: 'Plate — back edge',
    instruction: "Click the center of home plate's back edge, closest to the catcher.",
  },
  {
    id: 'zoneTop',
    order: 5,
    group: 'zone',
    label: 'Zone — top',
    instruction: 'Click the top of the strike zone, above the plate. Drag to adjust for batter height.',
  },
  {
    id: 'zoneBottom',
    order: 6,
    group: 'zone',
    label: 'Zone — bottom',
    instruction: 'Click the bottom of the strike zone, above the plate. Drag to adjust for batter height.',
  },
]

export type CalibrationResult = {
  /** 9-element row-major homography mapping pixel coords -> ground-plane world inches (x, z). */
  homography: number[]
  verticalInchesPerPixel: number
  /** Pixel-space polygon (back → left → front → right) for drawing the plate outline overlay. */
  plateOutlinePx: Point2D[]
}

function toPixel(point: NormalizedPoint, width: number, height: number): Point2D {
  return { x: point.x * width, y: point.y * height }
}

/**
 * Computes the homography + vertical scale from a completed set of calibration
 * points. Returns null if any point is missing or the plate points are too
 * close to collinear/degenerate to solve reliably.
 */
export function computeCalibrationResult(
  points: Partial<Record<CalibrationPointId, NormalizedPoint>>,
  frameWidth: number,
  frameHeight: number,
  zoneHeightInches: number,
): CalibrationResult | null {
  const ids: CalibrationPointId[] = ['plateLeft', 'plateRight', 'plateFront', 'plateBack', 'zoneTop', 'zoneBottom']
  if (!ids.every((id) => points[id])) return null
  if (frameWidth <= 0 || frameHeight <= 0 || !Number.isFinite(zoneHeightInches) || zoneHeightInches <= 0) return null

  const px = {
    plateLeft: toPixel(points.plateLeft!, frameWidth, frameHeight),
    plateRight: toPixel(points.plateRight!, frameWidth, frameHeight),
    plateFront: toPixel(points.plateFront!, frameWidth, frameHeight),
    plateBack: toPixel(points.plateBack!, frameWidth, frameHeight),
    zoneTop: toPixel(points.zoneTop!, frameWidth, frameHeight),
    zoneBottom: toPixel(points.zoneBottom!, frameWidth, frameHeight),
  }

  const src: [Point2D, Point2D, Point2D, Point2D] = [px.plateLeft, px.plateRight, px.plateFront, px.plateBack]
  const dst: [Point2D, Point2D, Point2D, Point2D] = [
    PLATE_WORLD_POINTS.plateLeft,
    PLATE_WORLD_POINTS.plateRight,
    PLATE_WORLD_POINTS.plateFront,
    PLATE_WORLD_POINTS.plateBack,
  ]

  const homography = solveHomography(src, dst)
  if (!homography) return null

  const zonePixelHeight = Math.abs(px.zoneBottom.y - px.zoneTop.y)
  if (zonePixelHeight < 1) return null
  const verticalInchesPerPixel = zoneHeightInches / zonePixelHeight

  return {
    homography,
    verticalInchesPerPixel,
    plateOutlinePx: [px.plateBack, px.plateLeft, px.plateFront, px.plateRight],
  }
}

/** Convenience re-export so tracking code can project a pixel to plate-relative world inches without re-deriving the matrix. */
export function projectToPlateInches(homography: number[], pixel: Point2D): Point2D {
  return applyHomography(homography, pixel)
}

export function isCalibrationComplete(
  points: Partial<Record<CalibrationPointId, NormalizedPoint>>,
): points is CalibrationData['points'] {
  return CALIBRATION_STEPS.every((step) => Boolean(points[step.id]))
}
