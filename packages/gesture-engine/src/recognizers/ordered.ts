import type { XY } from '../types.js';
import { normalize } from '../preprocessing.js';

export interface OrderedVariant { points: XY[]; circular: boolean }

export function orderedVariants(points: readonly XY[], angle: number, reverse: boolean, mirror: boolean, circular: boolean): OrderedVariant[] {
  const angles = new Set<number>([0, angle, -angle]);
  for (let step = 5; step < angle; step += 5) {
    angles.add(step);
    angles.add(-step);
  }
  return [...angles].flatMap(degrees => {
    const radians = degrees * Math.PI / 180;
    const cosine = Math.cos(radians), sine = Math.sin(radians);
    return (mirror ? [1, -1] : [1]).flatMap(sign => {
      const transformed = points.map(({ x, y }) => ({
        x: x * sign * cosine - y * sine, y: x * sign * sine + y * cosine,
      }));
      const rotated = degrees ? normalize([transformed])[0] : transformed;
      return (reverse ? [rotated, [...rotated].reverse()] : [rotated]).map(path => ({ points: path, circular }));
    });
  });
}

export function orderedMatch(input: readonly XY[], variants: readonly OrderedVariant[]) {
  let best = Infinity, closest: readonly XY[] = [];
  const count = input.length;
  for (const { points, circular } of variants) {
    for (let offset = 0; offset < (circular ? count : 1); offset++) {
      let total = 0;
      for (let i = 0; i < count && total < best; i++) {
        const a = input[i], b = points[(offset + i) % count];
        const dx = a.x - b.x, dy = a.y - b.y;
        total += Math.sqrt(dx * dx + dy * dy);
      }
      if (total >= best) continue;
      best = total;
      closest = offset ? points.slice(offset).concat(points.slice(0, offset)) : points;
      if (!best) return { distance: best, points: closest };
    }
  }
  return { distance: best / count, points: closest };
}
