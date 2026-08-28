// Minimal 4-point planar homography (DLT) — no external deps.
// Solves for the 3x3 matrix H (row-major, h[8] fixed to 1) mapping
// src -> dst for exactly 4 point correspondences, which is what our
// 4-point plate calibration gives us (left/right/front/back).

export type Point2D = { x: number; y: number }

/** Solves the 8x8 linear system Ax = b via Gaussian elimination with partial pivoting. */
function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = A.length
  // Augmented matrix
  const M = A.map((row, i) => [...row, b[i]])

  for (let col = 0; col < n; col++) {
    // Partial pivot
    let pivotRow = col
    let maxAbs = Math.abs(M[col][col])
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > maxAbs) {
        maxAbs = Math.abs(M[r][col])
        pivotRow = r
      }
    }
    if (maxAbs < 1e-10) return null // singular / degenerate points
    if (pivotRow !== col) {
      const tmp = M[col]
      M[col] = M[pivotRow]
      M[pivotRow] = tmp
    }

    const pivot = M[col][col]
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const factor = M[r][col] / pivot
      if (factor === 0) continue
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c]
      }
    }
  }

  return M.map((row, i) => row[n] / row[i])
}

/**
 * Computes a homography mapping each src[i] -> dst[i] for exactly 4 point pairs.
 * Returns a 9-element row-major matrix [h0..h8] with h8 = 1, or null if the
 * points are degenerate (e.g. collinear / duplicated) and no stable solution exists.
 */
export function solveHomography(
  src: [Point2D, Point2D, Point2D, Point2D],
  dst: [Point2D, Point2D, Point2D, Point2D],
): number[] | null {
  const A: number[][] = []
  const b: number[] = []

  for (let i = 0; i < 4; i++) {
    const { x: X, y: Y } = src[i]
    const { x: xp, y: yp } = dst[i]
    A.push([X, Y, 1, 0, 0, 0, -xp * X, -xp * Y])
    b.push(xp)
    A.push([0, 0, 0, X, Y, 1, -yp * X, -yp * Y])
    b.push(yp)
  }

  const h = solveLinearSystem(A, b)
  if (!h) return null
  const matrix = [...h, 1]
  return matrix.every((v) => Number.isFinite(v)) ? matrix : null
}

/** Applies a 9-element row-major homography matrix to a single point. */
export function applyHomography(h: number[], p: Point2D): Point2D {
  const denom = h[6] * p.x + h[7] * p.y + h[8]
  return {
    x: (h[0] * p.x + h[1] * p.y + h[2]) / denom,
    y: (h[3] * p.x + h[4] * p.y + h[5]) / denom,
  }
}
