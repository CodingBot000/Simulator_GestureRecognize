import type { GestureTemplate } from '@gesture-lab/engine';
import { formattedRate } from '../components/BenchmarkPanel';
import { Trace } from '../components/Trace';
import type { Experiment } from '../data/schema';
import { expected, roundStats, type Round, type RoundMode } from './round';

export function EnemyField({ round, classes }: { round: Round; classes: readonly GestureTemplate[] }) {
  return <div className="enemy-field" aria-label="전투 대상">
    {round.enemies.map((enemy, index) => {
      const t = classes.find(t => t.classId === enemy.classId);
      return <div className={'enemy ' + (index === 0 ? 'lead' : '')} key={enemy.id}>
        {round.mode === 'target' && t && <span title={t.name} className="enemy-mark"><Trace paths={t.strokes} /></span>}
        <svg viewBox="0 0 60 56" role="img" aria-label={'적 · 체력 ' + enemy.hp}>
          <path d="M4 53 Q13 46 12 32 L8 23 Q18 25 21 16 Q29 2 40 12 Q47 16 48 27 L56 24 Q51 35 49 44 L55 53 Q41 53 35 49 Q25 55 4 53Z" />
          <path d="M26 30l5 1m6-1 4-2" className="enemy-eyes" />
        </svg>
        <small>{enemy.hp} HP</small>
      </div>;
    })}
  </div>;
}

export interface PlayOptions {
  mode: RoundMode;
  seed: string;
  active: string[];
  combo: string[];
  comboMs: number;
  resetOnFail: boolean;
  areaTarget: boolean;
}
export const defaultPlayOptions: PlayOptions = {
  mode: 'target', seed: 'gesture-01', active: ['line_h', 'zigzag_z', 'circle', 'v'],
  combo: ['line_h', 'zigzag_z', 'circle'], comboMs: 1500, resetOnFail: false, areaTarget: false,
};

export function PlayPanel({ round, now, settings, onChange, onFeedback, classes, experiments, name }:
  { round?: Round; now: number; settings: PlayOptions; onChange: (options: PlayOptions) => void;
    onFeedback: (fatigue: number | null, ease: number | null) => void;
    classes: readonly GestureTemplate[]; experiments: Experiment[]; name: (id?: string) => string }) {
  const running = round && round.ended === undefined;
  const stats = round && roundStats(round, now);
  return <section className="play-panel">
    <div className="section-head"><div><h2>전투 설정</h2><p className="muted">같은 시드를 써서 라운드를 비교할 수 있습니다.</p></div></div>
    <fieldset disabled={running} className="collection-fields">
      <label>전투 모드<select value={settings.mode} onChange={e => onChange({ ...settings, mode: e.target.value as RoundMode })}>
        <option value="target">목표 전투</option><option value="free">자유 전투</option><option value="combo">연속 주문 전투</option>
      </select></label>
      <label>적 등장 시드<input value={settings.seed} maxLength={60} onChange={e => onChange({ ...settings, seed: e.target.value })} /></label>
      {settings.mode === 'combo' && <><label>최대 콤보 간격 (ms)
        <input type="number" min="100" max="10000" value={settings.comboMs} onChange={e =>
          onChange({ ...settings, comboMs: Number(e.target.value) })} /></label>
        <label className="check"><input type="checkbox" checked={settings.resetOnFail} onChange={e => onChange({ ...settings, resetOnFail: e.target.checked })} />실패하면 처음부터</label></>}
      {settings.mode === 'target' && <label className="check"><input type="checkbox" checked={settings.areaTarget}
        onChange={e => onChange({ ...settings, areaTarget: e.target.checked })} />동일 기호 적 모두 공격</label>}
      <details><summary>전투 기호 {settings.active.length}개</summary><div className="checks">
        {classes.map(t => <label key={t.classId}>
          <input type="checkbox" checked={settings.active.includes(t.classId)} onChange={e => onChange({ ...settings,
            active: e.target.checked ? [...settings.active, t.classId] : settings.active.filter(id => id !== t.classId),
          })} />{t.name}
        </label>)}</div></details>
      {settings.mode === 'combo' && settings.combo.map((current, index) => <label key={index}>순서 {index + 1}
        <select value={current} onChange={e => onChange({ ...settings, combo: settings.combo.map((id, i) => i === index ? e.target.value : id) })}>
          {classes.map(t => <option key={t.classId} value={t.classId}>{t.name}</option>)}
        </select></label>)}
    </fieldset>
    {round && stats && <div className="round-results" data-testid="round-results">
      <div className="facts">
        <span>남은 시간 {Math.ceil((60000 - stats.duration) / 1000)}초</span>
        <span>고정 설정 {round.profile.name} · 시드 {round.seed}</span>
        <span>목표 {name(expected(round))}</span>
        <span>공격 {round.damageEvents}회</span>
        <span>처치 {round.enemiesDefeated}</span>
        <span>분당 완료 {stats.ratePerMinute?.toFixed(1) ?? 'N/A'}</span>
        <span>첫 시도 {formattedRate(stats.firstTry)}</span>
        <span>실패 {stats.failures}회 · 재입력 {stats.retries}회</span>
        <span>다른 기호로 판정 {stats.wrong ?? 'N/A'}</span>
        <span>사용자가 표시한 오발동 {stats.reportedMisfires}회</span>
        <span>입력 시간 중앙값 {stats.medianInput === null ? 'N/A' : stats.medianInput.toFixed(0) + ' ms'}</span>
        <span>콤보 {formattedRate(stats.combo)}</span><span>라운드 완수 {formattedRate(stats.completion)}</span>
      </div>
      {round.mode === 'free' && <p className="muted">거부율 {formattedRate(stats.reject)} · 발동 분포 {Object.entries(stats.histogram)
        .map(([id, count]) => name(id) + ' ' + count).join(' / ')}</p>}
      {!running && <form className="row" onSubmit={e => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        const fatigue = Number(fields.get('fatigue')), ease = Number(fields.get('ease'));
        onFeedback(fatigue || null, ease || null);
      }}>
        <label>피로도 · 1 낮음 / 5 높음<input name="fatigue" type="number" min="1" max="5" /></label>
        <label>편안함 · 1 낮음 / 5 높음<input name="ease" type="number" min="1" max="5" /></label>
        <button>주관 평가 저장</button>
      </form>}
    </div>}
    {experiments.length > 0 && <details><summary>라운드 비교</summary>
      <div className="table-scroll"><table aria-label="라운드 비교"><thead><tr>
        <th>시드</th><th>설정</th><th>시도</th><th>성공</th><th>재입력</th><th>표시한 오발동</th><th>완수</th><th>피로도 / 편안함</th>
      </tr></thead><tbody>{experiments.map(entry => {
        const stats = entry.details.stats as ReturnType<typeof roundStats> | undefined;
        return <tr key={entry.id}><td>{String(entry.details.seed)}</td><td>{entry.name}</td>
          <td>{stats?.attempts ?? '—'}</td><td>{stats?.successful ?? '—'}</td><td>{stats?.retries ?? '—'}</td>
          <td>{stats?.reportedMisfires ?? '—'}</td>
          <td>{stats?.completion?.hits ? '완료' : '종료'}</td><td>{String(entry.details.fatigue ?? '—')} / {String(entry.details.ease ?? '—')}</td></tr>;
      })}</tbody></table></div>
    </details>}
  </section>;
}
