import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { MAX_POINTS, MAX_STROKES, type GestureInput, type Point, type Stroke } from '@gesture-lab/engine';

interface Options<T> {
  snapshot: () => { context: T; waitMs: number; manual: boolean };
  onCapture: (input: GestureInput, context: T, end: number) => void;
  enabled: boolean;
  guide?: readonly Stroke[];
  className?: string;
  label?: string;
}
export interface CanvasHandle {
  clear(): void;
  finish(): void;
  cancel(reason: string): void;
  replay(strokes: readonly Stroke[]): void;
}

function paint(canvas: HTMLCanvasElement, paths: readonly Stroke[], guide?: readonly Stroke[], replayElapsed?: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(width * dpr), h = Math.round(height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (guide?.length) {
    const points = guide.flat();
    const left = Math.min(...points.map(p => p.x)), top = Math.min(...points.map(p => p.y));
    const gw = Math.max(...points.map(p => p.x)) - left, gh = Math.max(...points.map(p => p.y)) - top;
    const scale = Math.min(width, height) * 0.52 / (Math.max(gw, gh) || 1);
    ctx.strokeStyle = '#c78470';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 7]);
    for (const path of guide) {
      ctx.beginPath();
      for (const p of path) ctx.lineTo(width / 2 + (p.x - left - gw / 2) * scale, height / 2 + (p.y - top - gh / 2) * scale);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = '#272828';
  ctx.fillStyle = '#272828';
  for (const path of paths) {
    const visible = replayElapsed === undefined ? path : path.filter(p => p.t <= replayElapsed);
    if (!visible.length) continue;
    if (visible.length === 1) {
      ctx.beginPath();
      ctx.arc(visible[0].x, visible[0].y, 1.8, 0, 2 * Math.PI);
      ctx.fill();
    } else {
      ctx.beginPath();
      for (const p of visible) ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
  }
}

interface Capture<T> {
  input: GestureInput;
  paths: Point[][];
  options: ReturnType<Options<T>['snapshot']>;
  firstTime: number;
  lastTime: number;
  endPerformance: number;
  count: number;
  pointer?: number;
  windowWidth: number;
  windowHeight: number;
}

function installCapture<T>(canvas: HTMLCanvasElement, current: { current: Options<T> }) {
  let active: Capture<T> | undefined;
  let paths: readonly Stroke[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let replayStart: number | undefined;
  let replayEnd = 0;
  function render(now: number) {
    frame = 0;
    const elapsed = replayStart === undefined ? undefined : now - replayStart;
    paint(canvas, paths, current.current.guide, elapsed);
    if (elapsed !== undefined && elapsed < replayEnd) renderNext();
  }
  function renderNext() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  function finish(reason?: string) {
    if (!active) return;
    const capture = active;
    active = undefined;
    clearTimeout(timer);
    if (capture.pointer !== undefined && canvas.hasPointerCapture(capture.pointer)) canvas.releasePointerCapture(capture.pointer);
    current.current.onCapture({ ...capture.input, strokes: capture.paths, cancellation: reason },
      capture.options.context, capture.endPerformance);
    renderNext();
  }
  function add(event: PointerEvent) {
    const capture = active;
    if (!capture) return;
    const box = canvas.getBoundingClientRect();
    if (box.width !== capture.input.viewport?.width || box.height !== capture.input.viewport.height ||
      window.innerWidth !== capture.windowWidth || window.innerHeight !== capture.windowHeight ||
      (window.devicePixelRatio || 1) !== capture.input.viewport.dpr) {
      finish('resize');
      return;
    }
    const point: Point = { x: event.clientX - box.left, y: event.clientY - box.top,
      t: Math.max(0, capture.lastTime, event.timeStamp - capture.firstTime), pressure: event.pressure };
    const path = capture.paths.at(-1)!;
    const previous = path.at(-1);
    capture.lastTime = point.t;
    if (point.x === previous?.x && point.y === previous.y) {
      return;
    }
    if (capture.count >= MAX_POINTS) { finish('point_limit'); return; }
    capture.count++;
    path.push(point);
    renderNext();
  }
  function down(event: PointerEvent) {
    if (!current.current.enabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
    if (active?.pointer !== undefined && active.pointer !== event.pointerId) { finish('multiple_pointers'); return; }
    if (!event.isPrimary) return;
    if (active && active.input.pointerType !== event.pointerType) { finish('multiple_pointers'); return; }
    clearTimeout(timer);
    replayStart = undefined;
    if (!active) {
      const { width, height } = canvas.getBoundingClientRect();
      active = {
        input: {
          captureId: globalThis.crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join(''),
          strokes: [], pointerType: event.pointerType === 'mouse' || event.pointerType === 'pen' || event.pointerType === 'touch' ? event.pointerType : 'unknown',
          viewport: { width, height, dpr: window.devicePixelRatio || 1 },
        },
        paths: [], options: current.current.snapshot(), firstTime: event.timeStamp, lastTime: 0,
        count: 0, pointer: undefined, endPerformance: performance.now(),
        windowWidth: window.innerWidth, windowHeight: window.innerHeight,
      };
      paths = active.paths;
    }
    if (active.paths.length === MAX_STROKES) { finish('stroke_count_limit'); return; }
    active.pointer = event.pointerId;
    active.paths.push([]);
    canvas.setPointerCapture(event.pointerId);
    add(event);
  }
  function move(event: PointerEvent) {
    if (event.pointerId !== active?.pointer) return;
    const samples = event.getCoalescedEvents?.();
    for (const point of samples?.length ? samples : [event]) add(point);
  }
  function up(event: PointerEvent) {
    if (!active || event.pointerId !== active.pointer) return;
    add(event);
    if (!active) return;
    const path = active.paths.at(-1)!;
    // The final timestamp records dwell time even when pointerup repeats the last coordinate.
    if (path.length) path[path.length - 1] = { ...path[path.length - 1], t: active.lastTime };
    active.endPerformance = performance.now();
    active.pointer = undefined;
    if (!active.options.manual) finish();
    else timer = setTimeout(() => finish(), active.options.waitMs);
  }
  function pointerCancel(event: PointerEvent) {
    if (event.pointerId === active?.pointer) finish(event.type);
  }
  const blur = () => finish('window_blur');
  const resize = () => { finish('resize'); renderNext(); };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', pointerCancel);
  canvas.addEventListener('lostpointercapture', pointerCancel);
  window.addEventListener('blur', blur);
  window.addEventListener('resize', resize);
  const observer = new ResizeObserver(() => {
    const box = canvas.getBoundingClientRect();
    if (active?.input.viewport && (box.width !== active.input.viewport.width || box.height !== active.input.viewport.height)) resize();
    else renderNext();
  });
  observer.observe(canvas);
  renderNext();
  return {
    clear() { finish('cleared'); paths = []; replayStart = undefined; renderNext(); },
    finish() { if (active && active.pointer === undefined) finish(); },
    cancel: finish,
    redraw: renderNext,
    replay(strokes: readonly Stroke[]) {
      finish('replay');
      const points = strokes.flat();
      if (!points.length) return;
      const xs = points.map(p => p.x), ys = points.map(p => p.y);
      const left = Math.min(...xs), top = Math.min(...ys);
      const width = Math.max(...xs) - left, height = Math.max(...ys) - top;
      const box = canvas.getBoundingClientRect();
      const scale = Math.min(1, (box.width - 28) / (width || 1), (box.height - 28) / (height || 1));
      const time = Math.min(...points.map(p => p.t));
      paths = strokes.map(path => path.map(p => ({ x: (p.x - left - width / 2) * scale + box.width / 2,
        y: (p.y - top - height / 2) * scale + box.height / 2, t: p.t - time })));
      replayStart = performance.now();
      replayEnd = Math.max(...points.map(p => p.t)) - time;
      renderNext();
    },
    dispose() {
      active = undefined;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', pointerCancel);
      canvas.removeEventListener('lostpointercapture', pointerCancel);
      window.removeEventListener('blur', blur);
      window.removeEventListener('resize', resize);
    },
  };
}

function Canvas<T>({ options, handle }: { options: Options<T>; handle: React.ForwardedRef<CanvasHandle> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef(options);
  const controller = useRef<ReturnType<typeof installCapture<T>> | null>(null);
  useLayoutEffect(() => {
    current.current = options;
  }, [options]);
  useLayoutEffect(() => { controller.current?.redraw(); }, [options.guide]);
  useEffect(() => {
    const instance = installCapture(canvas.current!, current);
    controller.current = instance;
    return () => { instance.dispose(); controller.current = null; };
  }, []);
  useImperativeHandle(handle, () => ({
    clear: () => controller.current?.clear(),
    finish: () => controller.current?.finish(),
    cancel: reason => controller.current?.cancel(reason),
    replay: strokes => controller.current?.replay(strokes),
  }), []);
  return <canvas ref={canvas} className={options.className} aria-label={options.label ?? '제스처 입력 캔버스'}
    data-testid={options.enabled || !options.label ? 'gesture-canvas' : undefined} />;
}

export const PointerCanvas = forwardRef<CanvasHandle, Options<unknown>>((options, handle) =>
  <Canvas options={options} handle={handle} />) as <T>(options: Options<T> & { ref: React.Ref<CanvasHandle> }) => React.ReactNode;
