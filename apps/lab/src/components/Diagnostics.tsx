import type { Candidate, GestureInput, RecognitionResult } from '@gesture-lab/engine';
import { Trace } from './Trace';

export const statusLabels: Record<RecognitionResult['status'], string> = {
  accepted: '성공', wrong_gesture: '다른 기호로 판정', ambiguous: '모호함', low_score: '낮은 유사도',
  structure_mismatch: '구조 불일치', invalid: '입력 무효', cancelled: '취소',
  unsupported: '알고리즘 미지원', no_candidates: '후보 없음',
};
const reasons: Record<string, string> = {
  stroke_count: '획 수 기준', axis: '직선 축 허용 범위', straightness: '최소 직선성', closure: '최대 폐합 간격',
  crossing: 'X 교차 검사', minimum_size: '최소 길이 또는 대각선', invalid_point: '유효하지 않은 좌표·시간',
  empty_stroke: '빈 획', stroke_count_limit: '획 수 제한', degenerate_stroke: '이동 없는 획',
  point_limit: '점 수 제한', ordered_single_stroke: '순서 기반 인식은 단일 획을 지원합니다.',
  pointercancel: '포인터 취소', lostpointercapture: '포인터 캡처 해제', window_blur: '창 포커스 해제',
  resize: '화면 크기 변경', multiple_pointers: '여러 포인터 입력', cleared: '입력 지우기',
  mode_changed: '모드 변경', replay: '다른 입력 재생', round_ended: '라운드 종료',
  low_score: '최저 유사도 미달', wrong_gesture: '경쟁 기호 우세', ambiguous: '1·2위 점수 차이 부족',
  no_candidates: '활성 기호 중 비교 후보 없음', unsupported: '이 알고리즘으로 비교할 수 없음',
};
const format = (n: number | null | undefined, digits = 1) => n == null ? '—' : n.toFixed(digits);
const describeReason = (reason: string) => reasons[reason] ?? reason;

export function ResultSummary({ result, name }: { result?: RecognitionResult; name: (id?: string) => string }) {
  const first = result?.eligibleCandidates[0] ?? result?.rawCandidates[0];
  return <section className="result-summary" aria-live="polite">
    <div className="result-head"><h2>판정 결과</h2><span data-testid="status"
      className={'result-state ' + (result?.status ?? '')}>{result ? statusLabels[result.status] : '입력 대기'}</span></div>
    <div className="score-line"><strong>{format(result?.targetScore ?? first?.score)}</strong><span>유사도 / 100</span></div>
    <p>{result ? result.acceptedId ? name(result.acceptedId) + (result.ambiguityFlag ? ' · 경쟁 후보 근접' : '') :
      result.reasonCodes.map(describeReason).join(' · ') : '캔버스에 기호를 그려 주세요.'}</p>
    {result && <div className="result-meta">
      <span>목표 {name(result.expectedId)}</span><span>1·2위 차이 {format(result.margin)}</span>
      <span>최저 점수 {format(result.threshold)}</span><span data-compute-ms={result.computeMs}>계산 {format(result.computeMs, 2)} ms</span>
    </div>}
  </section>;
}

export function Diagnostics({ input, result, profile, ab, name, feedbackMs }: {
  input?: GestureInput; result?: RecognitionResult; profile?: string;
  ab?: [RecognitionResult, RecognitionResult, string, string]; name: (id?: string) => string; feedbackMs?: number;
}) {
  const best = result?.eligibleCandidates[0] ?? result?.rawCandidates[0];
  let offset = 0;
  const overlay = best?.strokeSizes?.map(size => {
    const path = best.points.slice(offset, offset + size);
    offset += size;
    return path;
  }) ?? (best ? [best.points] : undefined);
  const f = result?.features;
  const list = (items: Candidate[]) => items.slice(0, 5).map((item, index) => <tr key={item.classId}>
    <td>{index + 1}</td><td>{name(item.classId)}</td><td>{format(item.score)}</td>
    <td>{format(item.distance, 4)}</td><td>{item.reasons.map(describeReason).join(', ') || '통과'}</td>
  </tr>);
  return <section className="diagnostics">
    <h2>입력 진단</h2>
    <div className="trace-grid">
      <figure><figcaption>원본 궤적</figcaption><Trace paths={input?.strokes ?? []} annotate /></figure>
      <figure><figcaption>균등 리샘플</figcaption><Trace paths={result?.resampled ?? []} annotate /></figure>
      <figure><figcaption>정규화 · 최근접 템플릿</figcaption>
        <Trace paths={result?.normalized ?? []} overlay={overlay} fixed annotate /></figure>
    </div>
    {f && <div className="facts">
      <span>길이 {format(f.length)} px</span><span>너비 × 높이 {format(f.width)} × {format(f.height)} px</span>
      <span>대각선 {format(f.diagonal)} px</span><span>직선성 {format(f.straightness, 2)}</span>
      <span>폐합 {format(f.closure, 2)}</span><span>축 {format(f.axis)}°</span><span>교차 {f.crossing ? '있음' : '없음'}</span>
      <span>모서리 {f.corners} · 획 {f.strokeCount}</span><span>점 {f.rawPoints} → {result?.resampled.flat().length}</span>
      <span>{input?.pointerType} · {format(f.durationMs)} ms</span><span data-feedback-ms={feedbackMs}>피드백 {format(feedbackMs, 2)} ms</span>
      <span>시작 ({format(f.start.x)}, {format(f.start.y)})</span><span>끝 ({format(f.end.x)}, {format(f.end.y)})</span>
    </div>}
    {result && <details open>
      <summary>인식 후보 상위 5개</summary>
      <p className="muted">{result.algorithmId} · {profile} · {result.configHash} · {result.templateVersion}
        {' · '}{result.activeIds ? '활성 기호 ' + result.activeIds.length + '개로 제한' : '활성 기호 전체'}
        {result.expectedId && result.policy.targetPolicy === 'only' ? ' · 목표만 판정' : ''}</p>
      <div className="candidate-grid">
        {([['원점수 순위', result.rawCandidates], ['구조 통과 순위', result.eligibleCandidates]] as const).map(([label, items]) =>
          <div key={label}><h3>{label}</h3><div className="table-scroll"><table>
            <thead><tr><th>순위</th><th>기호</th><th>점수</th><th>거리 D</th><th>구조</th></tr></thead>
            <tbody>{list(items)}</tbody></table></div></div>)}
      </div>
    </details>}
    {ab && <div className="candidate-grid ab-result" data-testid="ab-result">
      {[0, 1].map(i => {
        const current = ab[i] as RecognitionResult;
        return <div key={i}><strong>{i ? 'B' : 'A'} · {ab[i + 2] as string}</strong>
          <p>{statusLabels[current.status]} · {name(current.acceptedId)} · {format(current.targetScore ?? current.rawCandidates[0]?.score)}</p>
          <small>점수 차이 {format(current.margin)} · 임계값 {format(current.threshold)} · {current.templateVersion}</small>
          {!!current.reasonCodes.length && <p>{current.reasonCodes.map(describeReason).join(' · ')}</p>}
        </div>;
      })}
    </div>}
  </section>;
}
