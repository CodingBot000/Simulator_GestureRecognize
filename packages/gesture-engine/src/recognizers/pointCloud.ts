import type { XY } from '../types.js';

// $P's bidirectional greedy matching with weighted cyclic starting indices.
// The weighted distance is divided by the total weight for comparable sample counts.
export function cloudMatch(a: readonly XY[], b: readonly XY[]) {
  const n = a.length;
  const distances = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = a[i].x - b[j].x, y = a[i].y - b[j].y;
      distances[i * n + j] = Math.sqrt(x * x + y * y);
    }
  }
  const matched = new Uint8Array(n);
  let best = Infinity;
  const step = Math.max(1, Math.floor(Math.sqrt(n)));
  for (let start = 0; start < n && best > 0; start += step) {
    for (const transpose of [false, true]) {
      matched.fill(0);
      let total = 0;
      for (let offset = 0; offset < n && total < best; offset++) {
        const i = (start + offset) % n;
        let closest = -1, nearest = Infinity;
        for (let j = 0; j < n; j++) {
          if (matched[j]) continue;
          const value = distances[transpose ? j * n + i : i * n + j];
          if (value < nearest) {
            nearest = value;
            closest = j;
          }
        }
        matched[closest] = 1;
        total += (1 - offset / n) * nearest;
      }
      best = Math.min(total, best);
    }
  }
  return { distance: best / ((n + 1) / 2), points: b };
}
