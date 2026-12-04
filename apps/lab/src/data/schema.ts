import { presets, stableHash, validateStrokes, type GestureInput, type GestureTemplate, type Profile, type RecognitionResult } from '@gesture-lab/engine';

export const splits = ['train', 'calibration', 'held-out', 'regression', 'play'] as const;
export const pointers = ['mouse', 'touch', 'pen', 'unknown'] as const;
export type Split = typeof splits[number];
export interface Sample extends GestureInput {
  sampleId: string;
  sourceGroupId: string;
  origin: 'human' | 'synthetic';
  split: Split;
  participantId: string;
  sessionId: string;
  datasetId?: string;
  datasetTemplateVersion?: string;
  truthId?: string | null;
  targetId?: string;
  deviceLabel: string;
  createdAt?: string;
  labels?: { previous?: string | null; next: string | null; at: string }[];
  transform?: { source: string; seed: number; description: string };
}
export interface SavedEvaluation {
  id: string;
  sampleId: string;
  experimentId?: string;
  result: RecognitionResult;
  profile: Profile;
  createdAt: string;
  feedbackMs?: number;
}
export interface Experiment {
  id: string;
  kind: 'benchmark' | 'play';
  createdAt: string;
  name: string;
  details: Record<string, unknown>;
}
export type SavedProfile = { id: string; profile: Profile };
export interface Database {
  templates: GestureTemplate[];
  profiles: SavedProfile[];
  captures: Sample[];
  evaluations: SavedEvaluation[];
  experiments: Experiment[];
}
export interface Dataset {
  schemaVersion: 1;
  datasetId: string;
  templateVersion: string;
  samples: Sample[];
  templates?: GestureTemplate[];
  profiles?: SavedProfile[];
  evaluations?: SavedEvaluation[];
  experiments?: Experiment[];
  userTemplatesEnabled?: boolean;
}
export const initialDatabase = (): Database => ({ templates: [], profiles: [], captures: [], evaluations: [], experiments: [] });
export const stores = Object.keys(initialDatabase()) as (keyof Database)[];
export const keyFor = (store: keyof Database) => store === 'captures' ? 'sampleId' : 'id';
export const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
export const maxImportBytes = 20 * 1024 * 1024;

type RecordValue = Record<string, unknown>;
const record = (o: unknown): o is RecordValue => !!o && typeof o === 'object' && !Array.isArray(o);
const id = (v: unknown): v is string => typeof v === 'string' && idPattern.test(v);
const optionalId = (v: unknown): boolean => v === undefined || id(v);
const label = (v: unknown): boolean => v === undefined || v === null || id(v);
const string = (v: unknown, maximum = 160): v is string => typeof v === 'string' && v.length <= maximum;
const number = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const boolean = (v: unknown): v is boolean => typeof v === 'boolean';
const oneOf = <T>(items: readonly T[], v: unknown) => items.includes(v as T);
const arrayOf = (v: unknown, check: (item: unknown) => boolean, max = 40000) =>
  Array.isArray(v) && v.length <= max && v.every(check);

export const numericSettings = [
  ['minScore', '순서 기반 최소 유사도', 0, 100, 1],
  ['minScoreP', '$P 최소 유사도', 0, 100, 1],
  ['minMargin', '자유 인식 최소 점수 차이', 0, 30, 1],
  ['targetCompetitorMargin', '목표 경쟁 허용 차이', 0, 30, 1],
  ['rotation', '회전 허용 (±°)', 0, 45, 1],
  ['axisTolerance', '직선 축 허용 (±°)', 0, 45, 0.5],
  ['straightness', '최소 직선성', 0, 1, 0.01],
  ['closure', '최대 폐합 간격', 0, 0.7, 0.01],
  ['minLength', '최소 경로 길이 (px)', 4, 150, 1],
  ['minDiagonal', '최소 대각선 (px)', 2, 100, 1],
  ['multistrokeMs', '다중 획 대기 (ms)', 100, 1500, 10],
  ['sigma', '순서 기반 σ', 0.02, 1.5, 0.01],
  ['sigmaP', '$P σ', 0.02, 1.5, 0.01],
] as const;
export const switches = [
  ['reverse', '역방향 허용'], ['cyclic', '폐곡선 시작점 이동'], ['mirror', '반사 허용 (기호 정책 적용)'],
  ['gateAxis', '직선 축 검사'], ['gateStraight', '직선성 검사'], ['gateClosure', '폐합 검사'],
  ['gateStrokes', '획 수 검사'], ['gateCross', 'X 교차 검사'], ['overrides', '기호별 임계값 적용'],
] as const;

export function isProfile(v: unknown): v is Profile {
  return record(v) && string(v.name, 60) && v.name.trim().length > 0 &&
    oneOf(['auto', 'ordered-shape-v1', 'point-cloud-p'], v.algorithm) &&
    oneOf(['priority', 'strict', 'only'], v.targetPolicy) && v.targetId === undefined &&
    oneOf([16, 32, 48, 64, 96], v.samples) && oneOf([0, 3, 5, 7], v.smoothing) &&
    numericSettings.every(([key, , min, max]) => number(v[key], min, max)) &&
    switches.every(([key]) => boolean(v[key])) &&
    (v.activeIds === undefined || arrayOf(v.activeIds, id, 256));
}

