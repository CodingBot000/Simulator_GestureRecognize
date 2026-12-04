import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { builtinClasses, GestureEngine, presets } from '@gesture-lab/engine';
import { compare, evaluate, independent, metrics, sweep } from './benchmark';
import { checkSplits, parseDataset, profileBackup } from './schema';
import { advanceRound, applyAttempt, expected, roundStats, startRound } from '../game/round';

const frozen = parseDataset(readFileSync('fixtures/regression/hand-designed.json', 'utf8'));
const engine = new GestureEngine();
const classes = builtinClasses.map(t => t.classId);

test('정답 없는 데이터, 독립 그룹, unknown, roundtrip과 분할 누수', () => {
  expect(parseDataset(JSON.stringify(frozen))).toEqual(frozen);
  expect(parseDataset(JSON.stringify(profileBackup())).profiles?.[0].profile).toEqual(presets.balanced);
  const first = frozen.samples[0];
  expect(independent([...frozen.samples, { ...first, sampleId: 'derived' },
    { ...first, sampleId: 'unlabeled', sourceGroupId: 'unlabeled', truthId: undefined }], 'free')).toHaveLength(5);
  expect(() => checkSplits([first, { ...first, sampleId: 'derived', split: 'held-out' }])).toThrow(/원본 그룹/);
  expect(() => checkSplits([first, first])).toThrow(/중복 표본/);
  const human = { ...first, origin: 'human', split: 'calibration' } as const;
  expect(() => checkSplits([human, { ...human, sampleId: 'new', sourceGroupId: 'new', split: 'held-out' }])).toThrow(/세션/);
  expect(() => parseDataset(JSON.stringify({ ...frozen, schemaVersion: 2 }))).toThrow(/스키마/);
  expect(() => parseDataset(JSON.stringify({ ...frozen, samples: [{ ...first,
    strokes: [[{ x: Infinity, y: 3, t: 0 }]] }] }))).toThrow(/형식/);
  expect(() => parseDataset(JSON.stringify({ ...frozen, samples: [{ ...first, origin: 'human' }] }))).toThrow(/형식/);
});

describe('평가와 회귀 입력', () => {
  test('합성 입력 라벨과 목표가 분리되고 분모 일치, 미등록과 무효 집계', () => {
    const free = evaluate(engine, frozen.samples, presets.balanced, 'free');
    expect(free.find(row => row.sample.sampleId === 'frozen-scribble')?.result.acceptedId).toBeUndefined();
    const freeStats = metrics(free, 'free', classes);
    expect(freeStats.approval.hits + freeStats.wrong.hits + freeStats.reject.hits).toBe(freeStats.approval.total);
    expect(freeStats.matrix.unknown.invalid).toBe(1);
    expect(freeStats.byClass.square.value).toBeNull();
    const target = metrics(evaluate(engine, frozen.samples, presets.balanced, 'target'), 'target', classes);
    expect(target.approval).toMatchObject({ hits: 1, total: 1 });
    expect(target.wrong).toMatchObject({ hits: 0, total: 3 });
    expect(target.targetMatrix['caret / v'].reject).toBe(1);
    expect(metrics([], 'free', classes).acceptedAccuracy.value).toBeNull();
  });
  test('A/B 경계 fixture와 임계값 스윕의 고정 설정', () => {
    const a = evaluate(engine, frozen.samples, presets.strict, 'target');
    const b = evaluate(engine, frozen.samples, presets.lenient, 'target');
    expect(compare(a, b).find(row => row.sample.sampleId === 'frozen-short-line')?.group).toBe('B만 성공');
    const profile = { ...presets.balanced, samples: 32 };
    const rows = sweep(engine, frozen.samples, profile, 'target', classes, 'minScore', [60, 95]);
    expect(rows.map(row => row.profile.samples)).toEqual([32, 32]);
    expect(rows.map(row => row.profile.overrides)).toEqual([false, false]);
    expect(rows[0].metrics.approval.hits).toBeGreaterThanOrEqual(rows[1].metrics.approval.hits);
  });
});

test('고정 시드 재현, 오입력·중복·취소 차단, 라운드 타이머, 자유 의도 N/A', () => {
  const options = {
    mode: 'target', seed: 'fixture', active: ['line_h'], profile: presets.balanced,
    combo: ['line_h', 'zigzag_z'], comboMs: 1500, resetOnFail: false, areaTarget: false,
  } as const;
  const config = { ...options, active: [...options.active], combo: [...options.combo] };
  const baseline = startRound('roundA', 0, config);
  expect(startRound('roundB', 0, config).enemies).toEqual(baseline.enemies);
  const original = frozen.samples.find(s => s.sampleId === 'frozen-short-line')!;
  const result = engine.recognize(original, { ...presets.balanced, targetId: expected(baseline) });
  const attack = applyAttempt(baseline, original, result, 100);
  expect(attack.damageEvents).toBe(1);
  expect(applyAttempt(attack, original, result, 200)).toBe(attack);
  const cancelled = { ...original, captureId: 'cancelled', cancellation: 'pointercancel' };
  expect(applyAttempt(attack, cancelled, engine.recognize(cancelled, presets.balanced), 300).damageEvents).toBe(1);
  const wrong = frozen.samples.find(s => s.sampleId === 'frozen-v-versus-caret')!;
  expect(applyAttempt(attack, wrong, engine.recognize(wrong, { ...presets.balanced, targetId: expected(attack) }), 400).damageEvents).toBe(1);
  expect(advanceRound(attack, 60_100).completed).toBe(true);
  const free = startRound('round-free', 0, { ...config, mode: 'free' });
  const freestyle = applyAttempt(free, original, result, 100);
  expect(roundStats(freestyle, 101).wrong).toBeNull();
  expect(roundStats(freestyle, 101).firstTry.value).toBeNull();
});

test('콤보의 각 획은 주문 하나이며 제한시간 내 전체 순서를 맞춰야 공격', () => {
  const options = { mode: 'combo', seed: 'fixture', active: ['line_h', 'zigzag_z'], profile: presets.balanced,
    combo: ['line_h', 'zigzag_z'], comboMs: 1500, resetOnFail: false, areaTarget: false } as const;
  const initial = startRound('combo', 0, { ...options, active: [...options.active], combo: [...options.combo] });
  const draw = (id: string) => ({ captureId: id, pointerType: 'mouse' as const, strokes: builtinClasses.find(t => t.classId === id)!.strokes });
  const a = draw('line_h'), b = draw('zigzag_z');
  const next = applyAttempt(initial, a, engine.recognize(a, presets.balanced), 100);
  expect(next.damageEvents).toBe(0);
  expect(expected(next)).toBe('zigzag_z');
  expect(expected(advanceRound(next, 1700))).toBe('line_h');
  expect(applyAttempt(next, b, engine.recognize(b, presets.balanced), 1000).damageEvents).toBe(1);
});
