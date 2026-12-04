import { describe, expect, test } from 'vitest';
import { builtinClasses, builtins, GestureEngine, presets, type GestureInput, type GestureTemplate, type Stroke } from '../src/index';
import { resample, sampleStrokes } from '../src/preprocessing';

const engine = new GestureEngine();
const config = presets.balanced;
export const makeStrokes = (strokes: readonly (readonly (readonly [number, number])[])[]): Stroke[] => {
  let i = 0;
  return strokes.map(stroke => stroke.map(([x, y]) => ({ x, y, t: i++ * 9 })));
};
const input = (strokes: readonly Stroke[], cancellation?: string): GestureInput => ({ captureId: 'sample',
  pointerType: 'mouse', strokes, cancellation });
const select = (id: string) => builtinClasses.find(t => t.classId === id)!;
const noTiming = <T extends { computeMs: number }>(s: T) => ({ ...s, computeMs: 0 });

describe('기본 템플릿', () => {
  test.each(builtins.map(t => [t.id, t] as const))('%s를 자신의 기호로 분류', (_id, template) => {
    const result = engine.recognize(input(template.strokes), config);
    expect([result.status, result.acceptedId]).toEqual(['accepted', template.classId]);
    expect(result.eligibleCandidates[0].score).toBeCloseTo(100);
  });

  test.each(builtinClasses.filter(t => t.strokes.length === 1).map(t => [t.id, t] as const))('%s의 위치, 크기, 각도, 역순, 밀도', (_id, template) => {
    const rad = 5 * Math.PI / 180;
    const original = [...template.strokes[0]].reverse();
    const path = original.flatMap((p, i) => {
      const d = original[i + 1];
      return d ? [p, { x: (p.x + d.x) / 2, y: (p.y + d.y) / 2 }] : [p];
    }).map(({ x, y }, i) => ({ x: 160 + 1.7 * (x * Math.cos(rad) - y * Math.sin(rad)),
      y: -28 + 1.7 * (x * Math.sin(rad) + y * Math.cos(rad)), t: i * 2 }));
    expect(engine.recognize(input([path]), config).acceptedId).toBe(template.classId);
  });

  test.each([['line_h', 'line_v'], ['v', 'caret'], ['zigzag_m', 'zigzag_w']] as const)(
    '%s의 강한 회전 또는 반사에서 %s와 구분', (from, to) => {
      const transformed = select(from).strokes.map(s => s.map(p => from === 'line_h'
        ? { ...p, x: p.y, y: p.x } : { ...p, y: 100 - p.y }));
      expect(engine.recognize(input(transformed), config).acceptedId).toBe(to);
      expect(engine.recognize(input(transformed), { ...config, targetId: from }).acceptedId).toBeUndefined();
    });

  test.each(['circle', 'triangle', 'square'])('%s의 폐곡선 시작점을 옮겨도 인식', id => {
    const path = select(id).strokes[0].slice(0, -1);
    const index = Math.ceil(path.length / 3);
    const shifted = [...path.slice(index), ...path.slice(0, index), path[index]].map((p, i) => ({ ...p, t: i * 8 }));
    expect(engine.recognize(input([shifted]), config).acceptedId).toBe(id);
  });

  test('열린 원은 원점수가 남고 구조 판정에서 제외', () => {
    const path = select('circle').strokes[0].slice(0, 52);
    const result = engine.recognize(input([path]), { ...config, targetId: 'circle' });
    expect(result.status).toBe('structure_mismatch');
    expect(result.rawCandidates.find(c => c.classId === 'circle')?.reasons).toContain('closure');
  });

  test('X 획 순서 및 역방향, 비교차, 한 획, ordered-only', () => {
    const original = select('cross_x').strokes;
    const reversed = makeStrokes([...original].reverse().map(stroke => [...stroke].reverse().map(p => [p.x, p.y] as const)));
    expect(engine.recognize(input(reversed), config).acceptedId).toBe('cross_x');
    const parallel = makeStrokes([[[10, 10], [90, 80]], [[15, 40], [87, 100]]]);
    expect(engine.recognize(input(parallel), { ...config, targetId: 'cross_x' }).reasonCodes).toContain('crossing');
    expect(engine.recognize(input([original[0]]), { ...config, algorithm: 'point-cloud-p', targetId: 'cross_x' }).reasonCodes)
      .toContain('stroke_count');
    expect(engine.recognize(input(original), { ...config, algorithm: 'ordered-shape-v1' }).status).toBe('unsupported');
  });

  test('실제 $P 점군은 단일 획도 인식', () => {
    const result = engine.recognize(input(select('triangle').strokes), { ...config, algorithm: 'point-cloud-p' });
    expect([result.algorithmId, result.acceptedId]).toEqual(['point-cloud-p', 'triangle']);
  });
});

