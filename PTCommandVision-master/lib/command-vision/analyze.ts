import type { AnalysisResult, CalibrationData } from '@/lib/command-vision/types'

/** POSTs the video file + saved calibration to the Next.js proxy route, which forwards to cv-service. */
export async function analyzePitch(file: File, calibration: CalibrationData): Promise<AnalysisResult> {
  const form = new FormData()
  form.append('file', file, file.name)
  form.append('calibration', JSON.stringify(calibration))

  const res = await fetch('/api/command-vision/analyze', { method: 'POST', body: form })

  const body = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error(body?.error ?? body?.message ?? `Analysis failed (HTTP ${res.status}).`)
  }

  return body as AnalysisResult
}
