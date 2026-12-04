import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import { builtinClasses, type Stroke } from '@gesture-lab/engine';
import { parseDataset } from '../src/data/schema';

const canonical = (id: string) => builtinClasses.find(t => t.classId === id)!.strokes;
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const status = (page: Page) => page.getByTestId('status');
const canvas = (page: Page) => page.getByTestId('gesture-canvas');
const currentMode = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click();

async function draw(page: Page, strokes: readonly Stroke[], options: { offsetX?: number; offsetY?: number; scale?: number } = {}) {
  await canvas(page).scrollIntoViewIfNeeded();
  const box = (await canvas(page).boundingBox())!;
  const { offsetX = 35, offsetY = Math.min(35, box.height / 8), scale = 1.4 } = options;
  for (const stroke of strokes) {
    if (!stroke.length) continue;
    const first = stroke[0];
    await page.mouse.move(box.x + offsetX + first.x * scale, box.y + offsetY + first.y * scale);
    await page.mouse.down();
    for (const point of stroke.slice(1)) await page.mouse.move(box.x + offsetX + point.x * scale, box.y + offsetY + point.y * scale);
    await page.mouse.up();
  }
}

test.beforeEach(async ({ page }) => { await page.goto('/'); });

test('H, Z, 원과 위치·크기 변화, 원본 진단, 캔버스 밖에서 종료', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await expect(page.locator('.glyph')).toHaveCount(17);
  for (const [id, label] of [['line_h', '가로선'], ['zigzag_z', 'Z'], ['circle', '원']]) {
    await button(page, label).click();
    const shape = canonical(id).map(s => s.filter((_, i) => s.length <= 6 || i % 6 === 0 || i === s.length - 1));
    await draw(page, shape);
    await expect(status(page)).toHaveText('성공');
    await draw(page, shape, { offsetX: 147, offsetY: 115, scale: 0.75 });
    await expect(status(page)).toHaveText('성공');
  }
  await button(page, '가로선').click();
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 110);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 20, box.y + 110, { steps: 7 });
  await page.mouse.up();
  await expect(status(page)).toHaveText('성공');
  await expect(page.getByText('원점수 순위')).toBeVisible();
  await expect(page.getByText('구조 통과 순위')).toBeVisible();
  await expect(page.getByText(/피드백 [\d.]+ ms/)).toBeVisible();
  expect(errors).toEqual([]);
  await page.screenshot({ path: info.outputPath('desktop-recognition.png') });
});

test('사전 준비 경계 입력의 엄격·관대 A/B, 자유 낙서와 다른 목표 거절', async ({ page }) => {
  const fixture = parseDataset(await readFile('fixtures/regression/hand-designed.json', 'utf8'));
  const boundary = fixture.samples.find(s => s.sampleId === 'frozen-short-line')!;
  await draw(page, boundary.strokes, { scale: 1 });
  await expect(status(page)).toHaveText('성공');
  await button(page, 'A/B 고정 비교').click();
  await expect(page.getByTestId('ab-result')).toContainText('입력 무효');
  await expect(page.getByTestId('ab-result')).toContainText('성공');
  await button(page, '엄격').click();
  await button(page, '원본 재평가').click();
  await expect(status(page)).toHaveText('입력 무효');
  await button(page, '균형').click();
  await button(page, 'Z').click();
  await draw(page, canonical('line_h'));
  await expect(status(page)).toHaveText('다른 기호로 판정');
  await currentMode(page, '자유 인식');
  await draw(page, fixture.samples[0].strokes);
  await expect(status(page)).not.toHaveText('성공');
  await expect(status(page)).not.toHaveText('입력 대기');
});

