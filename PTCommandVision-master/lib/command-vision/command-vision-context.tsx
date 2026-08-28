'use client'

// In-memory state shared across the Command Vision workflow (Upload → Calibrate
// → Process → Results). Intentionally session-only — this is a prototype with
// no backend/persistence yet, so a full page reload resets progress by design.

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import type { AnalysisResult, CalibrationData, PitchVideoUpload } from '@/lib/command-vision/types'

type CommandVisionContextValue = {
  upload: PitchVideoUpload | null
  setUpload: (upload: PitchVideoUpload | null) => void
  calibration: CalibrationData | null
  setCalibration: (calibration: CalibrationData | null) => void
  analysis: AnalysisResult | null
  setAnalysis: (analysis: AnalysisResult | null) => void
}

const CommandVisionContext = createContext<CommandVisionContextValue | null>(null)

export function CommandVisionProvider({ children }: { children: ReactNode }) {
  const [upload, setUpload] = useState<PitchVideoUpload | null>(null)
  const [calibration, setCalibration] = useState<CalibrationData | null>(null)
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null)

  const value = useMemo(
    () => ({ upload, setUpload, calibration, setCalibration, analysis, setAnalysis }),
    [upload, calibration, analysis],
  )

  return <CommandVisionContext.Provider value={value}>{children}</CommandVisionContext.Provider>
}

export function useCommandVision() {
  const ctx = useContext(CommandVisionContext)
  if (!ctx) {
    throw new Error('useCommandVision must be used within a CommandVisionProvider')
  }
  return ctx
}
