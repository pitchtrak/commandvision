import { PLATE_WIDTH_INCHES } from '@/lib/command-vision/calibration'
import type { PlateCrossing } from '@/lib/command-vision/types'

// Approximate softball radius (12" circumference ball ≈ 3.82" diameter), used
// only for the visual ball marker — the strike/ball call below is center-point
// only (no ball-radius leniency), a deliberate v1 simplification worth
// revisiting if this needs to match real umpire judgment.
export const BALL_RADIUS_INCHES = 1.9

export type PitchCall = {
  isStrike: boolean
  plateXInches: number
  plateYInches: number
  zoneHeightInches: number
  halfPlateWidthInches: number
}

export function derivePitchCall(plateCrossing: PlateCrossing, zoneHeightInches: number): PitchCall {
  const halfPlateWidthInches = PLATE_WIDTH_INCHES / 2
  const isStrike =
    plateCrossing.plateXInches >= -halfPlateWidthInches &&
    plateCrossing.plateXInches <= halfPlateWidthInches &&
    plateCrossing.plateYInches >= 0 &&
    plateCrossing.plateYInches <= zoneHeightInches

  return {
    isStrike,
    plateXInches: plateCrossing.plateXInches,
    plateYInches: plateCrossing.plateYInches,
    zoneHeightInches,
    halfPlateWidthInches,
  }
}
