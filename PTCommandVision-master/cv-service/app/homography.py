"""Minimal 4-point planar homography (DLT), ported from lib/command-vision/homography.ts
so the CV service and the frontend preview agree on the exact same math.

Solves for the 3x3 matrix H (row-major, h[8] fixed to 1) mapping src -> dst for
exactly 4 point correspondences, which is what our 4-point plate calibration
(left/right/front/back) gives us.
"""

from __future__ import annotations

import numpy as np

Point2D = tuple[float, float]


def solve_homography(
    src: list[Point2D],
    dst: list[Point2D],
) -> list[float] | None:
    """Computes a homography mapping each src[i] -> dst[i] for exactly 4 point pairs.

    Returns a 9-element row-major matrix [h0..h8] with h8 = 1, or None if the
    points are degenerate (e.g. collinear / duplicated) and no stable solution exists.
    """
    if len(src) != 4 or len(dst) != 4:
        raise ValueError("solve_homography requires exactly 4 point pairs")

    a_rows: list[list[float]] = []
    b_vals: list[float] = []

    for (x, y), (xp, yp) in zip(src, dst):
        a_rows.append([x, y, 1, 0, 0, 0, -xp * x, -xp * y])
        b_vals.append(xp)
        a_rows.append([0, 0, 0, x, y, 1, -yp * x, -yp * y])
        b_vals.append(yp)

    a = np.array(a_rows, dtype=np.float64)
    b = np.array(b_vals, dtype=np.float64)

    # Degeneracy check via condition number rather than relying on solve() to raise.
    try:
        if np.linalg.matrix_rank(a) < 8:
            return None
        h = np.linalg.solve(a, b)
    except np.linalg.LinAlgError:
        return None

    matrix = [*h.tolist(), 1.0]
    if not all(np.isfinite(v) for v in matrix):
        return None
    return matrix


def apply_homography(h: list[float], p: Point2D) -> Point2D:
    """Applies a 9-element row-major homography matrix to a single point."""
    x, y = p
    denom = h[6] * x + h[7] * y + h[8]
    if abs(denom) < 1e-12:
        denom = 1e-12
    return (
        (h[0] * x + h[1] * y + h[2]) / denom,
        (h[3] * x + h[4] * y + h[5]) / denom,
    )
