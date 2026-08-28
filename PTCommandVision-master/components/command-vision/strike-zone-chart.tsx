import { PLATE_WIDTH_INCHES } from '@/lib/command-vision/calibration'
import { BALL_RADIUS_INCHES } from '@/lib/command-vision/pitch-call'
import { cn } from '@/lib/utils'

type StrikeZoneChartProps = {
  plateXInches: number
  plateYInches: number
  zoneHeightInches: number
  isStrike: boolean
}

const HALF_PLATE_WIDTH = PLATE_WIDTH_INCHES / 2
const MARGIN_INCHES = 7

/**
 * Catcher's-eye view of the strike zone with the pitch's plate-crossing point
 * plotted against it. World coords here follow calibration.ts: +x toward the
 * batter's right, +y up from the calibrated zone bottom — so this only has
 * to flip y for SVG (which grows downward) and can otherwise plot inches directly.
 */
export function StrikeZoneChart({ plateXInches, plateYInches, zoneHeightInches, isStrike }: StrikeZoneChartProps) {
  const minX = Math.min(-HALF_PLATE_WIDTH - MARGIN_INCHES, plateXInches - BALL_RADIUS_INCHES - 2)
  const maxX = Math.max(HALF_PLATE_WIDTH + MARGIN_INCHES, plateXInches + BALL_RADIUS_INCHES + 2)
  const minY = Math.min(-MARGIN_INCHES, plateYInches - BALL_RADIUS_INCHES - 2, 0)
  const maxY = Math.max(zoneHeightInches + MARGIN_INCHES, plateYInches + BALL_RADIUS_INCHES + 2)

  const viewW = maxX - minX
  const viewH = maxY - minY
  const toSvgY = (yInches: number) => maxY - yInches

  const zoneTopSvg = toSvgY(zoneHeightInches)
  const groundSvg = toSvgY(0)
  const ballSvgY = toSvgY(plateYInches)

  const ballColor = isStrike ? 'var(--accent)' : 'var(--destructive)'

  return (
    <svg
      viewBox={`${minX} ${minY} ${viewW} ${viewH}`}
      className="w-full"
      role="img"
      aria-label={`Pitch crossed the plate ${Math.abs(plateXInches).toFixed(1)} inches ${
        plateXInches >= 0 ? 'right' : 'left'
      } of center and ${plateYInches.toFixed(1)} inches above the zone bottom — called ${
        isStrike ? 'a strike' : 'a ball'
      }.`}
    >
      {/* Ground line */}
      <line
        x1={minX}
        x2={maxX}
        y1={groundSvg}
        y2={groundSvg}
        stroke="var(--border)"
        strokeWidth={0.15}
        strokeDasharray="1 1"
      />

      {/* Strike zone box + 3x3 grid */}
      <rect
        x={-HALF_PLATE_WIDTH}
        y={zoneTopSvg}
        width={PLATE_WIDTH_INCHES}
        height={zoneHeightInches}
        fill="none"
        stroke="var(--foreground)"
        strokeWidth={0.25}
      />
      {[1, 2].map((i) => (
        <line
          key={`v-${i}`}
          x1={-HALF_PLATE_WIDTH + (PLATE_WIDTH_INCHES / 3) * i}
          x2={-HALF_PLATE_WIDTH + (PLATE_WIDTH_INCHES / 3) * i}
          y1={zoneTopSvg}
          y2={groundSvg}
          stroke="var(--border)"
          strokeWidth={0.12}
        />
      ))}
      {[1, 2].map((i) => (
        <line
          key={`h-${i}`}
          x1={-HALF_PLATE_WIDTH}
          x2={HALF_PLATE_WIDTH}
          y1={zoneTopSvg + (zoneHeightInches / 3) * i}
          y2={zoneTopSvg + (zoneHeightInches / 3) * i}
          stroke="var(--border)"
          strokeWidth={0.12}
        />
      ))}

      {/* Pitch location */}
      <circle
        cx={plateXInches}
        cy={ballSvgY}
        r={BALL_RADIUS_INCHES}
        fill={ballColor}
        opacity={0.9}
        className={cn('transition-all')}
      />
      <line
        x1={plateXInches - BALL_RADIUS_INCHES * 1.8}
        x2={plateXInches + BALL_RADIUS_INCHES * 1.8}
        y1={ballSvgY}
        y2={ballSvgY}
        stroke={ballColor}
        strokeWidth={0.15}
      />
      <line
        x1={plateXInches}
        x2={plateXInches}
        y1={ballSvgY - BALL_RADIUS_INCHES * 1.8}
        y2={ballSvgY + BALL_RADIUS_INCHES * 1.8}
        stroke={ballColor}
        strokeWidth={0.15}
      />
    </svg>
  )
}
