import { GestureEngine, type EngineConfig, type Profile, type RecognitionResult } from '@gesture-lab/engine';
import type { Sample } from './schema';

export type EvaluationMode = 'free' | 'target';
export type Row = { sample: Sample; result: RecognitionResult };
export type Rate = { hits: number; total: number; value: number | null };
export const rate = (hits: number, total: number): Rate => ({ hits, total, value: total ? hits / total : null });
export const succeeds = ({ sample, result }: Row) => !!result.acceptedId && result.acceptedId === sample.truthId;
const valid = ({ result }: Row) => !['invalid', 'cancelled'].includes(result.status);
export const percentile = (values: readonly number[], p: number) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
};

export function independent(samples: readonly Sample[], mode: EvaluationMode) {
  const groups = new Set<string>();
  return [...samples].sort((a, b) => {
    const first = Number(b.sampleId === b.sourceGroupId) - Number(a.sampleId === a.sourceGroupId);
    return first || (a.sampleId < b.sampleId ? -1 : a.sampleId > b.sampleId ? 1 : 0);
  }).filter(sample => {
    if (sample.truthId === undefined || (mode === 'target' && !sample.targetId) || groups.has(sample.sourceGroupId)) return false;
    groups.add(sample.sourceGroupId);
    return true;
  });
}

export function settingsFor(profile: EngineConfig, sample: Sample, mode: EvaluationMode): EngineConfig {
  return { ...profile, targetId: mode === 'target' ? sample.targetId : undefined };
}
export function evaluate(engine: GestureEngine, samples: readonly Sample[], profile: EngineConfig, mode: EvaluationMode): Row[] {
  return samples.map(sample => ({ sample, result: engine.recognize(sample, settingsFor(profile, sample, mode)) }));
}

export function metrics(rows: readonly Row[], mode: EvaluationMode, classes: readonly string[]) {
  const knownClass = (sample: Sample) => sample.truthId != null && classes.includes(sample.truthId);
  const positive = ({ sample }: Row) => mode === 'target' ? sample.truthId === sample.targetId : knownClass(sample);
  const validRows = rows.filter(valid);
  const normal = validRows.filter(positive);
  const other = validRows.filter(row => !positive(row));
  const accepted = (row: Row) => !!row.result.acceptedId;
  const correct = normal.filter(succeeds).length;
  const matrix: Record<string, Record<string, number>> = Object.create(null);
  const targetMatrix: Record<string, Record<string, number>> = Object.create(null);
  for (const { sample, result } of rows) {
    const truth = knownClass(sample) ? sample.truthId! : 'unknown';
    const prediction = result.acceptedId ?? (result.status === 'invalid' ? 'invalid' :
      result.status === 'cancelled' ? 'cancelled' : 'reject');
    const line = matrix[truth] ??= Object.create(null);
    line[prediction] = (line[prediction] ?? 0) + 1;
    if (mode === 'target') {
      const pair = targetMatrix[[sample.targetId, truth].join(' / ')] ??= Object.create(null);
      const outcome = result.acceptedId ? 'accept' : prediction;
      pair[outcome] = (pair[outcome] ?? 0) + 1;
    }
  }
  const byClass = Object.fromEntries(classes.map(classId => {
    const classRows = normal.filter(row => row.sample.truthId === classId);
    return [classId, rate(classRows.filter(succeeds).length, classRows.length)];
  }));
  const available = Object.values(byClass).flatMap(value => value.value === null ? [] : [value.value]);
  const timings = rows.map(row => row.result.computeMs);
  return {
    valid: validRows.length, total: rows.length,
    invalid: rows.filter(row => row.result.status === 'invalid').length,
    cancelled: rows.filter(row => row.result.status === 'cancelled').length,
    approval: rate(correct, normal.length),
    wrong: rate(mode === 'free' ? normal.filter(row => accepted(row) && !succeeds(row)).length : other.filter(accepted).length,
      mode === 'free' ? normal.length : other.length),
    reject: rate(normal.filter(row => !accepted(row)).length, normal.length),
    unknown: rate(other.filter(row => !knownClass(row.sample) && accepted(row)).length, other.filter(row => !knownClass(row.sample)).length),
    knownWrongTarget: rate(other.filter(row => knownClass(row.sample) && accepted(row)).length, other.filter(row => knownClass(row.sample)).length),
    acceptedAccuracy: rate(correct, validRows.filter(accepted).length),
    allAttempts: rate(correct, rows.filter(positive).length),
    macro: available.length ? available.reduce((a, b) => a + b, 0) / available.length : null,
    byClass, matrix, targetMatrix,
    timing: { p50: percentile(timings, 0.5), p95: percentile(timings, 0.95), max: percentile(timings, 1) },
  };
}

export function compare(a: readonly Row[], b: readonly Row[]) {
  return a.map((row, i) => {
    const second = b[i], yes = succeeds(row), next = succeeds(second);
    return {
      sample: row.sample, a: row.result, b: second.result,
      group: yes ? next ? '둘 다 성공' : 'A만 성공' : next ? 'B만 성공' : '둘 다 실패',
      newFalse: !!second.result.acceptedId && !next && (!row.result.acceptedId || yes || row.result.acceptedId !== second.result.acceptedId),
    };
  });
}
export function sweep(engine: GestureEngine, samples: readonly Sample[], config: Profile, mode: EvaluationMode,
  classes: readonly string[], key: 'minScore' | 'minMargin', values: readonly number[]) {
  const profile = { ...config, overrides: false };
  const ranks = samples.map(sample => ({ sample, ranking: engine.rank(sample, profile) }));
  return values.map(value => {
    const changed = { ...profile, [key]: value, ...(key === 'minScore' ? { minScoreP: value } : {}) };
    return { value, profile: changed, metrics: metrics(ranks.map(({ sample, ranking }) =>
      ({ sample, result: engine.decide(ranking, settingsFor(changed, sample, mode)) })), mode, classes) };
  });
}

export function csv(rows: readonly Row[]) {
  const header = ['sampleId', 'origin', 'split', 'pointerType', 'truth', 'target', 'predicted', 'status',
    'score', 'margin', 'reason', 'computeMs', 'algorithm', 'configHash', 'templateVersion'];
  const body = rows.map(({ sample: s, result: r }) => [s.sampleId, s.origin, s.split, s.pointerType,
    s.truthId === null ? 'unknown' : s.truthId, s.targetId, r.acceptedId, r.status,
    r.targetScore ?? r.eligibleCandidates[0]?.score ?? r.rawCandidates[0]?.score, r.margin,
    r.reasonCodes.join('|'), r.computeMs, r.algorithmId, r.configHash, r.templateVersion]);
  return [header, ...body].map(line => line.map(value => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(',')).join('\r\n');
}
