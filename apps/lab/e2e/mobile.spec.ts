import { test, expect } from '@playwright/test';

test('모바일 레이아웃, DPR 2, 터치 에뮬레이션, 캔버스만 터치 스크롤 차단', async ({ page, context }, info) => {
  await page.goto('/');
  const canvas = page.getByTestId('gesture-canvas');
  await expect(canvas).toBeInViewport({ ratio: 1 });
  const result = page.locator('.result-summary');
  await expect(result).toBeInViewport({ ratio: 1 });
  const library = page.getByRole('button', { name: /기호 선택/ });
  await expect(library).toBeInViewport({ ratio: 1 });
  await expect(library).toHaveAttribute('aria-expanded', 'false');
  await library.click();
  await expect(page.getByRole('button', { name: '세로선', exact: true })).toBeVisible();
  await library.click();
  const box = (await canvas.boundingBox())!;
  const resultBox = (await result.boundingBox())!;
  const nav = (await page.getByRole('navigation').boundingBox())!;
  expect(box.y - (nav.y + nav.height)).toBeLessThan(20);
  expect(resultBox.x).toBeGreaterThan(box.x + box.width);
  expect(resultBox.y).toBeLessThan(box.y + box.height / 2);
  expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(1);
  expect(box.width).toBeGreaterThan(page.viewportSize()!.width * 0.44);
  expect(box.width).toBeLessThan(page.viewportSize()!.width * 0.5);
  const dimensions = await canvas.evaluate((element: HTMLCanvasElement) => ({
    css: element.clientWidth, canvas: element.width, root: document.documentElement.scrollWidth,
    view: innerWidth, ratio: devicePixelRatio, touch: getComputedStyle(element).touchAction,
    bodyTouch: getComputedStyle(document.body).touchAction,
  }));
  expect(dimensions.ratio).toBe(2);
  expect(Math.abs(dimensions.canvas - dimensions.css * 2)).toBeLessThanOrEqual(1);
  expect(dimensions.root).toBe(dimensions.view);
  expect(dimensions.touch).toBe('none');
  expect(dimensions.bodyTouch).toBe('auto');
  const cdp = await context.newCDPSession(page);
  const y = Math.round(box.y + box.height / 2);
  const xs = Array.from({ length: 8 }, (_, i) => Math.round(box.x + box.width * (0.1 + 0.8 * i / 7)));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: xs[0], y }] });
  for (const x of xs.slice(1)) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.getByTestId('status')).toHaveText('성공');
  await expect(result).toBeInViewport({ ratio: 1 });
  const diagnostics = page.getByRole('button', { name: '입력 진단 · A/B 비교' });
  await expect(diagnostics).toHaveAttribute('aria-expanded', 'false');
  await diagnostics.click();
  await expect(page.getByText(/^touch · /)).toBeVisible();
  await diagnostics.click();
  await page.screenshot({ path: info.outputPath('mobile-touch.png'), fullPage: true });

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: xs[0], y, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: xs[0], y, id: 1 }, { x: xs[2], y: y + 20, id: 2 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.getByTestId('status')).toHaveText('취소');
  await expect(result.getByText('여러 포인터 입력', { exact: true })).toBeVisible();
});
