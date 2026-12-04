export type XY = Readonly<{ x: number; y: number }>;
export type Point = XY & Readonly<{ t: number; pressure?: number }>;
export type Stroke = readonly Point[];
export type PointerKind = 'mouse' | 'touch' | 'pen' | 'unknown';
export type GestureInput = Readonly<{
  strokes: readonly Stroke[];
  pointerType: PointerKind;
  viewport?: { width: number; height: number; dpr: number };
  captureId: string;
  cancellation?: string;
}>;

export interface GestureTemplate {
  id: string;
  classId: string;
  name: string;
  strokes: readonly Stroke[];
  closed: boolean;
  orientation: number;
  axis?: number;
  allowReverse: boolean;
  allowCyclicShift: boolean;
  allowMirror: boolean;
  strokeCountPolicy: 'exact' | 'any';
  thresholdOverride?: number;
  builtin?: boolean;
}

export type Matcher = 'ordered-shape-v1' | 'point-cloud-p';
export type Algorithm = 'auto' | Matcher;
export type TargetPolicy = 'priority' | 'strict' | 'only';
export interface RecognizerConfig {
  algorithm: Algorithm;
  rotation: number;
  axisTolerance: number;
  straightness: number;
  closure: number;
  minLength: number;
  minDiagonal: number;
  samples: number;
  smoothing: number;
  reverse: boolean;
  cyclic: boolean;
  mirror: boolean;
  gateAxis: boolean;
  gateStraight: boolean;
  gateClosure: boolean;
  gateStrokes: boolean;
  gateCross: boolean;
  sigma: number;
  sigmaP: number;
  activeIds?: readonly string[];
}
export interface DecisionPolicy {
  targetId?: string;
  targetPolicy: TargetPolicy;
  minScore: number;
  minScoreP: number;
  minMargin: number;
  targetCompetitorMargin: number;
  overrides: boolean;
}
export type EngineConfig = RecognizerConfig & DecisionPolicy;
export type Profile = EngineConfig & { name: string; multistrokeMs: number };

export interface Features {
  length: number;
  diagonal: number;
  width: number;
  height: number;
  straightness: number;
  axis: number;
  closure: number;
  crossing: boolean;
  strokeCount: number;
  corners: number;
  durationMs: number;
  rawPoints: number;
  start: XY;
  end: XY;
}
export interface Candidate {
  classId: string;
  templateId: string;
  score: number;
  distance: number;
  reasons: string[];
  thresholdOverride?: number;
  points: readonly XY[];
  strokeSizes?: readonly number[];
}
export type Status = 'accepted' | 'wrong_gesture' | 'ambiguous' | 'low_score' |
  'structure_mismatch' | 'invalid' | 'cancelled' | 'unsupported' | 'no_candidates';
export interface RankingResult {
  captureId: string;
  algorithmId: Matcher;
  rawCandidates: Candidate[];
  eligibleCandidates: Candidate[];
  features?: Features;
  resampled: XY[][];
  normalized: XY[][];
  error?: Status;
  reasonCodes: string[];
  templateVersion: string;
  configHash: string;
  activeIds?: readonly string[];
  computeMs: number;
}
export interface RecognitionResult extends RankingResult {
  status: Status;
  acceptedId?: string;
  expectedId?: string;
  margin: number | null;
  threshold: number | null;
  targetScore: number | null;
  ambiguityFlag: boolean;
  policy: DecisionPolicy;
}
