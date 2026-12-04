import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { builtinClasses, builtins, GestureEngine, presets, stableHash,
  type GestureInput, type GestureTemplate, type Profile, type RecognitionResult } from '@gesture-lab/engine';
import { BenchmarkPanel, download } from './components/BenchmarkPanel';
import { CollectionControls, DatasetPanel, TemplateForm } from './components/DataPanel';
import { Diagnostics, ResultSummary } from './components/Diagnostics';
import { ProfileChoices, resolveProfile, Settings } from './components/Settings';
import { Trace } from './components/Trace';
import { importDataset, readDatabase, resetDatabase, saveRows } from './data/db';
import { defaultCaptureSettings, initialDatabase, parseDataset, profileBackup,
  type CaptureSettings, type Dataset, type Experiment, type Sample, type SavedEvaluation } from './data/schema';
import type { Row } from './data/benchmark';
import { EnemyField, PlayPanel, defaultPlayOptions } from './game/PlayPanel';
import { advanceRound, applyAttempt, expected, roundStats, startRound, toggleLastMisfire, type Round } from './game/round';
import { PointerCanvas, type CanvasHandle } from './input/PointerCanvas';
import './styles.css';

const modes = [
  ['target', '따라 그리기'], ['free', '자유 인식'], ['combo', '연속 주문'], ['multi', '다중 획'],
  ['collect', '데이터 수집'], ['benchmark', '평가'], ['play', '미니 전투'],
] as const;
type Mode = typeof modes[number][0];
const modeFromURL = (): Mode => modes.find(([id]) => id === new URLSearchParams(location.search).get('mode'))?.[0] ?? 'target';
type Context = {
  mode: Mode; profile: Profile; targetId?: string; metadata: CaptureSettings;
  autoSave: boolean; roundId?: string; engine: GestureEngine; manual: boolean;
};
const defaultCombo = ['line_h', 'zigzag_z', 'circle'];
const uuid = () => globalThis.crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
const nowISO = () => new Date().toISOString();
const userTemplatesKey = 'gesture-lab.user-templates';
function initialUserTemplates() {
  try { return localStorage.getItem(userTemplatesKey) !== 'off'; }
  catch { return true; }
}

declare global {
  interface Window { render_game_to_text?: () => string; advanceTime?: (ms: number) => void }
}

