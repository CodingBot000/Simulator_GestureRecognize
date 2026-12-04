import { useId } from 'react';
import type { XY } from '@gesture-lab/engine';

type Paths = readonly (readonly XY[])[];
export function Trace({ paths, overlay, fixed = false, annotate = false, className = '' }:
  { paths: Paths; overlay?: Paths; fixed?: boolean; annotate?: boolean; className?: string }) {
  const arrow = useId();
  const all = paths.flat().concat(overlay?.flat() ?? []);
  if (!all.length) return <svg className={className} viewBox="0 0 100 100" aria-hidden="true" />;
  const left = Math.min(...all.map(p => p.x)), top = Math.min(...all.map(p => p.y));
  const width = Math.max(...all.map(p => p.x)) - left, height = Math.max(...all.map(p => p.y)) - top;
  const scale = 82 / (Math.max(width, height) || 1);
  const x = (p: XY) => fixed ? 50 + p.x * 72 : 50 + (p.x - left - width / 2) * scale;
  const y = (p: XY) => fixed ? 50 + p.y * 72 : 50 + (p.y - top - height / 2) * scale;
  const polyline = (path: readonly XY[]) => path.map(p => x(p) + ',' + y(p)).join(' ');
  return <svg className={className} viewBox="0 0 100 100" aria-hidden="true">
    {annotate && <defs><marker id={arrow} markerWidth="5" markerHeight="5" refX="4" refY="2" orient="auto">
      <path d="M 0,0 4,2 0,4" fill="none" stroke="currentColor" strokeWidth=".8" />
    </marker></defs>}
    {overlay?.map((path, i) => <polyline key={i} points={polyline(path)} className="trace-overlay" />)}
    {paths.map((path, i) => {
      if (!path.length) return null;
      const first = path[0], last = path.at(-1)!;
      const middle = path[Math.floor((path.length - 1) / 2)], next = path[Math.min(path.length - 1, Math.floor((path.length - 1) / 2) + 1)];
      return <g key={i}>
        <polyline points={polyline(path)} className="trace-line" />
        {annotate && <><circle cx={x(first)} cy={y(first)} r="3.2" className="trace-start" />
          <path d={'M' + x(middle) + ',' + y(middle) + ' L' + x(next) + ',' + y(next)}
            stroke="currentColor" strokeWidth="1.35" markerEnd={'url(#' + arrow + ')'} />
          <circle cx={x(last)} cy={y(last)} r="2.1" className="trace-end" /></>}
      </g>;
    })}
  </svg>;
}
