import type { Features, Stroke, XY } from './types.js';

export const MAX_POINTS = 4096;
export const MAX_STROKES = 8;
export const distance = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);

export function validateStrokes(strokes: readonly Stroke[]): string | undefined {
  if (strokes.length < 1 || strokes.length > MAX_STROKES) return 'stroke_count_limit';
  let time = -1;
  let count = 0;
  for (const stroke of strokes) {
    if (!stroke.length) return 'empty_stroke';
    for (const p of stroke) {
      if (++count > MAX_POINTS) return 'point_limit';
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || Math.abs(p.x) > 1e6 || Math.abs(p.y) > 1e6 ||
        !Number.isFinite(p.t) || p.t < 0 || p.t < time ||
        (p.pressure !== undefined && (!Number.isFinite(p.pressure) || p.pressure < 0 || p.pressure > 1))) return 'invalid_point';
      time = p.t;
    }
  }
}

export const deduplicate = (stroke: Stroke) => stroke.filter((p, i) => !i || distance(p, stroke[i - 1]) > 0);
export const pathLength = (path: readonly XY[]) => path.reduce((sum, p, i) => sum + (i ? distance(p, path[i - 1]) : 0), 0);

function smooth(path: readonly XY[], window: number) {
  if (!window) return path;
  const half = (window - 1) / 2;
  return path.map((p, i) => {
    if (i === 0 || i === path.length - 1) return p;
    const neighborhood = path.slice(Math.max(0, i - half), i + half + 1);
    return neighborhood.reduce((sum, n) => ({ x: sum.x + n.x / neighborhood.length, y: sum.y + n.y / neighborhood.length }), { x: 0, y: 0 });
  });
}

export function resample(path: readonly XY[], count: number, cyclic = false): XY[] {
  const length = pathLength(path);
  if (!length) return Array.from({ length: count }, () => path[0]);
  let segment = 1;
  let traversed = 0;
  let step = distance(path[0], path[1]);
  return Array.from({ length: count }, (_, i) => {
    const target = length * i / (cyclic ? count : count - 1);
    while (segment < path.length - 1 && (traversed + step < target || !step)) {
      traversed += step;
      segment++;
      step = distance(path[segment - 1], path[segment]);
    }
    const t = step ? Math.max(0, Math.min(1, (target - traversed) / step)) : 0;
    const a = path[segment - 1], b = path[segment];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  });
}

export function sampleStrokes(strokes: readonly (readonly XY[])[], count: number, smoothing: number) {
  const paths = strokes.map(stroke => smooth(stroke, smoothing));
  const lengths = paths.map(pathLength);
  const total = lengths.reduce((a, b) => a + b, 0);
  const extra = count - paths.length * 2;
  const shares = lengths.map(length => total ? extra * length / total : 0);
  const allocation = shares.map(share => Math.floor(share));
  const remaining = extra - allocation.reduce((a, b) => a + b, 0);
  const order = shares.map((share, i) => ({ i, fraction: share - allocation[i] })).sort((a, b) => b.fraction - a.fraction);
  for (let i = 0; i < remaining; i++) allocation[order[i % order.length].i]++;
  return paths.map((path, i) => resample(path, 2 + allocation[i]));
}

export function bounds(points: readonly XY[]) {
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

export function normalize(paths: readonly (readonly XY[])[]) {
  const points = paths.flat();
  const { width, height } = bounds(points);
  const scale = Math.max(width, height) || 1;
  const x = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const y = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  return paths.map(path => path.map(p => ({ x: (p.x - x) / scale, y: (p.y - y) / scale })));
}

export function periodic(stroke: readonly XY[], count: number, smoothing: number) {
  const path = smooth(stroke, smoothing);
  const closed = distance(path[0], path[path.length - 1]) > 1e-8 ? [...path, path[0]] : path;
  return normalize([resample(closed, count, true)])[0];
}

function cross(a: XY, b: XY, c: XY) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function intersects(a: XY, b: XY, c: XY, d: XY, tolerance: number) {
  if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true;
  const nearSegment = (p: XY, start: XY, end: XY) => {
    const x = end.x - start.x, y = end.y - start.y;
    const length = x * x + y * y;
    const t = length ? Math.max(0, Math.min(1, ((p.x - start.x) * x + (p.y - start.y) * y) / length)) : 0;
    return distance(p, { x: start.x + t * x, y: start.y + t * y }) <= tolerance;
  };
  return nearSegment(a, c, d) || nearSegment(b, c, d) || nearSegment(c, a, b) || nearSegment(d, a, b);
}

export function describe(strokes: readonly Stroke[], raw: readonly Stroke[]): Features {
  const points = strokes.flat();
  const start = points[0], end = points[points.length - 1];
  const { width, height } = bounds(points);
  const diagonal = Math.hypot(width, height);
  const length = strokes.reduce((sum, path) => sum + pathLength(path), 0);
  const closure = diagonal ? distance(start, end) / diagonal : 0;
  const paths = sampleStrokes(strokes, 48, 0);
  const segments = paths.flatMap((path, pathId) => path.slice(1).map((p, i) => ({ a: path[i], b: p, i, pathId, count: path.length })));
  const crossing = segments.some((s, i) => segments.slice(i + 1).some(t => {
    if (s.pathId === t.pathId && (t.i - s.i < 3 || (closure < 0.05 && s.i === 0 && t.i >= t.count - 3))) return false;
    if (strokes.length > 1 && s.pathId === t.pathId) return false;
    return intersects(s.a, s.b, t.a, t.b, s.pathId === t.pathId ? 1e-8 : diagonal * 0.018);
  }));
  let corners = 0;
  for (const path of paths) {
    let previous = -5;
    for (let i = 2; i < path.length - 2; i++) {
      if (i - previous < 4) continue;
      const a = path[i - 2], b = path[i], c = path[i + 2];
      const angle = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
      if (Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) > Math.PI / 4) {
        corners++;
        previous = i;
      }
    }
  }
  return {
    length, diagonal, width, height, closure, crossing, corners, start, end,
    straightness: length ? distance(start, end) / length : 0,
    axis: Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI,
    strokeCount: strokes.filter(stroke => stroke.length > 1).length,
    rawPoints: raw.reduce((sum, stroke) => sum + stroke.length, 0),
    durationMs: raw.at(-1)!.at(-1)!.t - raw[0][0].t,
  };
}