function strokes(v: unknown): v is GestureInput['strokes'] {
  return Array.isArray(v) && v.length <= 8 && v.every(path => Array.isArray(path) && path.length > 0 &&
    path.length <= 4096 && path.every(record));
}
function isCapture(v: unknown): v is Sample {
  if (!record(v) || !id(v.sampleId) || !optionalId(v.captureId) || !id(v.sourceGroupId) ||
    !oneOf(splits, v.split) || !oneOf(pointers, v.pointerType) || !label(v.truthId) || !optionalId(v.targetId) ||
    !optionalId(v.datasetId) || !optionalId(v.datasetTemplateVersion) ||
    !string(v.participantId) || !string(v.sessionId) || !string(v.deviceLabel) ||
    (v.createdAt !== undefined && !string(v.createdAt, 40)) ||
    (v.cancellation !== undefined && !string(v.cancellation, 80)) ||
    !strokes(v.strokes) || (v.viewport !== undefined && (!record(v.viewport) ||
    !number(v.viewport.width, 1, 20000) || !number(v.viewport.height, 1, 20000) || !number(v.viewport.dpr, 0.1, 20)))) return false;
  if (!oneOf(['synthetic', 'human'], v.origin) || (v.origin === 'human' && v.split === 'regression') ||
      (v.origin === 'synthetic' && v.split !== 'regression')) return false;
  if (v.labels !== undefined && !arrayOf(v.labels, entry => record(entry) && label(entry.previous) &&
    entry.next !== undefined && label(entry.next) && string(entry.at, 40), 1000)) return false;
  if (v.transform !== undefined && (!record(v.transform) || !id(v.transform.source) ||
    !number(v.transform.seed, 0, 4294967295) || !string(v.transform.description))) return false;
  return v.strokes.length ? !validateStrokes(v.strokes) : !!v.cancellation;
}

function isTemplate(v: unknown): v is GestureTemplate {
  if (!record(v) || !id(v.id) || !id(v.classId) || !string(v.name, 60) || !v.name.trim() ||
    !(v.builtin === undefined || v.builtin === false) || !strokes(v.strokes) || validateStrokes(v.strokes)) return false;
  return v.strokes.every(stroke => stroke.some(p => p.x !== stroke[0].x || p.y !== stroke[0].y)) &&
    boolean(v.closed) && number(v.orientation, 0, 45) && (v.axis === undefined || number(v.axis, -90, 90)) &&
    boolean(v.allowReverse) && boolean(v.allowCyclicShift) && boolean(v.allowMirror) &&
    oneOf(['exact', 'any'], v.strokeCountPolicy) && (v.thresholdOverride === undefined || number(v.thresholdOverride, 0, 100));
}
const isSavedProfile = (v: unknown): v is SavedProfile => record(v) && id(v.id) && isProfile(v.profile);
const isExperiment = (v: unknown): v is Experiment => record(v) && id(v.id) &&
  oneOf(['benchmark', 'play'], v.kind) && string(v.createdAt, 40) && string(v.name) && record(v.details);
const statuses = ['accepted', 'wrong_gesture', 'ambiguous', 'low_score', 'structure_mismatch', 'invalid', 'cancelled', 'unsupported', 'no_candidates'];
const isCoordinate = (v: unknown) => record(v) && number(v.x, -1e6, 1e6) && number(v.y, -1e6, 1e6);
const isCandidate = (v: unknown) => record(v) && id(v.classId) && id(v.templateId) && number(v.score, 0, 100) &&
  number(v.distance, 0, 1e6) && arrayOf(v.reasons, v => string(v, 100), 16) && arrayOf(v.points, isCoordinate, 96) &&
  (v.strokeSizes === undefined || arrayOf(v.strokeSizes, size => Number.isInteger(size) && number(size, 2, 96), 8)) &&
  (v.thresholdOverride === undefined || number(v.thresholdOverride, 0, 100));
