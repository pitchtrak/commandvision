'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ChevronLeft, Crosshair } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { WorkflowStepper } from '@/components/command-vision/workflow-stepper'
import { useCommandVision } from '@/lib/command-vision/command-vision-context'
import { analyzePitch } from '@/lib/command-vision/analyze'

// Purely cosmetic staging — the real work happens as a single request/response
// against cv-service, which has no progress-streaming endpoint yet. Advancing
// through these on a timer (capped short of 100%) gives the user a sense of
// what's happening instead of one long indeterminate spinner, and we snap to
// the final stage the instant the real response comes back.
const STAGES = [
  { label: 'Uploading video', capPercent: 30 },
  { label: 'Detecting ball across frames', capPercent: 70 },
  { label: 'Solving plate-crossing trajectory', capPercent: 92 },
] as const

export function ProcessingView() {
  const router = useRouter()
  const { upload, calibration, setAnalysis } = useCommandVision()
  const [stageIndex, setStageIndex] = useState(0)
  const [percent, setPercent] = useState(4)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const doneRef = useRef(false)

  const runAnalysis = useCallback(async () => {
    if (!upload || !calibration) return
    doneRef.current = false
    setError(null)
    setStageIndex(0)
    setPercent(4)

    try {
      const result = await analyzePitch(upload.file, calibration)
      doneRef.current = true
      setStageIndex(STAGES.length)
      setPercent(100)
      setAnalysis(result)
      window.setTimeout(() => router.push('/results'), 450)
    } catch (err) {
      doneRef.current = true
      setError(err instanceof Error ? err.message : 'Something went wrong analyzing this pitch.')
    }
  }, [upload, calibration, setAnalysis, router])

  useEffect(() => {
    runAnalysis()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  useEffect(() => {
    if (doneRef.current) return
    const interval = window.setInterval(() => {
      if (doneRef.current) return
      setPercent((prev) => {
        const cap = STAGES[Math.min(stageIndex, STAGES.length - 1)].capPercent
        const next = prev + (cap - prev) * 0.08
        if (next >= cap - 0.5 && stageIndex < STAGES.length - 1) {
          setStageIndex((s) => s + 1)
        }
        return Math.min(next, cap)
      })
    }, 200)
    return () => window.clearInterval(interval)
  }, [stageIndex])

  if (!upload || !calibration) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col items-center justify-center gap-4 px-4 py-12 text-center">
        <p className="text-sm text-muted-foreground">
          Missing an uploaded video or saved calibration. Start over from the beginning.
        </p>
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
        <WorkflowStepper activeIndex={2} />
      </header>

      <section className="flex flex-1 flex-col items-center justify-center gap-8 py-12">
        {error ? (
          <div className="flex w-full flex-col items-center gap-4 rounded-lg border border-destructive/30 bg-destructive/10 p-6 text-center">
            <AlertTriangle className="size-8 text-destructive" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-foreground">Analysis failed</p>
              <p className="text-sm leading-relaxed text-muted-foreground">{error}</p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:flex-row">
              <Button variant="secondary" className="flex-1" onClick={() => router.push('/calibrate')}>
                <ChevronLeft className="size-4" aria-hidden="true" />
                Back to calibration
              </Button>
              <Button className="flex-1" onClick={() => setAttempt((a) => a + 1)}>
                Try again
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div
              className="relative flex size-24 items-center justify-center rounded-full border-2 border-border"
              role="img"
              aria-label="Analyzing pitch video"
            >
              <div
                className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-primary"
                style={{ animationDuration: '1.1s' }}
                aria-hidden="true"
              />
              <span className="font-mono text-lg font-medium text-foreground">{Math.round(percent)}%</span>
            </div>

            <div className="flex w-full max-w-sm flex-col gap-3">
              <div className="h-1 w-full overflow-hidden rounded-full bg-border">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-200 ease-out"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <ul className="flex flex-col gap-1.5">
                {STAGES.map((stage, index) => (
                  <li
                    key={stage.label}
                    className={cn(
                      'flex items-center gap-2 font-mono text-xs uppercase tracking-widest transition-colors',
                      index < stageIndex && 'text-foreground',
                      index === stageIndex && 'text-primary',
                      index > stageIndex && 'text-muted-foreground/50',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'size-1.5 rounded-full',
                        index <= stageIndex ? 'bg-primary' : 'bg-muted-foreground/30',
                      )}
                    />
                    {stage.label}
                  </li>
                ))}
              </ul>
            </div>

            <p className="max-w-sm text-center text-sm text-muted-foreground">
              Tracking {upload.meta.fileName} against your saved calibration. This usually takes a few
              seconds.
            </p>
          </>
        )}
      </section>
    </main>
  )
}