function MobileDisclosure({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  return <div className="mobile-disclosure">
    <button type="button" className="mobile-disclosure-toggle" aria-expanded={open} aria-controls={contentId}
      onClick={() => setOpen(!open)}>{title}</button>
    <div className="mobile-disclosure-content" id={contentId} data-open={open}>{children}</div>
  </div>;
}

export default function App() {
  const [mode, setMode] = useState(modeFromURL);
  const [profile, setProfile] = useState<Profile>({ ...presets.balanced });
  const [target, setTarget] = useState('line_h');
  const [guide, setGuide] = useState(false);
  const [manualExtra, setManualExtra] = useState(false);
  const [combo, setCombo] = useState({ ids: defaultCombo, step: 0, ms: 1500, reset: false, lastAt: 0, completed: 0 });
  const [db, setDb] = useState(initialDatabase);
  const [dbError, setDbError] = useState('');
  const [message, setMessage] = useState('');
  const [userEnabled, setUserEnabled] = useState(initialUserTemplates);
  const [collection, setCollection] = useState<CaptureSettings>(defaultCaptureSettings);
  const [autoSave, setAutoSave] = useState(false);
  const [sound, setSound] = useState(false);
  const [latest, setLatest] = useState<{ sample: Sample; context: Context; result: RecognitionResult; end?: number }>();
  const [feedbackMs, setFeedbackMs] = useState<number>();
  const [abA, setAbA] = useState('strict');
  const [abB, setAbB] = useState('lenient');
  const [ab, setAb] = useState<Parameters<typeof Diagnostics>[0]['ab']>();
  const [playOptions, setPlayOptions] = useState(defaultPlayOptions);
  const [round, setRound] = useState<Round>();
  const [now, setNow] = useState(0);
  const playRef = useRef<Round | undefined>(undefined);
  const roundEngine = useRef<GestureEngine | undefined>(undefined);
  const canvas = useRef<CanvasHandle>(null);
  const queuedReplay = useRef<Sample | undefined>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const virtualTime = useRef<number | undefined>(undefined);
  const audioRef = useRef<AudioContext | null>(null);
  const clock = () => virtualTime.current ?? performance.now();

  function persist(operation: () => Promise<unknown>, alert?: string) {
    const pending = queue.current.then(async () => {
      try {
        await operation();
        setDb(await readDatabase());
        setDbError('');
        if (alert) setMessage(alert);
        return true;
      } catch (error) {
        setDbError('저장소 작업 실패 · ' + (error instanceof Error ? error.message : String(error)));
        return false;
      }
    });
    queue.current = pending;
    return pending;
  }
  useEffect(() => {
    const initial = readDatabase();
    queue.current = initial.catch(() => undefined);
    initial.then(setDb, error => setDbError('저장소를 열 수 없습니다. 입력은 계속할 수 있습니다. ' + String(error)));
  }, []);
  useEffect(() => {
    try { localStorage.setItem(userTemplatesKey, userEnabled ? 'on' : 'off'); }
    catch { /* The in-memory preference works when storage is unavailable. */ }
  }, [userEnabled]);

  const classes = useMemo(() => {
    const list = new Map(builtinClasses.map(t => [t.classId, t]));
    for (const t of db.templates) if (!list.has(t.classId)) list.set(t.classId, t);
    return [...list.values()];
  }, [db.templates]);
  const templates = useMemo(() => userEnabled ? [...builtins, ...db.templates] : builtins, [db.templates, userEnabled]);
  const engine = useMemo(() => new GestureEngine(templates), [templates]);
  const modeLabel = modes.find(([id]) => id === mode)![1];
  const targetId = mode === 'multi' ? 'cross_x' : mode === 'combo' ? combo.ids[combo.step] : mode === 'play' ? round && expected(round)
    : mode === 'target' || mode === 'collect' ? target : undefined;
  const template = classes.find(t => t.classId === targetId);
  const activeRound = round && round.ended === undefined;
  const roundProfile = activeRound ? round.profile : profile;
  const name = (id?: string) => classes.find(t => t.classId === id)?.name ?? id ?? '—';
  const samplesFor = (p: Profile, expectedId?: string) => ({ ...p, targetId: expectedId });

  function snapshot() {
    const current = mode === 'play' ? playRef.current && advanceRound(playRef.current, clock()) : undefined;
    const fixed = current?.profile ?? profile;
    const expectedId = mode === 'play' ? current && expected(current) :
      mode === 'combo' && combo.step && clock() - combo.lastAt > combo.ms ? combo.ids[0] : targetId;
    const manual = mode === 'multi' || !!classes.find(t => t.classId === expectedId && t.strokes.length > 1) ||
      ((mode === 'free' || mode === 'collect' || mode === 'play') && manualExtra);
    return { context: { mode, profile: fixed, targetId: expectedId, metadata: { ...collection }, autoSave,
      roundId: current?.id, engine: current ? roundEngine.current ?? engine : engine, manual }, waitMs: fixed.multistrokeMs, manual };
  }

  function tick(time: number) {
    setNow(time);
    const current = playRef.current;
    if (current) {
      const next = advanceRound(current, time);
      if (next !== current) {
        changeRound(next);
        if (next.ended !== undefined) canvas.current?.cancel('round_ended');
      }
    }
    setCombo(previous => previous.step && time - previous.lastAt > previous.ms ? { ...previous, step: 0 } : previous);
  }
  const tickRef = useRef(tick);
  useLayoutEffect(() => { tickRef.current = tick; });
  const needsClock = !!activeRound || mode === 'combo';
  useEffect(() => {
    if (!needsClock) return;
    const timer = setInterval(() => {
      if (virtualTime.current === undefined) tickRef.current(performance.now());
    }, 100);
    return () => clearInterval(timer);
  }, [needsClock]);
  useEffect(() => {
    window.render_game_to_text = () => {
      const r = playRef.current;
      return JSON.stringify(r ? {
        coordinates: 'canvas CSS px, +x right, +y down', mode: r.mode, seed: r.seed,
        roundStatus: r.ended === undefined ? 'running' : 'ended', expected: expected(r),
        enemies: r.enemies, attacks: r.damageEvents, comboStep: r.comboStep,
        secondsLeft: Math.ceil((60000 - roundStats(r, clock()).duration) / 1000),
      } : { roundStatus: 'idle' });
    };
    window.advanceTime = ms => {
      if (!Number.isFinite(ms) || ms < 0) return;
      virtualTime.current = clock() + ms;
      tickRef.current(virtualTime.current);
    };
    function fullscreen(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== 'f' || event.repeat || (event.target instanceof Element &&
        event.target.closest('input, textarea, select, [contenteditable]'))) return;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      else void document.documentElement.requestFullscreen().catch(() => undefined);
    }
    window.addEventListener('keydown', fullscreen);
    return () => {
      delete window.render_game_to_text;
      delete window.advanceTime;
      window.removeEventListener('keydown', fullscreen);
    };
  }, []);

  function gameExperiment(current: Round, fatigue: number | null = null, ease: number | null = null): Experiment {
    return {
      id: current.id, kind: 'play', createdAt: nowISO(), name: current.profile.name + ' · ' + current.mode,
      details: { seed: current.seed, profile: current.profile, mode: current.mode, activeIds: current.active, stats: roundStats(current, clock()),
        fatigue, ease, attempts: current.attempts, combo: current.combo, comboMs: current.comboMs, resetOnFail: current.resetOnFail,
        areaTarget: current.areaTarget },
    };
  }
  function changeRound(next: Round) {
    const wasRunning = playRef.current?.id === next.id && playRef.current.ended === undefined;
    playRef.current = next;
    setRound(next);
    if (next.ended !== undefined && wasRunning) void persist(() => saveRows({ experiments: [gameExperiment(next)] }));
  }
  function endRound() {
    const current = playRef.current;
    if (!current || current.ended !== undefined) return;
    changeRound(advanceRound(current, clock(), true));
    canvas.current?.cancel('round_ended');
  }
  function switchMode(next: Mode) {
    if (next === mode) return;
    canvas.current?.cancel('mode_changed');
    if (mode === 'play') endRound();
    if (next === 'combo') setCombo(previous => ({ ...previous, step: 0, completed: 0 }));
    setMode(next);
  }
  function start() {
    const ids = [...new Set(playOptions.mode === 'combo' ? [...playOptions.active, ...playOptions.combo] : playOptions.active)]
      .filter(id => templates.some(t => t.classId === id && (profile.algorithm !== 'ordered-shape-v1' || t.strokes.length === 1)));
    if (!ids.length || (playOptions.mode === 'combo' && playOptions.combo.some(id => !ids.includes(id)))) {
      setMessage('현재 알고리즘으로 사용할 수 있는 전투 기호를 선택하세요.');
      return;
    }
    if (playOptions.mode === 'combo' && (playOptions.comboMs < 100 || playOptions.comboMs > 10000)) {
      setMessage('콤보 간격은 100~10000ms 사이로 지정하세요.');
      return;
    }
    canvas.current?.clear();
    setLatest(undefined);
    roundEngine.current = engine;
    setNow(clock());
    changeRound(startRound(uuid(), clock(), { ...playOptions, active: ids, profile: { ...profile, activeIds: ids } }));
  }
  function beep() {
    const audio = audioRef.current;
    if (!sound || !audio) return;
    const wave = audio.createOscillator(), volume = audio.createGain(), start = audio.currentTime;
    wave.frequency.value = 490;
    volume.gain.setValueAtTime(0.06, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
    wave.connect(volume).connect(audio.destination);
    wave.start();
    wave.stop(start + 0.17);
  }

  function assessment(sample: Sample, result: RecognitionResult, p: Profile, experimentId?: string): SavedEvaluation {
    return { id: uuid(), sampleId: sample.sampleId, experimentId, result, profile: p, createdAt: nowISO() };
  }
  function captured(input: GestureInput, context: Context, end: number) {
    const result = context.engine.recognize(input, samplesFor(context.profile, context.targetId));
    const sample: Sample = {
      ...input, ...context.metadata, sampleId: input.captureId, sourceGroupId: input.captureId, origin: 'human',
      split: context.mode === 'play' ? 'play' : context.metadata.split, targetId: context.targetId, createdAt: nowISO(),
      datasetId: 'local-captures', datasetTemplateVersion: result.templateVersion,
      truthId: context.mode === 'collect' ? context.metadata.truthId : undefined,
    };
    setAb(undefined);
    setFeedbackMs(undefined);
    setLatest({ sample, context, result, end: context.manual || input.cancellation ? undefined : end });
    if (context.autoSave && (context.mode === 'collect' || context.mode === 'play')) void persist(() => saveRows({
      captures: [sample], evaluations: [assessment(sample, result, context.profile)],
    }));
    if (result.status === 'accepted') beep();
    if (context.mode === 'combo' && !input.cancellation) {
      const time = clock();
      setCombo(previous => {
        const step = previous.step && time - previous.lastAt <= previous.ms ? previous.step : 0;
        if (result.acceptedId !== previous.ids[step]) return previous.reset || step !== previous.step ? { ...previous, step: 0 } : previous;
        const completed = step + 1 === previous.ids.length;
        return { ...previous, lastAt: time, step: completed ? 0 : step + 1, completed: previous.completed + Number(completed) };
      });
    }
    const current = playRef.current;
    if (context.mode === 'play' && current && current.id === context.roundId) changeRound(applyAttempt(current, input, result, clock()));
  }

  useLayoutEffect(() => {
    if (latest?.end === undefined) return;
    const end = latest.end;
    const raf = requestAnimationFrame(() => setFeedbackMs(performance.now() - end));
    return () => cancelAnimationFrame(raf);
  }, [latest]);

  function replay(sample: Sample) {
    const context = { ...snapshot().context, targetId: sample.targetId, engine };
    const result = engine.recognize(sample, samplesFor(profile, sample.targetId));
    const next = { sample, context, result };
    setAb(undefined);
    setFeedbackMs(undefined);
    if (mode === 'benchmark') {
      queuedReplay.current = sample;
      setMode('free');
    } else {
      canvas.current?.replay(sample.strokes);
    }
    setLatest(next);
  }
  useEffect(() => {
    if (mode !== 'benchmark' && queuedReplay.current && canvas.current) {
      canvas.current.replay(queuedReplay.current.strokes);
      queuedReplay.current = undefined;
    }
  }, [mode]);

  function reread() {
    if (!latest) return;
    const current = activeRound ? round.profile : profile;
    const matcher = activeRound ? roundEngine.current ?? engine : engine;
    const result = matcher.recognize(latest.sample, samplesFor(current, latest.context.targetId));
    setAb(undefined);
    setLatest({ ...latest, context: { ...latest.context, profile: current, engine: matcher }, result, end: undefined });
    if (db.captures.some(s => s.sampleId === latest.sample.sampleId)) void persist(() => saveRows({
      evaluations: [assessment(latest.sample, result, current)],
    }));
  }
  function runAB() {
    if (!latest) return;
    const cap = latest.sample;
    const ids = roundProfile.activeIds;
    const matcher = activeRound ? roundEngine.current ?? engine : engine;
    const first = { ...resolveProfile(abA, roundProfile, db.profiles), activeIds: ids };
    const second = { ...resolveProfile(abB, roundProfile, db.profiles), activeIds: ids };
    const a = matcher.recognize(cap, samplesFor(first, latest.context.targetId));
    const b = matcher.recognize(cap, samplesFor(second, latest.context.targetId));
    setAb([a, b, first.name, second.name]);
    if (db.captures.some(s => s.sampleId === cap.sampleId)) void persist(() => saveRows({
      evaluations: [assessment(cap, a, first), assessment(cap, b, second)],
    }));
  }
  function saveLatest() {
    if (!latest) return;
    void persist(() => saveRows({ captures: [latest.sample], evaluations: [assessment(latest.sample, latest.result, latest.context.profile)] }), '원본을 저장했습니다.');
  }
  function updateLabel(sample: Sample, truthId: string | null) {
    const updated = { ...sample, truthId, labels: [...sample.labels ?? [], { previous: sample.truthId, next: truthId, at: nowISO() }] };
    void persist(() => saveRows({ captures: [updated] }), '정답 변경 이력을 저장했습니다.').then(saved => {
      if (saved) setLatest(previous => previous?.sample.sampleId === updated.sampleId ? { ...previous, sample: updated } : previous);
    });
  }
  function addTemplate(input: GestureTemplate) {
    if (db.templates.some(t => t.id === input.id)) { setMessage('이미 이 원본으로 등록한 템플릿이 있습니다.'); return; }
    void persist(() => saveRows({ templates: [input] }), '사용자 템플릿을 저장했습니다.');
    setUserEnabled(true);
  }
  function addProfile(name: string, current = profile) {
    const changed = { ...current, name };
    void persist(() => saveRows({ profiles: [{ id: uuid(), profile: changed }] }), '프로파일을 저장했습니다.');
    setProfile(changed);
  }
  function upload(json: string) {
    try {
      const dataset = parseDataset(json);
      // Reject collisions with bundled templates before committing any imported records.
      new GestureEngine([...builtins, ...db.templates, ...dataset.templates ?? []]);
      void persist(async () => {
        await importDataset(dataset);
        if (dataset.userTemplatesEnabled !== undefined) setUserEnabled(dataset.userTemplatesEnabled);
      }, 'JSON 데이터를 가져왔습니다.');
    } catch (e) {
      setDbError((json.trim() ? '가져오기 실패 · ' : '파일을 읽을 수 없거나 20MB를 초과했습니다. ') + (e instanceof Error ? e.message : String(e)));
    }
  }
  function exportData() {
    const dataset: Dataset = {
      schemaVersion: 1, datasetId: 'gesture-lab-backup',
      templateVersion: 'templates-v1-' + stableHash(templates), samples: db.captures,
      templates: db.templates, profiles: db.profiles, evaluations: db.evaluations,
      experiments: db.experiments, userTemplatesEnabled: userEnabled,
    };
    download('gesture-lab-backup.json', 'application/json', JSON.stringify(dataset, null, 2));
  }
  function saveExperiment(a: Row[], b: Row[] | undefined, first: Profile, second: Profile | undefined, details: Record<string, unknown>) {
    const id = uuid();
    // Store compact rows in batch reports. Per-capture evaluations keep complete rendering data.
    const compact = (row: Row, profile: Profile) => assessment(row.sample, {
      ...row.result, normalized: [], resampled: [],
      rawCandidates: row.result.rawCandidates.slice(0, 5).map(candidate => ({ ...candidate, points: [] })),
      eligibleCandidates: row.result.eligibleCandidates.slice(0, 5).map(candidate => ({ ...candidate, points: [] })),
    }, profile, id);
    const evaluations = [...a.map(row => compact(row, first)),
      ...(b && second ? b.map(row => compact(row, second)) : [])];
    void persist(() => saveRows({ experiments: [{ id, kind: 'benchmark', createdAt: nowISO(),
      name: first.name + (second ? ' / ' + second.name : ''), details }], evaluations }));
  }

  const showMultiButton = mode === 'multi' || manualExtra || (template && template.strokes.length > 1);
  const selectedTarget = (id: string) => {
    if (mode === 'combo' || mode === 'play') return;
    if (mode === 'free' || mode === 'multi') switchMode('target');
    setTarget(id);
  };
  return <>
    <header className="site-header">
      <a href="#lab" className="brand" aria-label="Gesture Lab 홈" onClick={() => switchMode('target')}>
        <svg width="31" height="31" viewBox="0 0 32 32" aria-hidden="true">
          <rect x="1" y="1" width="30" height="30" rx="8" /><path d="M8 21l5-10 6 10 5-10" />
        </svg>
        <span>Gesture Lab</span>
      </a>
      <nav aria-label="실험 모드">{modes.map(([id, label]) => <button type="button" key={id}
        aria-current={id === mode ? 'page' : undefined} onClick={() => switchMode(id)}>{label}</button>)}</nav>
    </header>
    <main id="lab" data-mode={mode}>
      {(dbError || message) && <div className={'banner ' + (dbError ? 'failure' : '')} role={dbError ? 'alert' : 'status'}>
        <span>{dbError || message}</span><button aria-label="메시지 닫기" onClick={() => { setDbError(''); setMessage(''); }}>닫기</button>
      </div>}
      {mode === 'benchmark' ? <BenchmarkPanel db={db} classes={classes} profile={profile} engine={engine} onReplay={replay}
        onPersist={saveExperiment} onUseProfile={p => addProfile(p.name + ' 보정', p)} name={name} /> :
        <div className="workspace">
          <div className="center-panel">
            <section className="drawing" data-capture-id={latest?.sample.captureId}>
              <div className="drawing-head">
                <div><h1>{modeLabel}</h1><p className="muted">{mode === 'play' && !activeRound ? '라운드를 시작하면 주문을 입력할 수 있습니다.' :
                  mode === 'multi' ? '두 획을 그린 다음 판정하거나 잠시 기다리세요.' :
                  mode === 'free' ? '기호를 골라 캔버스 어디에서든 그려 보세요.' : '캔버스 어디에서든 기호를 그려 보세요.'}</p></div>
                {template && <div className="target-preview"><Trace paths={template.strokes} /><div><small>목표 기호</small><strong>{template.name}</strong></div></div>}
              </div>
              {mode === 'play' && <div className="play-hud">
                {round && activeRound ? <>
                  <span>남은 시간 <strong>{Math.ceil(Math.max(0, round.started + 60_000 - now) / 1000)}초</strong></span>
                  <span>공격 <strong data-testid="attack-count">{round.damageEvents}</strong>회</span>
                  {round.mode === 'combo' && <span>연속 주문 {round.comboStep + 1} / {round.combo.length}</span>}
                  {round.mode === 'free' && <span>활성 주문 {round.active.map(name).join(' · ')}</span>}
                  <button type="button" onClick={endRound}>라운드 종료</button>
                </> : <><span>라운드 60초</span><button type="button" id="start-btn" className="primary"
                  onClick={start} disabled={!playOptions.active.length}>라운드 시작</button></>}
              </div>}
              {mode === 'collect' && <CollectionControls settings={collection} set={setCollection} classes={classes}
                autoSave={autoSave} setAutoSave={setAutoSave} />}
              {mode === 'combo' && <div className="combo-bar">
                {combo.ids.map((id, index) => <label className={index === combo.step ? 'combo-current' : ''} key={index}>순서 {index + 1}
                  <select value={id} onChange={e => setCombo({ ...combo, step: 0, ids: combo.ids.map((value, i) => i === index ? e.target.value : value) })}>
                    {classes.map(t => <option key={t.classId} value={t.classId}>{t.name}</option>)}
                  </select></label>)}
                <label>간격 (ms)<input type="number" min="100" max="10000" value={combo.ms} onChange={e => setCombo({ ...combo, ms: +e.target.value })} /></label>
                <label className="check"><input type="checkbox" checked={combo.reset} onChange={e => setCombo({ ...combo, reset: e.target.checked })} />실패 시 초기화</label>
                <span className="muted">완료 {combo.completed}회</span>
              </div>}
              <div className={'canvas-wrap ' + (mode === 'play' ? 'arena' : '')} data-feedback={latest?.result.status}
                key={mode === 'play' ? 'arena' : 'lab'}>
                {mode === 'play' && round && <EnemyField round={round} classes={classes} />}
                <PointerCanvas ref={canvas} snapshot={snapshot} onCapture={captured}
                  enabled={mode !== 'play' || !!activeRound} guide={guide && mode !== 'play' ? template?.strokes : undefined} />
              </div>
              <div className="canvas-toolbar">
                <div className="row">
                  <button type="button" onClick={() => { canvas.current?.clear(); setLatest(undefined); setFeedbackMs(undefined); setAb(undefined); }}>지우기</button>
                  {showMultiButton && <button className="primary" type="button" onClick={() => canvas.current?.finish()}>획 판정</button>}
                  <button disabled={!latest} onClick={() => latest && canvas.current?.replay(latest.sample.strokes)}>원본 재생</button>
                  <button disabled={!latest} onClick={reread}>원본 재평가</button>
                  <button disabled={!latest} onClick={saveLatest}>원본 저장</button>
                </div>
                <div className="row">
                  {mode !== 'play' && template && <label className="check"><input type="checkbox" checked={guide} onChange={e => setGuide(e.target.checked)} />표식 표시</label>}
                  {['free', 'collect', 'play'].includes(mode) && <label className="check"><input type="checkbox" checked={manualExtra}
                    onChange={e => setManualExtra(e.target.checked)} />여러 획 입력</label>}
                  {mode === 'play' && <label className="check"><input type="checkbox" checked={autoSave}
                    onChange={e => setAutoSave(e.target.checked)} />전투 원본 자동 저장</label>}
                  <label className="check"><input type="checkbox" checked={sound} onChange={e => {
                    if (e.target.checked) { audioRef.current ??= new AudioContext(); void audioRef.current.resume().catch(() => undefined); }
                    setSound(e.target.checked);
                  }} />효과음</label>
                  {mode === 'play' && activeRound && round.damageEvents > 0 &&
                    <button aria-pressed={!!round.attempts.findLast(attempt => attempt.cast)?.reportedMisfire} onClick={() => {
                      const current = playRef.current;
                      if (current) changeRound(toggleLastMisfire(current));
                    }}>마지막 공격을 오발동으로 표시</button>}
                </div>
              </div>
            </section>
            {mode === 'play' && <PlayPanel round={round} now={now} settings={playOptions} onChange={setPlayOptions}
              onFeedback={(fatigue, ease) => { if (round) void persist(() => saveRows({ experiments: [gameExperiment(round, fatigue, ease)] }), '주관 평가를 저장했습니다.'); }}
              classes={classes} experiments={db.experiments.filter(e => e.kind === 'play')} name={name} />}
          </div>
          <aside className="inspector">
            <ResultSummary result={latest?.result} name={name} />
            <div className="settings">
              <MobileDisclosure title={'판정 설정 · ' + roundProfile.name}>
                <h2>판정 설정</h2>
                <Settings profile={roundProfile} onChange={setProfile} classes={classes} profiles={db.profiles}
                  onSave={addProfile} onExport={() => download('gesture-profile.json', 'application/json', JSON.stringify(profileBackup(profile), null, 2))}
                  readOnly={!!activeRound} />
              </MobileDisclosure>
            </div>
          </aside>
          <aside className="library">
            <MobileDisclosure title={'기호 선택 · ' + classes.length + '개'}>
              <div className="section-head"><h2>기호 라이브러리</h2><span className="muted">{classes.length}개</span></div>
              <div className="glyph-grid">
                {classes.map(item => <button type="button" key={item.classId} className="glyph"
                  aria-pressed={targetId === item.classId} disabled={mode === 'combo' || mode === 'play' || (!userEnabled && !item.builtin) ||
                    (roundProfile.algorithm === 'ordered-shape-v1' && item.strokes.length !== 1)}
                  onClick={() => selectedTarget(item.classId)} aria-label={item.name}>
                  <Trace paths={item.strokes} /><span>{item.name}</span>
                </button>)}
              </div>
              <TemplateForm sample={latest?.sample} classes={classes} onSave={addTemplate}
                userEnabled={userEnabled} toggleUser={setUserEnabled} templateCount={db.templates.length} />
            </MobileDisclosure>
          </aside>
        </div>}
      {mode !== 'benchmark' && <div className="diagnostic-controls"><MobileDisclosure title="입력 진단 · A/B 비교">
        <div className="ab-controls">
          <h2>동일 원본 비교</h2>
          {([['A', abA, setAbA], ['B', abB, setAbB]] as const).map(([label, value, setter]) =>
            <label key={label}>프로파일 {label}<select value={value} onChange={e => setter(e.target.value)}>
              <ProfileChoices saved={db.profiles} />
            </select></label>)}
          <button disabled={!latest} onClick={runAB}>A/B 고정 비교</button>
        </div>
        <Diagnostics input={latest?.sample} result={latest?.result} profile={latest?.context.profile.name} name={name} ab={ab} feedbackMs={feedbackMs} />
      </MobileDisclosure></div>}
      <div className="record-controls"><MobileDisclosure title="실험 기록 · 저장 및 백업"><DatasetPanel db={db} selected={latest?.sample} onReplay={replay} onRelabel={updateLabel} onImport={upload} onExport={exportData}
        onClear={() => void persist(resetDatabase, '저장소를 초기화했습니다.')} classes={classes} name={name} />
      </MobileDisclosure></div>
    </main>
  </>;
}
