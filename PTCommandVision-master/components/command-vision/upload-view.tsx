'use client'

import type React from 'react'
import { useCallback, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Crosshair, FileVideo, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { WorkflowStepper } from '@/components/command-vision/workflow-stepper'
import { useCommandVision } from '@/lib/command-vision/command-vision-context'

const ACCEPTED_TYPES = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v']
const MAX_SIZE_BYTES = 500 * 1024 * 1024 // 500MB — generous for a short pitch clip

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds)) return '—'
  const mins = Math.floor(seconds / 60)
  const secs = (seconds % 60).toFixed(1)
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`
}

export function UploadView() {
  const router = useRouter()
  const { upload, setUpload, setCalibration, setAnalysis } = useCommandVision()
  const [isDragging, setIsDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isReading, setIsReading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const processFile = useCallback((file: File) => {
    setError(null)

    if (!ACCEPTED_TYPES.includes(file.type) && !file.name.match(/\.(mp4|mov|webm|m4v)$/i)) {
      setError('Unsupported file type. Please upload an MP4, MOV, or WebM video.')
      return
    }
    if (file.size > MAX_SIZE_BYTES) {
      setError(`File is too large (${formatBytes(file.size)}). Max size is 500 MB.`)
      return
    }

    setIsReading(true)
    const objectUrl = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.crossOrigin = 'anonymous'
    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    video.src = objectUrl

    video.onloadedmetadata = () => {
      // Seek slightly past 0 — the true first frame is sometimes black on some encoders.
      video.currentTime = Math.min(0.05, video.duration / 2)
    }

    video.onseeked = () => {
      let firstFrameDataUrl: string | null = null
      try {
        const canvas = document.createElement('canvas')
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          firstFrameDataUrl = canvas.toDataURL('image/jpeg', 0.85)
        }
      } catch {
        firstFrameDataUrl = null
      }

      setUpload({
        meta: {
          fileName: file.name,
          sizeBytes: file.size,
          durationSeconds: video.duration,
          width: video.videoWidth,
          height: video.videoHeight,
        },
        file,
        objectUrl,
        firstFrameDataUrl,
      })
      // A new video invalidates any calibration/analysis done on the old one.
      setCalibration(null)
      setAnalysis(null)
      setIsReading(false)
    }

    video.onerror = () => {
      setError('Could not read this video file. Try a different file or format.')
      setIsReading(false)
      URL.revokeObjectURL(objectUrl)
    }
  }, [setUpload, setCalibration, setAnalysis])

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      setIsDragging(false)
      const file = e.dataTransfer.files?.[0]
      if (file) processFile(file)
    },
    [processFile],
  )

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (file) processFile(file)
    },
    [processFile],
  )

  const handleRemove = useCallback(() => {
    if (upload) URL.revokeObjectURL(upload.objectUrl)
    setUpload(null)
    setCalibration(null)
    setAnalysis(null)
    setError(null)
    if (inputRef.current) inputRef.current.value = ''
  }, [upload, setUpload, setCalibration, setAnalysis])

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
        <WorkflowStepper activeIndex={0} />
      </header>

      <section aria-labelledby="upload-heading" className="flex flex-col gap-4">
        <div>
          <h2 id="upload-heading" className="text-xl font-medium text-balance">
            Upload pitch video
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Upload a single, uncut fastpitch pitch — release through the catcher&apos;s glove.
          </p>
        </div>

        {!upload && (
          <div
            role="button"
            tabIndex={0}
            aria-label="Upload video by dragging and dropping, or activate to browse files"
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                inputRef.current?.click()
              }
            }}
            onDragOver={(e) => {
              e.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={cn(
              'flex min-h-56 cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-8 text-center transition-colors',
              isDragging ? 'border-primary bg-primary/5' : 'border-border bg-card hover:border-muted-foreground/40',
            )}
          >
            <input
              ref={inputRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/x-m4v"
              onChange={handleInputChange}
              className="sr-only"
              aria-hidden="true"
              tabIndex={-1}
            />
            <div className="flex size-12 items-center justify-center rounded-full bg-secondary text-foreground">
              {isReading ? (
                <div
                  className="size-5 animate-spin rounded-full border-2 border-muted-foreground border-t-primary"
                  aria-hidden="true"
                />
              ) : (
                <Upload className="size-5" aria-hidden="true" />
              )}
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-foreground">
                {isReading ? 'Reading video…' : 'Drag & drop or tap to select a video'}
              </p>
              <p className="text-xs text-muted-foreground">MP4, MOV, or WebM · up to 500 MB</p>
            </div>
          </div>
        )}

        {upload && (
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
            <div className="flex gap-3">
              <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-md bg-secondary sm:w-40">
                {upload.firstFrameDataUrl ? (
                  // First-frame thumbnail captured client-side via canvas.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={upload.firstFrameDataUrl || '/placeholder.svg'}
                    alt="First frame of the uploaded pitch video"
                    className="size-full object-cover"
                  />
                ) : (
                  <div className="flex size-full items-center justify-center">
                    <FileVideo className="size-6 text-muted-foreground" aria-hidden="true" />
                  </div>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col justify-between">
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <p className="min-w-0 truncate text-sm font-medium text-foreground">
                    {upload.meta.fileName}
                  </p>
                  <button
                    type="button"
                    onClick={handleRemove}
                    aria-label="Remove uploaded video"
                    className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    {formatDuration(upload.meta.durationSeconds)}
                  </Badge>
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    {upload.meta.width}×{upload.meta.height}
                  </Badge>
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    {formatBytes(upload.meta.sizeBytes)}
                  </Badge>
                </div>
              </div>
            </div>
            <video
              src={upload.objectUrl}
              controls
              className="w-full rounded-md bg-black"
              aria-label="Preview of the uploaded pitch video"
            />
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="rounded-lg border border-accent/30 bg-accent/10 p-4">
          <p className="text-sm leading-relaxed text-foreground">
            <span className="font-medium">For best results:</span> use a stationary camera on a
            tripod, positioned directly behind the catcher, recording at{' '}
            <span className="font-mono">1080p / 120 FPS</span> or higher.
          </p>
        </div>
      </section>

      <div className="mt-auto flex flex-col gap-2">
        <Button
          size="lg"
          disabled={!upload}
          onClick={() => router.push('/calibrate')}
          className="h-12 w-full text-base"
        >
          Continue to Calibration
        </Button>
      </div>
    </main>
  )
}
