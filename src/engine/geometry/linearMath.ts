import { type GeometryTransform, orientedToRectifiedUv } from './transform';

/**
 * Solves a small dense linear system A x = b (n <= 4) via Gaussian elimination
 * with partial pivoting. Returns null if singular.
 */
export function solveLinearSmall(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-12) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const diag = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

/**
 * Computes the signed angular error (in radians) of a line segment after mapping
 * from oriented source UV into rectified space:
 *   - Vertical lines want dx' = 0
 *   - Horizontal lines want dy' = 0
 */
export function lineAngularResidualRad(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  orientation: 'vertical' | 'horizontal',
  t: GeometryTransform
): number | null {
  const p1 = orientedToRectifiedUv(t, x1, y1);
  const p2 = orientedToRectifiedUv(t, x2, y2);
  if (!p1 || !p2) return null;

  const dx = (p2[0] - p1[0]) * t.normW;
  const dy = (p2[1] - p1[1]) * t.normH;
  if (Math.hypot(dx, dy) < 1e-5) return 0;

  if (orientation === 'vertical') {
    const sign = dy >= 0 ? 1 : -1;
    return Math.atan2(dx * sign, Math.abs(dy));
  }
  const sign = dx >= 0 ? 1 : -1;
  return Math.atan2(dy * sign, Math.abs(dx));
}
