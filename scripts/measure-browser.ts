import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { parseDataset } from '../apps/lab/src/data/schema';
import { percentile } from '../apps/lab/src/data/benchmark';

const dataset = parseDataset(readFileSync('fixtures/regression/synthetic.json', 'utf8'));
const baseURL = process.env.GESTURE_LAB_URL ?? 'http://localhost:5173';
const channel = process.env.GESTURE_BROWSER === 'chromium' ? undefined : 'chrome';
const browser = await chromium.launch({ channel, headless: true });
const summarize = (values: number[]) => ({
  count: values.length, p50: percentile(values, 0.5), p95: percentile(values, 0.95), max: percentile(values, 1),
});
const count = 204;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await page.goto(baseURL);
  await page.getByRole('button', { name: '자유 인식' }).click();
  const canvas = page.getByTestId('gesture-canvas');
  const box = (await canvas.boundingBox())!;
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const sorted = [...dataset.samples].sort((a, b) =>
    a.sampleId.slice(-2).localeCompare(b.sampleId.slice(-2)) || a.sampleId.localeCompare(b.sampleId));
  const sampleIds = new Set<string>();
  const engineInputs = sorted.slice(0, 252);
  const engineMeasures = await page.evaluate(async inputs => {
    const modulePath = '/packages/gesture-engine/src/index.ts';
    const { GestureEngine, presets, builtins } = await import(modulePath) as typeof import('@gesture-lab/engine');
    const engine = new GestureEngine();
    for (const input of inputs.slice(0, 34)) engine.recognize(input, presets.balanced);
    const ordered: number[] = [], cloud: number[] = [];
    for (const input of inputs.slice(34)) {
      const result = engine.recognize(input, presets.balanced);
      (result.algorithmId === 'point-cloud-p' ? cloud : ordered).push(result.computeMs);
    }
    return { ordered, cloud, templates: builtins.length, resample: presets.balanced.samples };
  }, engineInputs);
  const compare = { compute: [] as number[], feedback: [] as number[] };
  const native = sorted.filter(s => s.strokes.length === 1).slice(0, count + 32);
  for (const [index, sample] of native.entries()) {
    const before = await page.locator('.drawing').getAttribute('data-capture-id');
    const path = sample.strokes[0];
    const move = (i: number) => page.mouse.move(box.x + 20 + path[i].x, box.y + path[i].y);
    await move(0);
    await page.mouse.down();
    const step = Math.ceil(path.length / 8);
    for (let i = step; i < path.length - 1; i += step) await move(i);
    await move(path.length - 1);
    await page.mouse.up();
    try {
      await page.waitForFunction(previous => {
        const id = document.querySelector('.drawing')?.getAttribute('data-capture-id');
        return id && id !== previous && document.querySelector('[data-feedback-ms]');
      }, before, { timeout: 3000 });
    } catch (error) {
      const detail = await page.locator('.result-summary').innerText();
      throw new Error('Capture ' + index + ' (' + sample.sampleId + '): ' + detail + ' / ' + errors.join(' | '), { cause: error });
    }
    if (index < 32) continue;
    sampleIds.add(sample.sampleId);
    compare.compute.push(Number(await page.locator('[data-compute-ms]').getAttribute('data-compute-ms')));
    compare.feedback.push(Number(await page.locator('[data-feedback-ms]').getAttribute('data-feedback-ms')));
  }
  if (sampleIds.size !== count || errors.length) throw new Error('Invalid measurement: ' + JSON.stringify(errors));
  const report = {
    browser: browser.version(), channel: channel ?? 'chromium', viewport: '1280×720, DPR 1, headless',
    profile: 'balanced', templates: engineMeasures.templates, resample: engineMeasures.resample,
    input: 'seeded synthetic replay / native Chromium mouse events',
    engine: {
      warmup: 34, mixed: summarize([...engineMeasures.ordered, ...engineMeasures.cloud]),
      ordered: summarize(engineMeasures.ordered), pointCloud: summarize(engineMeasures.cloud),
    },
    ui: { warmup: 32, distinct: sampleIds.size, compute: summarize(compare.compute), pointerUpToFrame: summarize(compare.feedback) },
  };
  const json = JSON.stringify(report, null, 2) + '\n';
  if (process.argv[2]) writeFileSync(process.argv[2], json);
  console.log(json);
} finally {
  await browser.close();
}
