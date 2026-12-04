import { useEffect, useRef, useState } from 'react';
import { GestureEngine, type GestureTemplate, type Profile } from '@gesture-lab/engine';
import { compare, csv, evaluate, independent, metrics, sweep, type EvaluationMode, type Rate, type Row } from '../data/benchmark';
import { pointers, splits, type Database, type Sample, type Split } from '../data/schema';
import { splitLabels } from './DataPanel';
import { statusLabels } from './Diagnostics';
import { algorithmLabels, ProfileChoices, resolveProfile } from './Settings';
import { PointerCanvas, type CanvasHandle } from '../input/PointerCanvas';

export const pct = (value: number | null) => value === null ? 'N/A' : (value * 100).toFixed(1) + '%';
export const formattedRate = (r: Rate) => pct(r.value) + ' (' + r.hits + '/' + r.total + ')';
export function download(name: string, mime: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Summary = ReturnType<typeof metrics>;
type SweepRow = ReturnType<typeof sweep>[number];
type Pair = ReturnType<typeof compare>;

function Matrix({ matrix, target, classIds, name }: {
  matrix: Summary['matrix']; target: boolean; classIds: readonly string[]; name: (id?: string) => string;
}) {
  const columns = [...new Set([...(target ? ['accept'] : [...classIds, ...Object.values(matrix).flatMap(Object.keys)]),
    'reject', 'invalid', 'cancelled'])];
  const rows = target ? Object.keys(matrix) : [...new Set([...classIds, ...Object.keys(matrix), 'unknown'])];
  return <div className="table-scroll"><table aria-label={target ? '목표별 판정표' : '혼동표'}>
    <thead><tr><th>{target ? '목표 / 정답' : '정답 / 판정'}</th>{columns.map(column => <th key={column}>{name(column)}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row}>
      <th>{target ? row.split(' / ').map(name).join(' / ') : name(row)}</th>
      {columns.map(column => <td key={column} className={matrix[row]?.[column] ? 'matrix-count' : ''}>{matrix[row]?.[column] ?? '·'}</td>)}
    </tr>)}</tbody>
  </table></div>;
}

function SweepPlot({ rows, mode }: { rows: SweepRow[]; mode: EvaluationMode }) {
  const series = [
    ['approval', '정답 승인', '#31584a'], ['wrong', mode === 'free' ? '오분류' : '잘못된 목표 승인', '#ac3b2b'],
    ['unknown', '미등록 오발동', '#a66c20'], ['reject', '정상 거부', '#655d85'],
  ] as const;
  const x = (i: number) => 48 + i * (490 / (rows.length - 1 || 1));
  const y = (value: number) => 170 - value * 150;
  return <figure className="sweep-chart">
    <figcaption>{series.map(([id, name, color]) => <span key={id} style={{ color }}>● {name}</span>)}</figcaption>
    <svg viewBox="0 0 560 205" role="img" aria-label="임계값에 따른 정답 승인, 오분류, 미등록 오발동, 거부 비율">
      {[0, 0.25, 0.5, 0.75, 1].map(v => <g key={v}><text x="4" y={y(v) + 4}>{v * 100}%</text>
        <line x1="47" x2="538" y1={y(v)} y2={y(v)} /></g>)}
      {rows.map((row, i) => <text key={row.value} x={x(i)} y="190" textAnchor="middle">{row.value}</text>)}
      {series.map(([key, , color]) => {
        const points = rows.flatMap((row, i) => row.metrics[key].value === null ? [] : [[x(i), y(row.metrics[key].value)]]);
        return <g key={key}><polyline points={points.map(p => p.join(',')).join(' ')} stroke={color} />
          {points.map(([px, py]) => <circle key={px} cx={px} cy={py} r="3" fill={color} />)}</g>;
      })}
    </svg>
  </figure>;
}

