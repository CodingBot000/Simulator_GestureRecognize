import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { builtins, stableHash, type GestureTemplate, type Point } from '@gesture-lab/engine';
import type { Dataset, Sample } from '../apps/lab/src/data/schema';

const { values } = parseArgs({ options: { seed: { type: 'string', default: '20261205' } } });
const seed = Number(values.seed);
if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('--seed requires a uint32');

let state = seed >>> 0;
function random() {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return state / 4294967296;
}
function gaussian() { return Math.sqrt(-2 * Math.log(Math.max(random(), 1e-9))) * Math.cos(2 * Math.PI * random()); }

function transform(template: GestureTemplate, index: number) {
  const draw = template.strokes.map(path => [...path]);
  const description = ['weak+translation', 'scale', 'rotation', 'aspect', 'noise', 'rounded', 'endpoint-shortened',
    'sparse', 'reversed', 'shifted-or-reordered', 'irregular-time', 'strong-combination'][index];
  // Some controls have no effect when the source has no applicable structure.
  let angle = 0, aspect = 1, noise = 0, scale = 1.55, xOffset = 73, yOffset = 34;
  if (index === 0) {
    angle = (random() - 0.5) * 10; xOffset = random() * 150; yOffset = random() * 110;
  }
  if (index === 1) scale = 0.5 + 1.5 * random();
  if (index === 2) angle = [5, 10, 20, 35, 45][Math.floor(random() * 5)] * (random() < 0.5 ? -1 : 1);
  if (index === 3) aspect = 0.7 + random() * 0.6;
  if (index === 4) noise = [1, 3, 6][Math.floor(random() * 3)];
  if (index === 8) draw.forEach(path => path.reverse());
  if (index === 9) {
    if (draw.length > 1) draw.reverse();
    else if (template.allowCyclicShift) {
      const path = draw[0].slice(0, -1);
      const start = Math.floor(random() * path.length);
      draw[0] = [...path.slice(start), ...path.slice(0, start), path[start]];
    }
  }
  if (index === 11) {
    angle = 26 * (random() < 0.5 ? -1 : 1); noise = 1; aspect = 0.83; scale = 1.1;
  }
  const radians = angle * Math.PI / 180;
  let t = 0;
  const strokes = draw.map(original => {
    let path = original;
    if (index === 5 && path.length > 2) {
      path = path.flatMap((p, i) => {
        if (!i || i === path.length - 1) return [p];
        const close = (q: Point) => ({ x: 0.8 * p.x + 0.2 * q.x, y: 0.8 * p.y + 0.2 * q.y, t: p.t });
        return [close(path[i - 1]), close(path[i + 1])];
      });
    }
    if (index === 6) {
      if (path.length > 12) path = path.slice(0, Math.ceil(path.length * 0.82));
      else {
        const a = path.at(-2)!, b = path.at(-1)!;
        path = [...path.slice(0, -1), { ...b, x: b.x * 0.72 + a.x * 0.28, y: b.y * 0.72 + a.y * 0.28 }];
      }
    }
    if (index === 7) {
      const step = template.closed ? Math.min(5, Math.max(1, Math.floor((path.length - 1) / 3))) : 5;
      path = path.filter((_, i) => i % step === 0 || i === path.length - 1);
    }
    return path.map(p => {
      const x = (p.x - 50) * aspect, y = p.y - 50;
      const point = { x: 50 + xOffset + scale * (x * Math.cos(radians) - y * Math.sin(radians)) + (noise ? gaussian() * noise : 0),
        y: 50 + yOffset + scale * (x * Math.sin(radians) + y * Math.cos(radians)) + (noise ? gaussian() * noise : 0), t };
      t += index === 10 ? Math.round(2 + 30 * random()) : 7;
      return { x: +point.x.toFixed(4), y: +point.y.toFixed(4), t: point.t };
    });
  });
  return { strokes, description: description + ' · rotation=' + angle.toFixed(2) + ', aspect=' + aspect.toFixed(2) +
    ', noise=' + noise + ', scale=' + scale.toFixed(2), strong: [2, 4, 6, 11].includes(index) };
}

const samples: Sample[] = builtins.flatMap(template => Array.from({ length: 12 }, (_, index) => {
  const variant = transform(template, index);
  const sampleId = 'synthetic-' + template.id + '-' + String(index).padStart(2, '0');
  return {
    sampleId, captureId: sampleId, sourceGroupId: 'source-' + template.id, origin: 'synthetic', split: 'regression',
    truthId: template.classId, targetId: template.classId,
    participantId: 'synthetic', sessionId: 'seed-' + seed, deviceLabel: 'generated', pointerType: 'unknown',
    strokes: variant.strokes, transform: { source: template.id, seed, description: (variant.strong ? 'stress · ' : '') + variant.description },
  };
}));
const dataset: Dataset = { schemaVersion: 1, datasetId: 'synthetic-regression-' + seed,
  templateVersion: 'templates-v1-' + stableHash(builtins), samples };
writeFileSync('fixtures/builtin-templates.json', JSON.stringify(builtins));
writeFileSync('fixtures/regression/synthetic.json', JSON.stringify(dataset));
console.log(samples.length + ' synthetic captures / ' + builtins.length + ' source groups / seed ' + seed);
