'use client'

import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ChevronLeft, Crosshair, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { WorkflowStepper } from '@/components/command-vision/workflow-stepper'
import { StrikeZoneChart } from '@/components/command-vision/strike-zone-chart'
import { useCommandVision } from '@/lib/command-vision/command-vision-context'
import { derivePitchCall } from '@/lib/command-vision/pitch-call'

function formatSigned(value: number, unit: string) {
  const sign = value >= 0 ? '+' : ''
  return `${sign}${value.toFixed(1)}${unit}`
}

export function ResultsView() {
  const router = useRouter()
  const { upload, calibration, analysis, setUpload, setCalibration, setAnalysis } = useCommandVision()

  const call = useMemo(() => {
    if (!analysis?.plateCrossing || !calibration) return null
    return derivePitchCall(analysis.plateCrossing, calibration.zoneHeightInches)
  }, [analysis, calibration])

  const handleAnalyzeAnother = () => {
    if (upload) URL.revokeObjectURL(upload.objectUrl)
    setUpload(null)
    setCalibration(null)
    setAnalysis(null)
    router.push('/')
  }

  if (!upload || !calibration || !analysis) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col items-center justify-center gap-4 px-4 py-12 text-center">
        <p className="text-sm text-muted-foreground">No analysis to show yet. Start from the beginning.</p>
        <Button onClick={() => router.push('/')}>
          <ChevronLeft className="size-4" aria-hidden="true" />
          Back to upload
        </Button>
      </main>
    )
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-col gap-4">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Crosshair className="size-5" aria-hidden="true" />
          </div>
          <div className="flex flex-col">
            <h1 className="font-mono text-sm font-medium uppercase tracking-widest text-foreground">
              Command Vision
            </h1>
            <p className="text-xs text-muted-foreground">Pitch tracking prototype</p>
          </div>
        </div>
        <WorkflowStepper activeIndex={3} />
      </header>

      {!analysis.plateCrossing || !call ? (
        <section className="flex flex-col items-center gap-4 rounded-lg border border-destructive/30 bg-destructive/10 p-6 text-center">
          <AlertTriangle className="size-8 text-destructive" aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium text-foreground">Could not determine plate crossing</p>
            <p className="text-sm leading-relaxed text-muted-foreground">
              The ball wasn&apos;t detected reliably enough across this clip to solve a trajectory.
            </p>
          </div>
          {analysis.warnings.length > 0 && (
            <ul className="flex w-full flex-col gap-1 text-left">
              {analysis.warnings.map((w, i) => (
                <li key={i} className="text-xs text-muted-foreground">
                  · {w}
                </li>
              ))}
            </ul>
          )}
          <div className="flex w-full flex-col gap-2 sm:flex-row">
            <Button variant="secondary" className="flex-1" onClick={() => router.push('/calibrate')}>
              <ChevronLeft className="size-4" aria-hidden="true" />
              Re-check calibration
            </Button>
            <Button className="flex-1" onClick={() => router.push('/process')}>
              Try again
            </Button>
          </div>
        </section>
      ) : (
        <>
          <section aria-labelledby="call-heading" className="flex flex-col items-center gap-3 text-center">
            <p id="call-heading" className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
              Pitch call
            </p>
            <Badge
              className={cn(
                'h-9 rounded-md px-4 text-base font-medium tracking-wide',
                call.isStrike
                  ? 'bg-accent text-accent-foreground'
                  : 'bg-destructive text-white',
              )}
            >
              {call.isStrike ? 'Strike' : 'Ball'}
            </Badge>
            {analysis.plateCrossing.extrapolated && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <AlertTriangle className="size-3.5" aria-hidden="true" />
                Estimated beyond the last confirmed ball detection — treat as approximate.
              </p>
            )}
          </section>

          <section aria-label="Strike zone plot" className="rounded-lg border border-border bg-card p-4 sm:p-6">
            <StrikeZoneChart
              plateXInches={call.plateXInches}
              plateYInches={call.plateYInches}
              zoneHeightInches={call.zoneHeightInches}
              isStrike={call.isStrike}
            />
          </section>

          <section aria-label="Pitch location metrics" className="grid grid-cols-3 gap-2">
            <div className="flex flex-col gap-1 rounded-lg border border-border bg-card p-3">
              <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Horizontal</p>
              <p className="font-mono text-lg font-medium text-foreground">
                {formatSigned(call.plateXInches, '"')}
              </p>
              <p className="text-xs text-muted-foreground">from center</p>
            </div>
            <div className="flex flex-col gap-1 rounded-lg border border-border bg-card p-3">
              <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Height</p>
              <p className="font-mono text-lg font-medium text-foreground">{call.plateYInches.toFixed(1)}{'"'}</p>
              <p className="text-xs text-muted-foreground">above zone bottom</p>
            </div>
            <div className="flex flex-col gap-1 rounded-lg border border-border bg-card p-3">
              <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Confidence</p>
              <p className="font-mono text-lg font-medium text-foreground">
                {Math.round(analysis.plateCrossing.confidence * 100)}%
              </p>
              <p className="text-xs text-muted-foreground">fit quality</p>
            </div>
          </section>

          {analysis.warnings.length > 0 && (
            <section
              aria-label="Analysis warnings"
              className="flex flex-col gap-1.5 rounded-lg border border-border bg-secondary/50 p-3"
            >
              {analysis.warnings.map((w, i) => (
                <p key={i} className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                  {w}
                </p>
              ))}
            </section>
          )}
        </>
      )}

      <div className="mt-auto flex flex-col gap-2">
        <Button size="lg" onClick={handleAnalyzeAnother} className="h-12 w-full text-base">
          <RotateCcw className="size-4" aria-hidden="true" />
          Analyze another pitch
        </Button>
      </div>
    </main>
  )
}