export function BenchmarkPanel({ db, classes, profile, engine, onReplay, onPersist, onUseProfile, name }:
  { db: Database; classes: readonly GestureTemplate[]; profile: Profile; engine: GestureEngine;
    onReplay: (sample: Sample) => void; onUseProfile: (profile: Profile) => void; name: (id?: string) => string;
    onPersist: (a: Row[], b: Row[] | undefined, profileA: Profile, profileB: Profile | undefined, data: Record<string, unknown>) => void }) {
  const [split, setSplit] = useState<Split>('calibration');
  const [dataset, setDataset] = useState('');
  const [origin, setOrigin] = useState('human');
  const [pointer, setPointer] = useState('');
  const [group, setGroup] = useState('');
  const [mode, setMode] = useState<EvaluationMode>('free');
  const [profileA, setA] = useState('current');
  const [profileB, setB] = useState('lenient');
  const [algorithm, setAlgorithm] = useState<Profile['algorithm'] | ''>('');
  const [sweepKey, setSweepKey] = useState<'minScore' | 'minMargin'>('minScore');
  const [result, setResult] = useState<{ rows: Row[]; metrics: Summary; classIds: string[];
    mode: EvaluationMode; split: Split; origin: string; pointer: string; label: string; dataset: string;
    pair?: Pair; alternate?: Summary; sweep?: SweepRow[] }>();
  const [conditions, setConditions] = useState({ approval: 95, unknown: 2, wrong: 1 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rowLimit, setRowLimit] = useState(30);
  const [preview, setPreview] = useState<Sample>();
  const replay = useRef<CanvasHandle>(null);
  const previewSection = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!preview) return;
    replay.current?.replay(preview.strokes);
    previewSection.current?.scrollIntoView({ block: 'nearest' });
  }, [preview]);
  const datasetName = (sample: Sample) => [sample.datasetId ?? 'local-captures', sample.datasetTemplateVersion ?? '미기록'].join(' · ');
  const versions = [...new Set(db.captures.map(datasetName))].sort();
  const matching = db.captures.filter(s => (!dataset || datasetName(s) === dataset) &&
    s.split === split && s.origin === origin && (!pointer || pointer === s.pointerType) &&
    (!group || s.truthId === group || s.targetId === group));
  const selected = independent(matching, mode);
  const pick = (value: string) => resolveProfile(value, profile, db.profiles);
  function run(kind: 'single' | 'compare' | 'sweep') {
    if (!selected.length) return;
    setBusy(true);
    setError('');
    setRowLimit(30);
    setPreview(undefined);
    setTimeout(() => {
      try {
        const chosen = pick(profileA);
        const a = algorithm ? { ...chosen, algorithm } : chosen;
        const b = kind === 'compare' ? pick(profileB) : undefined;
        const classIds = [...new Set(engine.listTemplates().map(t => t.classId))].filter(id => !a.activeIds || a.activeIds.includes(id));
        const fixedB = b ? { ...b, activeIds: classIds } : undefined;
        const rows = evaluate(engine, selected, a, mode);
        const alternate = fixedB ? evaluate(engine, selected, fixedB, mode) : undefined;
        const swept = kind === 'sweep' ? sweep(engine, selected, a, mode, classIds, sweepKey,
          sweepKey === 'minScore' ? Array.from({ length: 12 }, (_, i) => 40 + i * 5) : [0, 2, 4, 6, 8, 10, 12, 16, 20, 25, 30]) : undefined;
        const summary = metrics(rows, mode, classIds);
        const comparison = alternate ? metrics(alternate, mode, classIds) : undefined;
        setResult({ rows, metrics: summary, classIds, mode, split, origin, pointer, dataset, pair: alternate && compare(rows, alternate),
          alternate: comparison, sweep: swept, label: a.name + (fixedB ? ' / ' + fixedB.name : '') });
        onPersist(rows, alternate, a, fixedB, { mode, split, origin, pointer, group, dataset, summary, comparison, sweep: swept,
          sweepKey: swept ? sweepKey : undefined, sampleIds: rows.map(row => row.sample.sampleId) });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    }, 0);
  }
  const candidates = result?.sweep && result.split === 'calibration' ? result.sweep : [];
  const recommended = [...candidates].filter(row => {
    const { approval, unknown, wrong } = row.metrics;
    return approval.value !== null && approval.value * 100 >= conditions.approval &&
      unknown.value !== null && unknown.value * 100 <= conditions.unknown &&
      wrong.value !== null && wrong.value * 100 <= conditions.wrong;
  }).sort((a, b) => b.metrics.approval.hits - a.metrics.approval.hits || b.metrics.wrong.hits - a.metrics.wrong.hits)[0];
  const tradeOff = [...candidates].filter(row => row.metrics.approval.value !== null)
    .sort((a, b) => a.metrics.wrong.hits - b.metrics.wrong.hits || a.metrics.unknown.hits - b.metrics.unknown.hits ||
      b.metrics.approval.hits - a.metrics.approval.hits)[0];
  const names = (id?: string) => ({ unknown: '미등록', reject: '거부', invalid: '무효', cancelled: '취소', accept: '승인' }[id ?? ''] ?? name(id));
  const metricRows = result && [
    ['정답 승인율', result.metrics.approval, result.alternate?.approval],
    [result.mode === 'free' ? '오분류율' : '잘못된 목표 승인율', result.metrics.wrong, result.alternate?.wrong],
    ['정상 입력 거부율', result.metrics.reject, result.alternate?.reject],
    ['미등록 오발동률', result.metrics.unknown, result.alternate?.unknown],
    ...(result.mode === 'target' ? [['다른 정상 기호 오승인율', result.metrics.knownWrongTarget, result.alternate?.knownWrongTarget]] as const : []),
    ['전체 시도 성공률', result.metrics.allAttempts, result.alternate?.allAttempts],
    ['승인 중 정답 비율', result.metrics.acceptedAccuracy, result.alternate?.acceptedAccuracy],
  ] as const;
  return <section className="benchmark-panel">
    <div className="section-head"><div><h1>데이터셋 평가</h1>
      <p className="muted">활성 기호와 같은 표본으로 기준을 비교합니다. 정답이 없는 표본은 평가에서 제외합니다.</p></div></div>
    <div className="benchmark-controls">
      <label>데이터셋 버전<select value={dataset} onChange={e => setDataset(e.target.value)}><option value="">전체</option>
        {versions.map(key => <option key={key}>{key}</option>)}</select></label>
      <label>분할<select aria-label="분할" value={split} onChange={e => { const value = e.target.value as Split; setSplit(value); setOrigin(value === 'regression' ? 'synthetic' : 'human'); }}>
        {splits.map(s => <option key={s} value={s}>{splitLabels[s]}</option>)}
      </select></label>
      <label>출처<select value={origin} onChange={e => setOrigin(e.target.value)}><option value="human">사람 입력</option><option value="synthetic">합성 입력</option></select></label>
      <label>포인터<select value={pointer} onChange={e => setPointer(e.target.value)}><option value="">전체</option>
        {pointers.map(p => <option key={p} value={p}>{p}</option>)}</select></label>
      <label>기호<select value={group} onChange={e => setGroup(e.target.value)}><option value="">전체</option>
        {classes.map(t => <option key={t.classId} value={t.classId}>{t.name}</option>)}</select></label>
      <label>판정 모드<select value={mode} onChange={e => setMode(e.target.value as EvaluationMode)}><option value="free">자유</option><option value="target">목표</option></select></label>
      <label>알고리즘 A<select value={algorithm} onChange={e => setAlgorithm(e.target.value as typeof algorithm)}>
        <option value="">프로파일 기준</option>
        {Object.entries(algorithmLabels).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select></label>
      {([['A', profileA, setA], ['B', profileB, setB]] as const).map(([label, value, setter]) =>
        <label key={label}>프로파일 {label}<select value={value} onChange={e => setter(e.target.value)}>
          <ProfileChoices saved={db.profiles} />
        </select></label>)}
      <label>스윕 변수<select value={sweepKey} onChange={e => setSweepKey(e.target.value as typeof sweepKey)}>
        <option value="minScore">최소 유사도</option><option value="minMargin">최소 점수 차이</option>
      </select></label>
    </div>
    <div className="row">
      <button className="primary" disabled={!selected.length || busy} onClick={() => run('single')}>평가 실행</button>
      <button disabled={!selected.length || busy} onClick={() => run('compare')}>데이터셋 A/B 비교</button>
      <button disabled={!selected.length || busy} onClick={() => run('sweep')}>임계값 스윕</button>
      <span className="muted">{busy ? '평가 중…' : '독립 표본 ' + selected.length + '개 / 선택 ' + matching.length + '개'}</span>
    </div>
    {error && <p role="alert" className="notice">{error}</p>}
    {!result && <p className="empty">라벨이 있는 표본을 수집하거나 JSON을 가져와 평가하세요.</p>}
    {result && metricRows && <div className="benchmark-result">
      <h2>{result.label} · {splitLabels[result.split]} · {result.origin === 'synthetic' ? '합성' : '사람'} · {result.pointer || '전체 포인터'}</h2>
      {result.dataset && <p className="muted">{result.dataset}</p>}
      <p className="muted">유효 {result.metrics.valid}/{result.metrics.total} · 무효 {result.metrics.invalid} · 취소 {result.metrics.cancelled}
        {' · '}계산 p50 / p95 / 최대 {(Object.values(result.metrics.timing).map(v => v?.toFixed(2) ?? '—').join(' / '))} ms</p>
      <div className="table-scroll"><table aria-label="평가 지표"><thead><tr><th>지표</th><th>A</th>{result.alternate && <th>B</th>}</tr></thead>
        <tbody>{metricRows.map(([title, a, b]) => <tr key={title}><th>{title}</th><td>{formattedRate(a)}</td>
          {b && <td>{formattedRate(b)}</td>}</tr>)}</tbody></table></div>
      <p className="muted">전체 시도 성공률은 정상 입력의 무효·취소도 분모에 포함합니다. 기호별 정답 승인율 평균 {pct(result.metrics.macro)}.</p>
      {result.origin === 'synthetic' && <p className="notice">합성 표본 결과는 실제 사용자 인식률로 해석할 수 없습니다.</p>}
      <details><summary>기호별 정답 승인율</summary><div className="facts">
        {Object.entries(result.metrics.byClass).map(([id, r]) => <span key={id}>{name(id)} {formattedRate(r)}</span>)}</div></details>
      <details open><summary>{result.mode === 'target' ? '목표 / 정답별 승인표' : '혼동표'}</summary>
        <Matrix target={result.mode === 'target'} matrix={result.mode === 'target' ? result.metrics.targetMatrix : result.metrics.matrix}
          classIds={result.classIds} name={names} />
      </details>
      {preview && <section className="benchmark-replay" ref={previewSection} aria-label="표본 원본 재생">
        <div className="row"><h3>원본 · {preview.truthId === null ? '미등록' : name(preview.truthId)}</h3>
          <button onClick={() => replay.current?.replay(preview.strokes)}>다시 재생</button>
          <button onClick={() => onReplay(preview)}>실험실에서 열기</button>
          <button onClick={() => setPreview(undefined)}>미리보기 닫기</button>
        </div>
        <div className="canvas-wrap"><PointerCanvas ref={replay} snapshot={() => ({ context: null, waitMs: 0, manual: false })}
          onCapture={() => undefined} enabled={false} label="평가 표본 캔버스" className="replay-canvas" /></div>
      </section>}
      {result.pair && <details open><summary>입력별 A/B 변경</summary>
        <p className="muted">{['A만 성공', 'B만 성공', '둘 다 실패', '둘 다 성공'].map(group => group + ' ' + result.pair!.filter(p => p.group === group).length).join(' · ')}
          {' · '}새 오발동 {result.pair.filter(p => p.newFalse).length}</p>
        {result.pair.filter(row => row.a.status !== row.b.status || row.a.acceptedId !== row.b.acceptedId).slice(0, rowLimit).map(row =>
          <button key={row.sample.sampleId} onClick={() => setPreview({ ...row.sample })}>{name(row.sample.truthId ?? undefined)} · {statusLabels[row.a.status]} → {statusLabels[row.b.status]}</button>)}
      </details>}
      {result.sweep && <section className="sweep">
        <h3>임계값 변화</h3><p className="muted">스윕에서는 기호별 임계값을 끄고 입력·템플릿과 나머지 설정을 고정합니다.</p>
        <SweepPlot rows={result.sweep} mode={result.mode} />
        <div className="table-scroll"><table><thead><tr><th>기준값</th><th>승인</th><th>오판정</th><th>미등록</th><th>거부</th></tr></thead>
          <tbody>{result.sweep.map(row => <tr key={row.value}><th>{row.value}</th>
            {([row.metrics.approval, row.metrics.wrong, row.metrics.unknown, row.metrics.reject]).map((r, i) => <td key={i}>{formattedRate(r)}</td>)}
          </tr>)}</tbody></table></div>
        {!!candidates.length && <div className="calibration">
          <h3>보정 후보 조건 (%)</h3>
          <div className="row">
            {([['approval', '최소 승인율'], ['unknown', '최대 미등록 오발동률'], ['wrong', '최대 오판정률']] as const).map(([key, title]) =>
              <label key={key}>{title}<input type="number" min="0" max="100" value={conditions[key]} onChange={e =>
                setConditions({ ...conditions, [key]: Math.max(0, Math.min(100, Number(e.target.value))) })} /></label>)}
          </div>
          {recommended ? <div className="row"><p>조건 충족 후보 {recommended.value}</p>
            <button onClick={() => onUseProfile(recommended.profile)}>후보 프로파일 저장·적용</button></div> :
            <p>조건 충족 없음{tradeOff ? ' · 비교 후보 ' + tradeOff.value + ', 정답 승인율 ' + formattedRate(tradeOff.metrics.approval) : ''}</p>}
        </div>}
      </section>}
      <div className="row"><button onClick={() => download('gesture-evaluation.csv', 'text/csv;charset=utf-8', '\ufeff' + csv(result.rows))}>평가 CSV 내보내기</button></div>
      <details><summary>입력별 결과와 원본 재생</summary>
        <div className="table-scroll"><table><thead><tr><th>정답</th><th>판정</th><th>유사도</th><th>시간</th><th>원본</th></tr></thead>
          <tbody>{result.rows.slice(0, rowLimit).map(row => <tr key={row.sample.sampleId}>
            <td>{row.sample.truthId === null ? '미등록' : name(row.sample.truthId)}</td><td>{statusLabels[row.result.status]} {name(row.result.acceptedId)}</td>
            <td>{(row.result.targetScore ?? row.result.rawCandidates[0]?.score)?.toFixed(1) ?? '—'}</td>
            <td>{row.result.computeMs.toFixed(2)} ms</td><td><button onClick={() => setPreview({ ...row.sample })}>재생</button></td>
          </tr>)}</tbody></table></div>
        {result.rows.length > rowLimit && <button onClick={() => setRowLimit(rowLimit + 30)}>30개 더 보기</button>}
      </details>
    </div>}
    {db.experiments.some(experiment => experiment.kind === 'benchmark') && <details><summary>저장한 평가 실험</summary>
      {[...db.experiments].filter(e => e.kind === 'benchmark').sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30).map(experiment =>
        <div className="row" key={experiment.id}><span>{experiment.name} · {experiment.createdAt}</span>
          <button onClick={() => download('gesture-experiment.json', 'application/json', JSON.stringify(experiment, null, 2))}>실험 JSON</button>
          <button onClick={() => {
            const captures = new Map(db.captures.map(sample => [sample.sampleId, sample]));
            const rows = db.evaluations.filter(e => e.experimentId === experiment.id).flatMap(e => {
              const sample = captures.get(e.sampleId);
              return sample ? [{ sample, result: e.result }] : [];
            });
            download('gesture-experiment.csv', 'text/csv;charset=utf-8', '\ufeff' + csv(rows));
          }}>결과 CSV</button>
        </div>)}</details>}
  </section>;
}