function isSavedEvaluation(v: unknown): v is SavedEvaluation {
  if (!record(v) || !id(v.id) || !id(v.sampleId) || !optionalId(v.experimentId) || !isProfile(v.profile) ||
    !string(v.createdAt, 40) || !record(v.result) || (v.feedbackMs !== undefined && !number(v.feedbackMs, 0, 1e9))) return false;
  const r = v.result;
  return id(r.captureId) && optionalId(r.acceptedId) && optionalId(r.expectedId) && oneOf(statuses, r.status) &&
    string(r.templateVersion, 80) && string(r.configHash, 80) && number(r.computeMs, 0, 1e9) &&
    oneOf(['ordered-shape-v1', 'point-cloud-p'], r.algorithmId) && (r.error === undefined || oneOf(statuses, r.error)) &&
    (r.margin === null || number(r.margin, 0, 100)) && (r.threshold === null || number(r.threshold, 0, 100)) &&
    (r.targetScore === null || number(r.targetScore, 0, 100)) && boolean(r.ambiguityFlag) && record(r.policy) &&
    arrayOf(r.rawCandidates, isCandidate, 256) && arrayOf(r.eligibleCandidates, isCandidate, 256) &&
    arrayOf(r.reasonCodes, v => string(v, 100), 16) &&
    arrayOf(r.resampled, v => arrayOf(v, isCoordinate, 96), 8) && arrayOf(r.normalized, v => arrayOf(v, isCoordinate, 96), 8) &&
    (r.features === undefined || (record(r.features) && isCoordinate(r.features.start) && isCoordinate(r.features.end) &&
     ['length', 'diagonal', 'width', 'height', 'straightness', 'closure', 'strokeCount', 'corners', 'durationMs', 'rawPoints']
       .every(key => number((r.features as RecordValue)[key], 0, 1e12)) &&
      number(r.features.axis, -180, 180) && boolean(r.features.crossing)));
}

export function checkSplits(samples: readonly Sample[]) {
  const ids = new Set<string>();
  const groups = new Map<string, Split>();
  const sessions = new Map<string, Split>();
  for (const sample of samples) {
    if (ids.has(sample.sampleId)) throw new Error('중복 표본 ID ' + sample.sampleId);
    ids.add(sample.sampleId);
    const known = groups.get(sample.sourceGroupId);
    if (known && known !== sample.split) throw new Error('원본 그룹의 분할 중복 ' + sample.sourceGroupId);
    groups.set(sample.sourceGroupId, sample.split);
    if (sample.origin !== 'human' || sample.split === 'play' || !sample.sessionId) continue;
    const key = JSON.stringify([sample.participantId, sample.sessionId]);
    const previous = sessions.get(key);
    if (previous && previous !== sample.split) throw new Error('같은 참가자의 같은 세션이 여러 분할에 있습니다. 분할마다 다른 세션 ID를 쓰세요.');
    sessions.set(key, sample.split);
  }
}

function distinct<Row>(rows: readonly Row[], getId: (row: Row) => string) {
  const ids = new Set<string>();
  for (const row of rows) {
    const key = getId(row);
    if (ids.has(key)) throw new Error('중복 ID ' + key);
    ids.add(key);
  }
}

export function parseDataset(json: string): Dataset {
  if (new TextEncoder().encode(json).length > maxImportBytes) throw new Error('JSON 파일은 20MB까지 가져올 수 있습니다.');
  const raw: unknown = JSON.parse(json);
  if (!record(raw) || raw.schemaVersion !== 1) throw new Error('지원하는 데이터 스키마 버전은 1입니다.');
  if (!id(raw.datasetId) || !id(raw.templateVersion) || !Array.isArray(raw.samples) || raw.samples.length > 40000 ||
    !raw.samples.every(isCapture) || (raw.templates !== undefined &&
    (!Array.isArray(raw.templates) || raw.templates.length > 512 || !raw.templates.every(isTemplate))) ||
    (raw.profiles !== undefined && (!Array.isArray(raw.profiles) || raw.profiles.length > 256 || !raw.profiles.every(isSavedProfile))) ||
    (raw.evaluations !== undefined && (!Array.isArray(raw.evaluations) || raw.evaluations.length > 40000 || !raw.evaluations.every(isSavedEvaluation))) ||
    (raw.experiments !== undefined && (!Array.isArray(raw.experiments) || raw.experiments.length > 4000 || !raw.experiments.every(isExperiment))) ||
    (raw.userTemplatesEnabled !== undefined && typeof raw.userTemplatesEnabled !== 'boolean')) {
    throw new Error('표본, 좌표 또는 저장 데이터의 형식을 확인하세요.');
  }
  distinct(raw.templates ?? [], row => row.id);
  distinct(raw.profiles ?? [], row => row.id);
  distinct(raw.evaluations ?? [], row => row.id);
  distinct(raw.experiments ?? [], row => row.id);
  checkSplits(raw.samples);
  return { ...raw, schemaVersion: 1, datasetId: raw.datasetId, templateVersion: raw.templateVersion,
    samples: raw.samples.map(s => ({ ...s, captureId: s.captureId ?? s.sampleId,
      datasetId: s.datasetId ?? raw.datasetId as string, datasetTemplateVersion: s.datasetTemplateVersion ?? raw.templateVersion as string })) };
}

export const defaultCaptureSettings = {
  truthId: undefined as Sample['truthId'],
  split: 'calibration' as Split, participantId: '익명-01', sessionId: 'session-01', deviceLabel: '',
};
export type CaptureSettings = typeof defaultCaptureSettings;
export const profileBackup = (profile = presets.balanced) => ({
  schemaVersion: 1, datasetId: 'profile', templateVersion: 'builtin-v1', samples: [],
  profiles: [{ id: 'profile-' + stableHash(profile), profile }],
} satisfies Dataset);
