'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, ChevronLeft, RotateCcw, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { WorkflowStepper } from '@/components/command-vision/workflow-stepper'
import { useCommandVision } from '@/lib/command-vision/command-vision-context'
import {
  CALIBRATION_STEPS,
  DEFAULT_ZONE_HEIGHT_INCHES,
  computeCalibrationResult,
  isCalibrationComplete,
} from '@/lib/command-vision/calibration'
import type { CalibrationPointId, NormalizedPoint } from '@/lib/command-vision/types'

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return '0.00s'
  return `${seconds.toFixed(2)}s`
}

export function CalibrationView() {
  const router = useRouter()
  const { upload, calibration, setCalibration } = useCommandVision()

  const [points, setPoints] = useState<Partial<Record<CalibrationPointId, NormalizedPoint>>>(
    calibration?.points ?? {},
  )
  const [order, setOrder] = useState<CalibrationPointId[]>(
    calibration ? CALIBRATION_STEPS.map((s) => s.id).filter((id) => calibration.points[id]) : [],
  )
  const [zoneHeightInches, setZoneHeightInches] = useState(
    calibration?.zoneHeightInches ?? DEFAULT_ZONE_HEIGHT_INCHES,
  )
  const [frameTimeSeconds, setFrameTimeSeconds] = useState(calibration?.frameTimeSeconds ?? 0.05)
  const [draggingId, setDraggingId] = useState<CalibrationPointId | null>(null)
  const [saved, setSaved] = useState(false)

  const videoRef = useRef<HTMLVideoElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  // Keep the paused preview frame in sync with the scrub position. Existing
  // points stay valid across scrubs — the camera is stationary, so image
  // coordinates don't change from frame to frame.
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    if (Math.abs(video.currentTime - frameTimeSeconds) > 0.005) {
      video.currentTime = frameTimeSeconds
    }
  }, [frameTimeSeconds])

  const nextStep = useMemo(() => CALIBRATION_STEPS.find((step) => !points[step.id]) ?? null, [points])
  const complete = isCalibrationComplete(points)

  const result = useMemo(() => {
    if (!upload || !complete) return null
    return computeCalibrationResult(points, upload.meta.width, upload.meta.height, zoneHeightInches)
  }, [upload, complete, points, zoneHeightInches])

  const placePoint = useCallback((id: CalibrationPointId, point: NormalizedPoint) => {
    setPoints((prev) => ({ ...prev, [id]: point }))
    setOrder((prev) => (prev.includes(id) ? prev : [...prev, id]))
    setSaved(false)
  }, [])

  const clampToUnit = (v: number) => Math.min(1, Math.max(0, v))

  const pointFromEvent = useCallback((e: { clientX: number; clientY: number }): NormalizedPoint | null => {
    const container = containerRef.current
    if (!container) return null
    const rect = container.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    return {
      x: clampToUnit((e.clientX - rect.left) / rect.width),
      y: clampToUnit((e.clientY - rect.top) / rect.height),
    }
  }, [])

  const handleOverlayClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!nextStep) return
      const point = pointFromEvent(e)
      if (point) placePoint(nextStep.id, point)
    },
    [nextStep, pointFromEvent, placePoint],
  )

  const handleMarkerPointerDown = useCallback((id: CalibrationPointId, e: React.PointerEvent) => {
    e.stopPropagation()
    e.preventDefault()
    setDraggingId(id)
  }, [])

  useEffect(() => {
    if (!draggingId) return

    const handleMove = (e: PointerEvent) => {
      const point = pointFromEvent(e)
      if (point) placePoint(draggingId, point)
    }
    const handleUp = () => setDraggingId(null)

    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp)
    return () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
    }
  }, [draggingId, pointFromEvent, placePoint])

  const handleUndo = useCallback(() => {
    setOrder((prev) => {
      if (prev.length === 0) return prev
      const last = prev[prev.length - 1]
      setPoints((pts) => {
        const next = { ...pts }
        delete next[last]
        return next
      })
      setSaved(false)
      return prev.slice(0, -1)
    })
  }, [])

  const handleReset = useCallback(() => {
    setPoints({})
    setOrder([])
    setSaved(false)
  }, [])

  const handleSave = useCallback(() => {
    if (!result || !complete) return
    setCalibration({
      frameTimeSeconds,
      points: points as Record<CalibrationPointId, NormalizedPoint>,
      zoneHeightInches,
    })
    setSaved(true)
    router.push('/process')
  }, [result, complete, frameTimeSeconds, points, zoneHeightInches, setCalibration, router])

  if (!upload) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col items-center justify-center gap-4 px-4 text-center">
        <p className="text-sm text-muted-foreground">
          No pitch video loaded yet. Upload a video first to begin calibration.
        </p>
        <Button onClick={() => router.push('/')}>
          <ChevronLeft className="size-4" aria-hidden="true" />
          Back to upload
        </Button>
      </main>
    )
  }

  const orderedPlaced = CALIBRATION_STEPS.filter((step) => points[step.id])

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-col gap-4">
        <button
          type="button"
          onClick={() => router.push('/')}
          className="flex items-center gap-1 self-start text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="size-3.5" aria-hidden="true" />
          Back to upload
        </button>
        <WorkflowStepper activeIndex={1} />
      </header>

      <section aria-labelledby="calibrate-heading" className="flex flex-col gap-4">
        <div>
          <h2 id="calibrate-heading" className="text-xl font-medium text-balance">
            Calibrate plate &amp; strike zone
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Place all 6 reference points. The camera is stationary, so points stay valid on any
            frame — scrub below if the plate is blocked.
          </p>
        </div>

        {/* Video + click overlay */}
        <div
          ref={containerRef}
          onClick={handleOverlayClick}
          style={{ aspectRatio: `${upload.meta.width} / ${upload.meta.height}` }}
          className={cn(
            'relative w-full overflow-hidden rounded-lg border border-border bg-black',
            nextStep ? 'cursor-crosshair' : 'cursor-default',
          )}
        >
          <video
            ref={videoRef}
            src={upload.objectUrl}
            muted
            playsInline
            preload="auto"
            className="pointer-events-none absolute inset-0 size-full"
          />

          {/* Plate outline + zone rectangle preview */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 size-full"
          >
            {points.plateBack && points.plateLeft && points.plateFront && points.plateRight && (
              <polygon
                points={[points.plateBack, points.plateLeft, points.plateFront, points.plateRight]
                  .map((p) => `${p.x * 100},${p.y * 100}`)
                  .join(' ')}
                fill="oklch(0.76 0.16 63 / 0.15)"
                stroke="oklch(0.76 0.16 63)"
                strokeWidth={0.4}
              />
            )}
            {points.zoneTop && points.zoneBottom && points.plateLeft && points.plateRight && (
              <rect
                x={Math.min(points.plateLeft.x, points.plateRight.x) * 100}
                y={Math.min(points.zoneTop.y, points.zoneBottom.y) * 100}
                width={Math.abs(points.plateRight.x - points.plateLeft.x) * 100}
                height={Math.abs(points.zoneBottom.y - points.zoneTop.y) * 100}
                fill="oklch(0.72 0.11 195 / 0.12)"
                stroke="oklch(0.72 0.11 195)"
                strokeWidth={0.4}
              />
            )}
          </svg>

          {/* Point markers */}
          {CALIBRATION_STEPS.map((step) => {
            const point = points[step.id]
            if (!point) return null
            const isZone = step.group === 'zone'
            return (
              <button
                key={step.id}
                type="button"
                aria-label={`${step.label} — drag to adjust`}
                onPointerDown={(e) => handleMarkerPointerDown(step.id, e)}
                onClick={(e) => e.stopPropagation()}
                style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
                className={cn(
                  'absolute flex size-5 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center rounded-full border-2 text-[9px] font-bold shadow-sm active:cursor-grabbing',
                  isZone
                    ? 'border-accent bg-accent/90 text-accent-foreground'
                    : 'border-primary bg-primary/90 text-primary-foreground',
                )}
              >
                {step.order}
              </button>
            )
          })}

          {!points.plateLeft && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40">
              <p className="rounded-md bg-background/90 px-3 py-1.5 text-xs text-foreground">
                Video paused for calibration — click to place points
              </p>
            </div>
          )}
        </div>

        {/* Frame scrub */}
        <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-3">
          <div className="flex items-center justify-between">
            <Label htmlFor="frame-scrub" className="text-xs text-muted-foreground">
              Scrub frame (plate obscured? try another moment)
            </Label>
            <span className="font-mono text-xs text-muted-foreground">{formatTime(frameTimeSeconds)}</span>
          </div>
          <input
            id="frame-scrub"
            type="range"
            min={0}
            max={Math.max(upload.meta.durationSeconds, 0.1)}
            step={0.01}
            value={frameTimeSeconds}
            onChange={(e) => setFrameTimeSeconds(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-secondary accent-primary"
          />
        </div>

        {/* Step progress */}
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {CALIBRATION_STEPS.map((step) => {
              const isPlaced = Boolean(points[step.id])
              const isCurrent = nextStep?.id === step.id
              return (
                <Badge
                  key={step.id}
                  variant={isPlaced ? 'default' : 'secondary'}
                  className={cn(
                    'font-mono text-[10px]',
                    isCurrent && 'ring-1 ring-primary ring-offset-1 ring-offset-background',
                  )}
                >
                  {isPlaced && <Check className="mr-1 size-2.5" aria-hidden="true" />}
                  {step.order}. {step.label.replace(/^(Plate|Zone) — /, '')}
                </Badge>
              )
            })}
          </div>
          {nextStep ? (
            <p className="text-sm leading-relaxed text-foreground">{nextStep.instruction}</p>
          ) : (
            <p className="text-sm leading-relaxed text-foreground">
              All 6 points placed. Drag any marker to fine-tune, or adjust the zone height below.
            </p>
          )}
        </div>

        {/* Zone height */}
        <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-card p-3">
          <div className="flex flex-col gap-0.5">
            <Label htmlFor="zone-height" className="text-sm text-foreground">
              Assumed strike zone height
            </Label>
            <p className="text-xs text-muted-foreground">Used to derive vertical inches-per-pixel scale.</p>
          </div>
          <div className="flex items-center gap-1.5">
            <Input
              id="zone-height"
              type="number"
              min={12}
              max={48}
              step={1}
              value={zoneHeightInches}
              onChange={(e) => {
                setZoneHeightInches(Number(e.target.value) || DEFAULT_ZONE_HEIGHT_INCHES)
                setSaved(false)
              }}
              className="w-20 text-right font-mono"
            />
            <span className="text-xs text-muted-foreground">in</span>
          </div>
        </div>

        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={handleUndo} disabled={orderedPlaced.length === 0}>
            <Undo2 className="size-3.5" aria-hidden="true" />
            Undo point
          </Button>
          <Button variant="secondary" size="sm" onClick={handleReset} disabled={orderedPlaced.length === 0}>
            <RotateCcw className="size-3.5" aria-hidden="true" />
            Reset all
          </Button>
        </div>

        {complete && !result && (
          <p role="alert" className="text-sm text-destructive">
            These points are too close together to calibrate reliably. Reset and try again with
            points spread further apart.
          </p>
        )}
      </section>

      <div className="mt-auto flex flex-col gap-2">
        <Button size="lg" disabled={!result} onClick={handleSave} className="h-12 w-full text-base">
          {saved ? (
            <>
              <Check className="size-4" aria-hidden="true" />
              Saved — starting analysis…
            </>
          ) : (
            'Save calibration & analyze pitch'
          )}
        </Button>
      </div>
    </main>
  )
}
