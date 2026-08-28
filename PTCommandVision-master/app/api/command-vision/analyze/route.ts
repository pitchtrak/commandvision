import { NextResponse } from 'next/server'
import type { AnalysisResult, CalibrationData } from '@/lib/command-vision/types'

export const runtime = 'nodejs'
export const maxDuration = 120

type CvResponse = {
  success: boolean
  pitch_detected?: boolean
  code?: string
  message?: string
  diagnostics?: unknown
  plate_x_inches?: number
  plate_y_inches?: number
  zone?: number | null
  strike?: boolean | null
  confidence?: number
  fps?: number
  frames_analyzed?: number
  direct_detection_frames?: number
  inferred_frames?: number
  detections?: Array<{ frame_index: number; time_seconds: number; x_px: number; y_px: number; radius_px: number; confidence: number; inferred: boolean }>
  trajectory?: Array<{ time_seconds: number; x_px: number; y_px: number }>
  processing_time_ms?: number
  warnings?: string[]
}

function normalizeResponse(data: CvResponse): AnalysisResult {
  const detections = data.detections ?? []
  return {
    success: data.success,
    pitchDetected: data.pitch_detected ?? false,
    plateCrossing: data.success && typeof data.plate_x_inches === 'number' && typeof data.plate_y_inches === 'number'
      ? {
          timeSeconds: 0,
          xPx: 0,
          yPx: 0,
          plateXInches: data.plate_x_inches,
          plateYInches: data.plate_y_inches,
          confidence: data.confidence ?? 0,
          extrapolated: false,
        }
      : null,
    plateXInches: data.plate_x_inches ?? null,
    plateYInches: data.plate_y_inches ?? null,
    zone: data.zone ?? null,
    strike: data.strike ?? null,
    confidence: data.confidence ?? null,
    fps: data.fps ?? null,
    framesAnalyzed: data.frames_analyzed ?? 0,
    directDetectionFrames: data.direct_detection_frames ?? detections.filter((point) => !point.inferred).length,
    inferredFrames: data.inferred_frames ?? detections.filter((point) => point.inferred).length,
    points: detections.map((point) => ({
      frameIndex: point.frame_index,
      timeSeconds: point.time_seconds,
      xPx: point.x_px,
      yPx: point.y_px,
      radiusPx: point.radius_px,
      confidence: point.confidence,
      inferred: point.inferred,
    })),
    detections: detections.map((point) => ({
      frameIndex: point.frame_index,
      timeSeconds: point.time_seconds,
      xPx: point.x_px,
      yPx: point.y_px,
      radiusPx: point.radius_px,
      confidence: point.confidence,
      inferred: point.inferred,
    })),
    trajectory: (data.trajectory ?? []).map((point) => ({
      timeSeconds: point.time_seconds,
      xPx: point.x_px,
      yPx: point.y_px,
    })),
    processingTimeMs: data.processing_time_ms ?? 0,
    warnings: data.warnings ?? [],
    failure: data.success ? null : { code: data.code ?? 'ANALYSIS_FAILED', message: data.message ?? 'Pitch analysis could not be completed.', diagnostics: data.diagnostics ?? null },
  }
}

async function readServiceError(response: Response): Promise<{ error: string; code?: string }> {
  const body = await response.json().catch(() => null) as { detail?: unknown; code?: string } | null
  const detail = body?.detail
  if (typeof detail === 'object' && detail !== null && 'message' in detail) {
    const detailRecord = detail as { message: unknown; code?: unknown }
    return { error: String(detailRecord.message), code: typeof detailRecord.code === 'string' ? detailRecord.code : undefined }
  }
  if (typeof detail === 'string') return { error: detail, code: body?.code }
  return { error: `CV service returned ${response.status}.`, code: body?.code }
}

export async function POST(request: Request) {
  const serviceUrl = process.env.CV_SERVICE_URL?.replace(/\/+$/, '')
  if (!serviceUrl) {
    return NextResponse.json({ error: 'CV_SERVICE_URL is not configured. Add it in Project Settings → Vars, pointing at your deployed cv-service.' }, { status: 503 })
  }

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: 'Invalid multipart request.' }, { status: 400 })
  }

  const file = form.get('file')
  const calibration = form.get('calibration')
  const strikeZone = form.get('strikeZone')
  if (!(file instanceof File) || typeof calibration !== 'string') {
    return NextResponse.json({ error: 'Missing file or calibration in request.' }, { status: 400 })
  }

  const outbound = new FormData()
  outbound.append('file', file, file.name)
  outbound.append('calibration', calibration)
  if (typeof strikeZone === 'string') outbound.append('strike_zone', strikeZone)

  try {
    const response = await fetch(`${serviceUrl}/analyze-pitch`, {
      method: 'POST',
      body: outbound,
      signal: AbortSignal.timeout(120_000),
    })
    if (!response.ok) {
      const failure = await readServiceError(response)
      return NextResponse.json(failure, { status: response.status })
    }
    const data = await response.json() as CvResponse
    return NextResponse.json(normalizeResponse(data), { status: data.success ? 200 : 422 })
  } catch (error) {
    console.error('[v0] cv-service request failed:', error)
    return NextResponse.json({ error: 'Could not reach the CV service. Confirm CV_SERVICE_URL is correct and the service is running.' }, { status: 502 })
  }
}

