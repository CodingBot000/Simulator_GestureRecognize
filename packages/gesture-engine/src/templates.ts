import type { GestureTemplate, Stroke } from './types.js';

type Coordinate = readonly [number, number];
const curve = (count: number, fn: (u: number) => Coordinate) =>
  Array.from({ length: count + 1 }, (_, i) => fn(i / count));
const tau = Math.PI * 2;

type Definition = { id: string; name: string; paths: Coordinate[][]; closed?: boolean; axis?: number };
const shapes: Definition[] = [
  { id: 'line_h', name: '가로선', paths: [[[8, 50], [92, 50]]], axis: 0 },
  { id: 'line_v', name: '세로선', paths: [[[50, 8], [50, 92]]], axis: 90 },
  { id: 'slash_up', name: '우상향', paths: [[[15, 85], [85, 15]]], axis: -45 },
  { id: 'slash_down', name: '우하향', paths: [[[15, 15], [85, 85]]], axis: 45 },
  { id: 'v', name: 'V', paths: [[[12, 19], [50, 86], [88, 19]]] },
  { id: 'caret', name: '역 V', paths: [[[12, 81], [50, 14], [88, 81]]] },
  { id: 'zigzag_z', name: 'Z', paths: [[[10, 18], [90, 18], [12, 82], [92, 82]]] },
  { id: 'curve_s', name: 'S', paths: [curve(60, u => [50 - 31 * Math.sin(tau * u + Math.PI / 5), 9 + 82 * u])] },
  { id: 'zigzag_w', name: 'W', paths: [[[7, 20], [25, 80], [50, 34], [75, 80], [93, 20]]] },
  { id: 'zigzag_m', name: 'M', paths: [[[7, 80], [25, 20], [50, 66], [75, 20], [93, 80]]] },
  { id: 'circle', name: '원', closed: true, paths: [curve(72, u => [50 + 38 * Math.sin(tau * u), 50 - 38 * Math.cos(tau * u)])] },
  { id: 'triangle', name: '삼각형', closed: true, paths: [[[50, 9], [92, 84], [8, 84], [50, 9]]] },
  { id: 'square', name: '사각형', closed: true, paths: [[[15, 15], [85, 15], [85, 85], [15, 85], [15, 15]]] },
  { id: 'wave', name: '물결', paths: [curve(48, u => [8 + 84 * u, 50 - 21 * Math.sin(tau * u)])] },
  { id: 'spiral', name: '나선', paths: [curve(120, u => [50 + (4 + 40 * u) * Math.sin(tau * 1.7 * u),
    50 - (4 + 40 * u) * Math.cos(tau * 1.7 * u)])] },
  { id: 'infinity', name: '무한대', closed: true, paths: [curve(88, u => [50 + 41 * Math.sin(tau * u), 50 - 24 * Math.sin(2 * tau * u)])] },
  { id: 'cross_x', name: '교차 X', paths: [[[17, 17], [83, 83]], [[83, 17], [17, 83]]] },
];

export const builtins: readonly GestureTemplate[] = shapes.flatMap(shape =>
  [0, 1, 2].map(variant => {
    let time = 0;
    const strokes: Stroke[] = shape.paths.map(path => path.map(([x, y]) => {
      const dx = x - 50;
      const dy = y - 50;
      const u = variant === 1 ? 1 : variant === 2 ? -1 : 0;
      return {
        x: x + u * (0.06 * dy + 2.0 * Math.sin(dy / 25)),
        y: y + u * (0.09 * dy + 2.8 * Math.sin(dx / 25)),
        t: time++ * 8,
      };
    }));
    return {
      id: shape.id + '-' + variant, classId: shape.id, name: shape.name,
      strokes, closed: shape.closed ?? false, orientation: 45, axis: shape.axis, allowReverse: true,
      allowCyclicShift: !!shape.closed && shape.id !== 'infinity', allowMirror: false,
      strokeCountPolicy: 'exact', builtin: true,
    };
  }),
);
export const builtinClasses = builtins.filter(template => template.id.endsWith('-0'));
