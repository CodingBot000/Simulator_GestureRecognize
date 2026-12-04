import type { Profile } from './types.js';

const balanced: Profile = {
  name: '균형', algorithm: 'auto', minScore: 75, minScoreP: 75, minMargin: 6,
  targetCompetitorMargin: 5, targetPolicy: 'priority', rotation: 20, axisTolerance: 18,
  straightness: 0.8, closure: 0.25, minLength: 20, minDiagonal: 12, samples: 48,
  smoothing: 0, multistrokeMs: 450, reverse: true, cyclic: true, mirror: false,
  gateAxis: true, gateStraight: true, gateClosure: true, gateStrokes: true, gateCross: true,
  sigma: 0.30, sigmaP: 0.20, overrides: true,
};
export const presets = {
  strict: { ...balanced, name: '엄격', minScore: 87, minScoreP: 87, minMargin: 12,
    targetCompetitorMargin: 0, targetPolicy: 'strict', rotation: 10, axisTolerance: 10,
    straightness: 0.9, closure: 0.12, minLength: 32, minDiagonal: 20, samples: 64, multistrokeMs: 350 },
  balanced,
  lenient: { ...balanced, name: '관대', minScore: 60, minScoreP: 60, minMargin: 3,
    targetCompetitorMargin: 10, rotation: 35, axisTolerance: 22, straightness: 0.65,
    closure: 0.40, minLength: 12, minDiagonal: 8, multistrokeMs: 650 },
} as const satisfies Record<string, Profile>;

export function stableHash(value: unknown): string {
  const encode = (item: unknown): string => {
    if (Array.isArray(item)) return '[' + item.map(encode).join(',') + ']';
    if (item !== null && typeof item === 'object') {
      return '{' + Object.entries(item).filter(([, v]) => v !== undefined).sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0).map(([key, val]) => JSON.stringify(key) + ':' + encode(val)).join(',') + '}';
    }
    return JSON.stringify(item) ?? 'null';
  };
  let hash = 2166136261;
  const data = encode(value);
  for (let i = 0; i < data.length; i++) hash = Math.imul(hash ^ data.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
