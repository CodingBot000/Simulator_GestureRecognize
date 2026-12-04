import { presets, type GestureTemplate, type Profile } from '@gesture-lab/engine';
import { numericSettings, switches, type SavedProfile } from '../data/schema';

export type PresetId = keyof typeof presets;
export const algorithmLabels = { auto: '자동 · 획 수에 따라', 'ordered-shape-v1': '순서 기반', 'point-cloud-p': '$P 점군' };
export const profileOptions = Object.entries(presets) as [PresetId, Profile][];
export function resolveProfile(choice: string, current: Profile, saved: readonly SavedProfile[]): Profile {
  if (Object.hasOwn(presets, choice)) return presets[choice as PresetId];
  return saved.find(profile => 'saved:' + profile.id === choice)?.profile ?? current;
}
export function ProfileChoices({ saved, current = true }: { saved: readonly SavedProfile[]; current?: boolean }) {
  return <>
    {current && <option value="current">현재 설정</option>}
    {profileOptions.map(([id, profile]) => <option key={id} value={id}>{profile.name}</option>)}
    {saved.map(({ id, profile }) => <option key={id} value={'saved:' + id}>{profile.name} · 저장</option>)}
  </>;
}

export function Settings({ profile, onChange, classes, profiles, onSave, onExport, readOnly }:
  { profile: Profile; onChange: (profile: Profile) => void; classes: readonly GestureTemplate[];
    profiles: readonly SavedProfile[]; onSave: (name: string) => void; onExport: () => void; readOnly: boolean }) {
  function update<Key extends keyof Profile>(key: Key, value: Profile[Key]) {
    onChange({ ...profile, [key]: value });
  }
  function slider([key, label, min, max, step]: typeof numericSettings[number]) {
    return <label className="range-field" key={key}>
      <span>{label}<output>{profile[key]}</output></span>
      <input type="range" min={min} max={max} step={step} value={profile[key]} onChange={e => update(key, +e.target.value)} />
    </label>;
  }
  return <fieldset className="settings-fieldset" disabled={readOnly}>
    <div className="segmented" aria-label="허용 오차 프리셋">
      {profileOptions.map(([key, option]) => <button type="button" key={key}
        aria-pressed={profile.name === option.name} onClick={() => onChange({ ...option })}>{option.name}</button>)}
    </div>
    <label>알고리즘
      <select value={profile.algorithm} onChange={e => update('algorithm', e.target.value as Profile['algorithm'])}>
        {Object.entries(algorithmLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    {numericSettings.slice(0, 3).map(slider)}
    <details>
      <summary>고급 설정</summary>
      <label>목표 판정 정책
        <select value={profile.targetPolicy} onChange={e => update('targetPolicy', e.target.value as Profile['targetPolicy'])}>
          <option value="priority">목표 우선</option><option value="strict">자유 인식과 일치</option><option value="only">목표만 비교</option>
        </select>
      </label>
      {profile.targetPolicy === 'only' && <p className="notice">다른 기호의 점수를 판정에 반영하지 않아 오발동 위험이 커집니다.</p>}
      {numericSettings.slice(3, 11).map(slider)}
      {profile.axisTolerance > 22.5 && <p className="notice">직선 축 허용 범위가 22.5°를 넘어 이웃 축과 겹칩니다.</p>}
      <label>리샘플 점 수
        <select value={profile.samples} onChange={e => update('samples', +e.target.value)}>
          {[16, 32, 48, 64, 96].map(n => <option key={n}>{n}</option>)}
        </select>
      </label>
      <label>인식 스무딩
        <select value={profile.smoothing} onChange={e => update('smoothing', +e.target.value)}>
          {[0, 3, 5, 7].map(n => <option key={n} value={n}>{n || '끄기'}</option>)}
        </select>
      </label>
      {numericSettings.slice(11).map(slider)}
      <div className="checks">
        {switches.map(([key, label]) => <label key={key}>
          <input type="checkbox" checked={profile[key]} onChange={e => update(key, e.target.checked)} />{label}
        </label>)}
      </div>
      <details>
        <summary>활성 기호 {profile.activeIds?.length ?? classes.length}개</summary>
        <button type="button" onClick={() => update('activeIds', undefined)}>전체 선택</button>
        <div className="checks">{classes.map(template => <label key={template.classId}>
          <input type="checkbox" checked={!profile.activeIds || profile.activeIds.includes(template.classId)} disabled={
            profile.algorithm === 'ordered-shape-v1' && template.strokes.length !== 1
          } onChange={e => {
            const selected = new Set(profile.activeIds ?? classes.map(t => t.classId));
            if (e.target.checked) selected.add(template.classId); else selected.delete(template.classId);
            update('activeIds', [...selected]);
          }} />{template.name}
        </label>)}</div>
      </details>
      <label>저장한 프로파일
        <select value="" onChange={e => {
          const match = profiles.find(p => p.id === e.target.value);
          if (match) onChange(match.profile);
        }}>
          <option value="">불러오기</option>
          {profiles.map(p => <option key={p.id} value={p.id}>{p.profile.name}</option>)}
        </select>
      </label>
      <form className="inline-form" onSubmit={e => {
        e.preventDefault();
        const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
        if (name) onSave(name);
      }}>
        <input name="name" aria-label="프로파일 이름" maxLength={60} placeholder="프로파일 이름" required />
        <button>저장</button>
      </form>
      <div className="row">
        <button type="button" onClick={() => onChange({ ...presets.balanced })}>초기값 복원</button>
        <button type="button" onClick={onExport}>프로파일 JSON</button>
      </div>
    </details>
  </fieldset>;
}
