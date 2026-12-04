import { useRef, useState } from 'react';
import { builtinClasses, type GestureTemplate } from '@gesture-lab/engine';
import type { Sample, CaptureSettings, Database, Split } from '../data/schema';
import { idPattern, maxImportBytes, splits } from '../data/schema';
import { Trace } from './Trace';

export const splitLabels: Record<Split, string> = {
  train: '템플릿 / 학습', calibration: '보정', 'held-out': '독립 검증', regression: '합성 회귀', play: '전투',
};
type Named = { classes: readonly GestureTemplate[]; name: (id?: string) => string };
const labelValue = (id?: string | null) => id === null ? '*' : id ?? '';
const parseLabel = (value: string) => value === '*' ? null : value || undefined;

export function CollectionControls({ settings, set, classes, autoSave, setAutoSave }:
  { settings: CaptureSettings; set: (s: CaptureSettings) => void; autoSave: boolean; setAutoSave: (value: boolean) => void } & Pick<Named, 'classes'>) {
  return <div className="collection-fields">
    <label>입력 전 정답
      <select value={labelValue(settings.truthId)} onChange={e => set({ ...settings, truthId: parseLabel(e.target.value) })}>
        <option value="">미지정</option><option value="*">미등록 (unknown)</option>
        {classes.map(t => <option key={t.classId} value={t.classId}>{t.name}</option>)}
      </select>
    </label>
    <label>분할
      <select aria-label="분할" value={settings.split} onChange={e => set({ ...settings, split: e.target.value as Split })}>
        {splits.filter(s => s !== 'regression' && s !== 'play').map(s => <option key={s} value={s}>{splitLabels[s]}</option>)}
      </select>
    </label>
    <label>참가자 ID<input maxLength={160} value={settings.participantId} onChange={e => set({ ...settings, participantId: e.target.value })} /></label>
    <label>세션 ID<input maxLength={160} value={settings.sessionId} onChange={e => set({ ...settings, sessionId: e.target.value })} /></label>
    <label>장비<input maxLength={160} placeholder="예 · 트랙패드" value={settings.deviceLabel} onChange={e => set({ ...settings, deviceLabel: e.target.value })} /></label>
    <label className="check"><input type="checkbox" checked={autoSave} onChange={e => setAutoSave(e.target.checked)} />자동 저장</label>
  </div>;
}

