import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { builtins, GestureEngine, presets, type Profile } from '@gesture-lab/engine';
import { csv, evaluate, independent, metrics, type EvaluationMode } from '../apps/lab/src/data/benchmark';
import { parseDataset, type Sample } from '../apps/lab/src/data/schema';

const { values } = parseArgs({ options: {
  dataset: { type: 'string' }, profile: { type: 'string', default: 'balanced' },
  mode: { type: 'string', default: 'free' }, split: { type: 'string' },
  origin: { type: 'string' }, pointer: { type: 'string' }, csv: { type: 'string' },
  'include-derived': { type: 'boolean' },
} });
if (!values.dataset) throw new Error('npm run benchmark -- --dataset <file.json> [--profile balanced] [--mode free|target]');
if (values.mode !== 'free' && values.mode !== 'target') throw new Error('--mode must be free or target');
const mode: EvaluationMode = values.mode;
const dataset = parseDataset(readFileSync(values.dataset, 'utf8'));
const profile: Profile | undefined = Object.hasOwn(presets, values.profile)
  ? presets[values.profile as keyof typeof presets]
  : dataset.profiles?.find(item => item.id === values.profile || item.profile.name === values.profile)?.profile;
if (!profile) throw new Error('Unknown profile name or ID');
const templates = dataset.userTemplatesEnabled === false ? builtins : [...builtins, ...dataset.templates ?? []];
const engine = new GestureEngine(templates);
const classes = [...new Set(templates.map(t => t.classId))].filter(id => !profile.activeIds || profile.activeIds.includes(id));
const selected = dataset.samples.filter(s => (!values.split || values.split === s.split) &&
  (!values.origin || values.origin === s.origin) && (!values.pointer || values.pointer === s.pointerType));
const partitions = new Map<string, Sample[]>();
for (const sample of selected) {
  const partition = sample.origin + '/' + sample.split;
  const rows = partitions.get(partition) ?? [];
  rows.push(sample);
  partitions.set(partition, rows);
}
const results = [...partitions].map(([partition, samples]) => {
  const inputs = values['include-derived'] && partition.startsWith('synthetic/')
    ? samples.filter(sample => sample.truthId !== undefined && (mode === 'free' || sample.targetId))
    : independent(samples, mode);
  const rows = evaluate(engine, inputs, profile, mode);
  return { partition, rows, metrics: metrics(rows, mode, classes) };
});
if (values.csv) writeFileSync(values.csv, csv(results.flatMap(r => r.rows)));
console.log(JSON.stringify({
  datasetId: dataset.datasetId, mode, profile: profile.name, templates: templates.length, selected: selected.length,
  includesCorrelatedSyntheticVariants: values['include-derived'] ?? false,
  results: results.map(({ partition, metrics }) => ({ partition, metrics })),
}, null, 2));