test('다중 획 X와 연속 주문의 서로 다른 확정 흐름', async ({ page }) => {
  await currentMode(page, '다중 획');
  const shape = canonical('cross_x');
  await draw(page, [shape[0]]);
  await expect(status(page)).toHaveText('입력 대기');
  await draw(page, [shape[1]]);
  await button(page, '획 판정').click();
  await expect(status(page)).toHaveText('성공');
  await expect(page.getByText(/point-cloud-p · 균형/)).toBeVisible();
  await button(page, '지우기').click();
  await draw(page, shape);
  await expect(status(page)).toHaveText('성공');
  await currentMode(page, '연속 주문');
  await draw(page, canonical('line_h'));
  await expect(page.locator('.target-preview')).toContainText('Z');
  await draw(page, canonical('zigzag_z'));
  await expect(page.locator('.target-preview')).toContainText('원');
  const circle = canonical('circle').map(s => s.filter((_, i) => i % 6 === 0));
  await draw(page, circle);
  await expect(page.getByText('완료 1회')).toBeVisible();
});

test('사용자 템플릿, 라벨, 다시 열기, 백업 복원, 충돌 거절, 벤치마크', async ({ page, browser }, info) => {
  await currentMode(page, '데이터 수집');
  await page.getByLabel('입력 전 정답').selectOption('line_h');
  await page.getByLabel('분할', { exact: true }).selectOption('train');
  await draw(page, canonical('line_h'));
  await button(page, '원본 저장').click();
  const records = page.getByRole('table', { name: '저장 표본' });
  await expect(records.getByText('가로선', { exact: true }).first()).toBeVisible();
  await page.getByText('사용자 템플릿', { exact: true }).click();
  await page.getByLabel('등록 대상').selectOption('line_h');
  await button(page, '원본으로 등록').click();
  await expect(page.getByText('사용자 템플릿을 저장했습니다.')).toBeVisible();
  await page.reload();
  await expect(records.getByText('가로선', { exact: true }).first()).toBeVisible();
  const imported = page.getByLabel('데이터 JSON 가져오기');
  await imported.setInputFiles('fixtures/regression/hand-designed.json');
  await expect(page.getByText('JSON 데이터를 가져왔습니다.')).toBeVisible();
  await expect(records.locator('tbody tr')).toHaveCount(6);
  await imported.setInputFiles('fixtures/regression/hand-designed.json');
  await expect(page.getByRole('alert')).toContainText('중복 표본 ID');
  await expect(records.locator('tbody tr')).toHaveCount(6);
  const waiting = page.waitForEvent('download');
  await button(page, '전체 JSON 내보내기').click();
  const download = await waiting;
  const backupPath = (await download.path())!;
  const backup = parseDataset(await readFile(backupPath, 'utf8'));
  expect(backup.samples.length).toBe(6);
  expect(backup.templates?.length).toBe(1);
  const isolated = await browser.newContext();
  try {
    const fresh = await isolated.newPage();
    await fresh.goto(page.url());
    await expect(fresh.getByText('저장된 입력이 없습니다.', { exact: false })).toBeVisible();
    await fresh.getByLabel('데이터 JSON 가져오기').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: await readFile(backupPath) });
    await expect(fresh.getByRole('table', { name: '저장 표본' }).locator('tbody tr')).toHaveCount(6);
  } finally {
    await isolated.close();
  }
  await currentMode(page, '평가');
  await page.getByLabel('분할', { exact: true }).selectOption('regression');
  await button(page, '평가 실행').click();
  await expect(page.getByRole('table', { name: '혼동표' })).toBeVisible();
  await expect(page.getByText('유효 4/5', { exact: false })).toBeVisible();
  await button(page, '데이터셋 A/B 비교').click();
  await expect(page.getByText('입력별 A/B 변경')).toBeVisible();
  await button(page, '임계값 스윕').click();
  await expect(page.getByRole('img', { name: /임계값에 따른/ })).toBeVisible();
  await expect(page.getByText('스윕에서는 기호별', { exact: false })).toBeVisible();
  await page.screenshot({ path: info.outputPath('benchmark.png') });
  await page.locator('.sweep-chart').screenshot({ path: info.outputPath('sweep.png') });
  await page.getByText('입력별 결과와 원본 재생', { exact: true }).click();
  await page.locator('.benchmark-result').getByRole('button', { name: '재생', exact: true }).first().click();
  await expect(page.getByRole('region', { name: '표본 원본 재생' })).toBeVisible();
  await expect.poll(() => page.locator('.replay-canvas').evaluate((canvas: HTMLCanvasElement) =>
    canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some((value, i) => i % 4 === 3 && value > 0))).toBe(true);
  await expect(page.getByRole('heading', { name: '데이터셋 평가' })).toBeVisible();
});