describe('전처리와 판정', () => {
  test.each([
    [], [[]], makeStrokes([[[1, 1]]]), makeStrokes([[[1, 1], [1, 1]]]), makeStrokes([[[1, 1], [3, 2]]]),
    [[{ x: NaN, y: 10, t: 0 }]], [[{ x: Infinity, y: 7, t: 0 }]],
    [[{ x: 10, y: 100, t: 30 }, { x: 50, y: 100, t: 1 }]],
    [Array.from({ length: 4097 }, (_, t) => ({ x: t, y: t, t }))],
  ].map(s => [s] as const))('무효 입력 %j', strokes => {
    expect(engine.recognize(input(strokes), config).status).toBe('invalid');
  });
  test('빠른 두 점, 중복 좌표, 취소 우선, 빈 활성 기호', () => {
    const line = makeStrokes([[[0, 20], [100, 20], [100, 20]]]);
    expect(engine.recognize(input(line), config).acceptedId).toBe('line_h');
    expect(engine.recognize(input(line, 'pointercancel'), config).status).toBe('cancelled');
    expect(engine.recognize(input(line), { ...config, activeIds: [] }).status).toBe('no_candidates');
  });
  test('리샘플은 끝점과 획 경계를 유지하고 48점', () => {
    expect(resample(makeStrokes([[[0, 0], [6, 0], [20, 0]]])[0], 5).map(p => p.x)).toEqual([0, 5, 10, 15, 20]);
    const points = sampleStrokes(makeStrokes([[[0, 1], [30, 1]], [[500, 5], [510, 5]]]), 48, 0);
    expect(points.flat().length).toBe(48);
    expect(points[0].at(-1)?.x).toBe(30);
    expect(points[1][0].x).toBe(500);
    expect(points[0].length).toBeGreaterThan(points[1].length);
  });
  test('점수와 margin의 경계를 포함하고 템플릿이 아닌 클래스 간 비교', () => {
    const ranking = engine.rank(input(makeStrokes([[[0, 0], [100, 10]]])), config);
    const [best, next] = ranking.eligibleCandidates;
    expect(new Set(ranking.eligibleCandidates.map(c => c.classId)).size).toBe(ranking.eligibleCandidates.length);
    expect(engine.decide(ranking, { ...config, minScore: best.score, minMargin: best.score - next.score }).status).toBe('accepted');
    expect(engine.decide(ranking, { ...config, minScore: best.score + 0.01 }).status).toBe('low_score');
    expect(engine.decide(ranking, { ...config, minMargin: best.score - next.score + 0.01 }).status).toBe('ambiguous');
    const a = { ...best, score: 81 }, b = { ...next, score: 79 };
    const close = { ...ranking, rawCandidates: [a, b], eligibleCandidates: [a, b] };
    expect(engine.decide(close, { ...config, targetId: b.classId }).ambiguityFlag).toBe(true);
    expect(engine.decide(close, { ...config, targetId: b.classId, targetPolicy: 'strict' }).status).toBe('ambiguous');
    expect(engine.decide(ranking, { ...presets.lenient, targetId: next.classId }).acceptedId).toBeUndefined();
  });
  test('원본 불변, 재평가 결정론, 설정 해시 및 템플릿 캐시 무효화', () => {
    const template: GestureTemplate = { ...select('v'), id: 'custom', classId: 'custom' };
    const isolated = new GestureEngine([template]);
    const strokes = template.strokes.map(path => Object.freeze(path.map(point => Object.freeze({ ...point }))));
    Object.freeze(strokes);
    const raw = input(strokes);
    const a = isolated.recognize(raw, config);
    expect(noTiming(isolated.recognize(raw, config))).toEqual(noTiming(a));
    expect(isolated.recognize(raw, { ...config, minScore: 80 }).configHash).not.toBe(a.configHash);
    expect(isolated.recognize(raw, { ...config, samples: 64 }).configHash).not.toBe(a.configHash);
    isolated.setTemplates([{ ...template, strokes: select('circle').strokes }]);
    const changed = isolated.recognize(raw, config);
    expect(changed.templateVersion).not.toBe(a.templateVersion);
    expect(changed.rawCandidates[0].score).toBeLessThan(a.rawCandidates[0].score);
  });
});