export function DatasetPanel({ db, selected, onReplay, onRelabel, onImport, onExport, onClear, classes, name }:
  { db: Database; selected?: Sample; onReplay: (sample: Sample) => void; onRelabel: (sample: Sample, label: string | null) => void;
    onImport: (text: string) => void; onExport: () => void; onClear: () => void } & Named) {
  const file = useRef<HTMLInputElement>(null);
  const [confirmation, setConfirmation] = useState(false);
  const [filter, setFilter] = useState('');
  const [limit, setLimit] = useState(20);
  const captures = db.captures.filter(sample => !filter || sample.split === filter).sort((a, b) =>
    (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  return <section className="data-panel">
    <div className="section-head">
      <div><h2>실험 기록</h2><p className="muted">브라우저에 저장된 표본 {db.captures.length}개 · 평가 {db.evaluations.length}건 · 실험 {db.experiments.length}건</p></div>
      <div className="row">
        <button onClick={onExport}>전체 JSON 내보내기</button>
        <button onClick={() => file.current?.click()}>JSON 가져오기</button>
        <input ref={file} type="file" accept=".json,application/json" aria-label="데이터 JSON 가져오기" className="visually-hidden"
          onChange={async e => {
            const input = e.currentTarget, selected = input.files?.[0];
            input.value = '';
            if (!selected) return;
            if (selected.size > maxImportBytes) { onImport(' '); return; }
            try { onImport(await selected.text()); } catch { onImport(''); }
          }} />
        <button className="danger" onClick={() => setConfirmation(true)}>저장소 초기화</button>
      </div>
    </div>
    {confirmation && <div className="notice" role="alert">
      보관된 캡처, 템플릿, 설정, 평가를 삭제합니다. 전체 JSON으로 백업할 수 있습니다.
      <div className="row"><button className="danger" onClick={() => { setConfirmation(false); onClear(); }}>삭제 확인</button>
        <button onClick={() => setConfirmation(false)}>취소</button></div>
    </div>}
    {db.captures.length > 0 && <label className="small-field">분할 필터<select value={filter} onChange={e => { setFilter(e.target.value); setLimit(20); }}>
      <option value="">전체</option>{splits.map(s => <option key={s} value={s}>{splitLabels[s]}</option>)}
    </select></label>}
    {captures.length === 0 ? <p className="empty">저장된 입력이 없습니다. 데이터 수집에서 정답을 지정하고 그려 보세요.</p> :
      <div className="table-scroll"><table aria-label="저장 표본">
        <thead><tr><th>원본</th><th>정답</th><th>목표</th><th>분할</th><th>출처</th><th>장비</th><th>참가자 · 세션</th></tr></thead>
        <tbody>{captures.slice(0, limit).map(sample => <tr key={sample.sampleId}>
          <td><button onClick={() => onReplay(sample)}>재생 <Trace paths={sample.strokes} className="mini-trace" /></button></td>
          <td>{sample.truthId === null ? '미등록' : name(sample.truthId)}</td><td>{name(sample.targetId)}</td>
          <td>{splitLabels[sample.split]}</td><td>{sample.origin === 'human' ? '사람' : '합성'}</td>
          <td>{sample.pointerType}{sample.deviceLabel ? ' · ' + sample.deviceLabel : ''}</td>
          <td>{sample.participantId} · {sample.sessionId}</td>
        </tr>)}</tbody>
      </table></div>}
    {captures.length > limit && <button onClick={() => setLimit(limit + 20)}>20개 더 보기</button>}
    {selected && db.captures.some(s => s.sampleId === selected.sampleId) && selected.origin === 'human' && selected.split !== 'play' &&
      <form className="row relabel" onSubmit={e => {
        e.preventDefault();
        const label = parseLabel(String(new FormData(e.currentTarget).get('truth')));
        if (label !== undefined) onRelabel(selected, label);
      }}>
        <label>선택한 원본의 수정 정답<select name="truth" required key={selected.sampleId} defaultValue={labelValue(selected.truthId)}>
          <option value="">정답 선택</option><option value="*">미등록</option>
          {classes.map(t => <option key={t.classId} value={t.classId}>{t.name}</option>)}
        </select></label>
        <button>정답 수정</button><small>변경 이력 {selected.labels?.length ?? 0}건</small>
      </form>}
  </section>;
}

export function TemplateForm({ sample, classes, onSave, userEnabled, toggleUser, templateCount }:
  { sample?: Sample; classes: readonly GestureTemplate[]; onSave: (template: GestureTemplate) => void;
    userEnabled: boolean; toggleUser: (enable: boolean) => void; templateCount: number }) {
  const [existing, setExisting] = useState('');
  const [error, setError] = useState('');
  const current = classes.find(t => t.classId === existing);
  const usable = !!sample && sample.split === 'train' && !sample.cancellation &&
    sample.strokes.every(path => path.some(p => p.x !== path[0]?.x || p.y !== path[0]?.y));
  return <details className="template-form">
    <summary>사용자 템플릿</summary>
    <p className="muted">템플릿 / 학습 분할에서 원본을 그리거나 해당 표본을 재생한 다음 등록하세요.</p>
    <label className="check"><input type="checkbox" checked={userEnabled} onChange={e => toggleUser(e.target.checked)} />
      사용자 템플릿 적용 ({templateCount}개)</label>
    <button type="button" onClick={() => toggleUser(false)}>기본 템플릿만 사용</button>
    <form onSubmit={e => {
      e.preventDefault();
      if (!sample || !usable) return;
      const fields = new FormData(e.currentTarget);
      const classId = existing || String(fields.get('classId')).trim();
      const name = current?.name ?? String(fields.get('name')).trim();
      if (!idPattern.test(classId) || !name || (!existing && classes.some(t => t.classId === classId)) ||
          ['unknown', 'reject', 'invalid', 'cancelled'].includes(classId) ||
          builtinClasses.some(t => t.id === classId)) {
        setError('다른 기호와 겹치지 않는 영문 ID와 이름을 입력하세요.');
        return;
      }
      const override = fields.get('threshold');
      onSave({
        id: 'user-' + sample.captureId, classId, name, strokes: sample.strokes, axis: current?.axis,
        closed: fields.has('closed'), orientation: Number(fields.get('orientation')),
        allowReverse: fields.has('reverse'), allowCyclicShift: fields.has('cyclic'), allowMirror: fields.has('mirror'),
        strokeCountPolicy: fields.get('count') === 'any' ? 'any' : 'exact',
        thresholdOverride: override === '' ? undefined : Number(override),
      });
      setError('');
    }}>
      <fieldset disabled={!usable}>
        <label>등록 대상<select value={existing} onChange={e => setExisting(e.target.value)}>
          <option value="">새 기호 만들기</option>
          {classes.map(t => <option key={t.classId} value={t.classId}>{t.name}에 변형 추가</option>)}
        </select></label>
        {!existing && <div className="row">
          <label>기호 ID<input name="classId" placeholder="new_spell" maxLength={128} required /></label>
          <label>이름<input name="name" maxLength={60} required /></label>
        </div>}
        <div key={existing}>
          <div className="row">
            <label>허용 회전 °<input name="orientation" type="number" min="0" max="45" defaultValue={current?.orientation ?? 20} required /></label>
            <label>개별 임계값<input name="threshold" type="number" min="0" max="100" step="0.1" defaultValue={current?.thresholdOverride} /></label>
            <label>획 수<select name="count" defaultValue={current?.strokeCountPolicy ?? 'exact'}><option value="exact">일치</option><option value="any">자유</option></select></label>
          </div>
          <div className="row">
            <label className="check"><input type="checkbox" name="closed" defaultChecked={current?.closed} />닫힌 기호</label>
            <label className="check"><input type="checkbox" name="reverse" defaultChecked={current?.allowReverse ?? true} />역방향</label>
            <label className="check"><input type="checkbox" name="cyclic" defaultChecked={current?.allowCyclicShift} />시작점 이동</label>
            <label className="check"><input type="checkbox" name="mirror" defaultChecked={current?.allowMirror} />반사</label>
          </div>
        </div>
        <button>원본으로 등록</button>
      </fieldset>
    </form>
    {error && <p role="alert" className="notice">{error}</p>}
  </details>;
}