test('그리기 도중 변경된 설정은 다음 입력과 수동 재평가에 적용', async ({ page }) => {
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + 38, box.y + 85);
  await page.mouse.down();
  await page.mouse.move(box.x + 88, box.y + 85);
  await page.getByLabel('알고리즘').selectOption('point-cloud-p');
  await page.mouse.move(box.x + 190, box.y + 85);
  await page.mouse.up();
  await expect(status(page)).toHaveText('성공');
  await expect(page.getByText(/ordered-shape-v1 · 균형/)).toBeVisible();
  await button(page, '원본 재평가').click();
  await expect(status(page)).toHaveText('성공');
  await expect(page.getByText(/point-cloud-p · 균형/)).toBeVisible();
});

test('전투 성공 1회, 재평가·오입력·취소는 공격하지 않고 60초 완료', async ({ page }, info) => {
  await currentMode(page, '미니 전투');
  await button(page, '라운드 시작').click();
  const read = () => page.evaluate(() => JSON.parse(window.render_game_to_text!()) as { expected: string; attacks: number });
  const first = await read();
  await draw(page, canonical(first.expected).map(s => s.filter((_, i) => s.length <= 6 || i % 6 === 0)));
  await expect(page.getByTestId('attack-count')).toHaveText('1');
  await button(page, '원본 재평가').click();
  await expect(page.getByTestId('attack-count')).toHaveText('1');
  await button(page, '마지막 공격을 오발동으로 표시').click();
  await expect(page.getByTestId('round-results')).toContainText('사용자가 표시한 오발동 1회');
  await expect(page.getByTestId('attack-count')).toHaveText('1');
  const next = await read();
  await draw(page, canonical(next.expected === 'line_h' ? 'line_v' : 'line_h'));
  await expect(status(page)).not.toHaveText('성공');
  await expect(page.getByTestId('attack-count')).toHaveText('1');
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + 45, box.y + 65);
  await page.mouse.down();
  await page.mouse.move(box.x + 146, box.y + 65, { steps: 3 });
  await canvas(page).dispatchEvent('pointercancel', { pointerId: 1, pointerType: 'mouse', bubbles: true });
  await page.mouse.up();
  await expect(status(page)).toHaveText('취소');
  await expect(page.getByTestId('attack-count')).toHaveText('1');
  await page.locator('.canvas-wrap').scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('battle.png') });
  await page.evaluate(() => window.advanceTime!(60000));
  await expect(button(page, '라운드 시작')).toBeEnabled();
  await expect(page.getByTestId('round-results')).toContainText('라운드 완수 100.0% (1/1)');
});

test('저장소 실패에도 입력 가능, 저장된 데이터 유지, 진행 중 화면 변경은 취소', async ({ page, context }) => {
  await draw(page, canonical('line_h'));
  await button(page, '원본 저장').click();
  await expect(page.getByText('원본을 저장했습니다.')).toBeVisible();
  const restricted = await context.newPage();
  await restricted.addInitScript(() => {
    Object.defineProperty(window.indexedDB, 'open', { value: () => { throw new DOMException('fixture IDB denied', 'SecurityError'); } });
  });
  await restricted.goto('/');
  await expect(restricted.getByRole('alert')).toContainText('저장소를 열 수 없습니다');
  await draw(restricted, canonical('line_h'));
  await expect(status(restricted)).toHaveText('성공');
  await button(restricted, '원본 저장').click();
  await expect(restricted.getByRole('alert')).toContainText('저장소 작업 실패');
  await restricted.close();
  await page.reload();
  await expect(page.getByRole('table', { name: '저장 표본' }).locator('tbody tr')).toHaveCount(1);
  await canvas(page).scrollIntoViewIfNeeded();
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + 25, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 80);
  await page.setViewportSize({ width: 1190, height: 740 });
  await page.mouse.up();
  await expect(status(page)).toHaveText('취소');
  await expect(page.getByText('화면 크기 변경', { exact: true })).toBeVisible();
});
