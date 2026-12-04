import { stableHash } from './config.js';
import { decide } from './decision.js';
import { deduplicate, describe, normalize, periodic, sampleStrokes, validateStrokes } from './preprocessing.js';
import { orderedMatch, orderedVariants, type OrderedVariant } from './recognizers/ordered.js';
import { cloudMatch } from './recognizers/pointCloud.js';
import { builtins } from './templates.js';
import type { Candidate, DecisionPolicy, EngineConfig, GestureInput, Features, GestureTemplate,
  RankingResult, RecognizerConfig, Status, XY } from './types.js';

function gate(features: Features, template: GestureTemplate, config: RecognizerConfig) {
  const reasons: string[] = [];
  if (config.gateStrokes && template.strokeCountPolicy === 'exact' && features.strokeCount !== template.strokes.length) reasons.push('stroke_count');
  if (template.axis !== undefined) {
    const difference = Math.abs(((features.axis - template.axis + 270) % 180) - 90);
    if (config.gateAxis && difference > config.axisTolerance) reasons.push('axis');
    if (config.gateStraight && features.straightness < config.straightness) reasons.push('straightness');
  }
  if (config.gateClosure && template.closed && features.closure > config.closure) reasons.push('closure');
  if (config.gateCross && template.classId === 'cross_x' && !features.crossing) reasons.push('crossing');
  return reasons;
}

function byScore(a: Candidate, b: Candidate) {
  return b.score - a.score || (a.classId < b.classId ? -1 : a.classId > b.classId ? 1 : 0)
    || (a.templateId < b.templateId ? -1 : a.templateId > b.templateId ? 1 : 0);
}
function bestByClass(candidates: Candidate[]) {
  const seen = new Set<string>();
  return candidates.sort(byScore).filter(c => {
    if (seen.has(c.classId)) return false;
    seen.add(c.classId);
    return true;
  });
}

type Prepared = { ordered: OrderedVariant[]; cloud: XY[]; strokeSizes: number[] };

export class GestureEngine {
  private templates: readonly GestureTemplate[] = [];
  private version = '';
  private cache = new Map<string, Prepared>();

  constructor(templates: readonly GestureTemplate[] = builtins) {
    this.setTemplates(templates);
  }

  listTemplates(): readonly GestureTemplate[] { return structuredClone(this.templates); }

  setTemplates(templates: readonly GestureTemplate[]) {
    const ids = new Set<string>();
    for (const template of templates) {
      if (ids.has(template.id) || validateStrokes(template.strokes) || template.strokes.some(stroke => deduplicate(stroke).length < 2)) {
        throw new Error('Invalid or duplicate template: ' + template.id);
      }
      ids.add(template.id);
    }
    this.templates = structuredClone(templates);
    this.version = 'templates-v1-' + stableHash(this.templates);
    this.cache.clear();
  }

  private prepare(template: GestureTemplate, config: RecognizerConfig, periodicMatch: boolean, cloud: boolean) {
    const rotation = Math.min(template.orientation, config.rotation);
    const reverse = template.allowReverse && config.reverse, mirror = template.allowMirror && config.mirror;
    const key = JSON.stringify([template.id, config.samples, config.smoothing, cloud, periodicMatch, rotation, reverse, mirror]);
    const cached = this.cache.get(key);
    if (cached) return cached;
    const strokes = template.strokes.map(deduplicate);
    const paths = periodicMatch ? [periodic(strokes[0], config.samples, config.smoothing)]
      : normalize(sampleStrokes(strokes, config.samples, config.smoothing));
    const points = paths.flat();
    const prepared: Prepared = {
      ordered: cloud ? [] : orderedVariants(points, rotation, reverse, mirror, periodicMatch),
      cloud: cloud ? points : [],
      strokeSizes: paths.map(path => path.length),
    };
    if (this.cache.size >= 512) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, prepared);
    return prepared;
  }

  rank(input: GestureInput, config: RecognizerConfig): RankingResult {
    const started = performance.now();
    // Explicit properties keep decision-policy names and profile labels out of ranking hashes.
    const { algorithm, rotation, axisTolerance, straightness, closure, minLength, minDiagonal, samples, smoothing,
      reverse, cyclic, mirror, gateAxis, gateStraight, gateClosure, gateStrokes, gateCross, sigma, sigmaP, activeIds } = config;
    const algorithmId = algorithm === 'auto' ? (input.strokes.length > 1 ? 'point-cloud-p' : 'ordered-shape-v1') : algorithm;
    const result: RankingResult = {
      captureId: input.captureId, templateVersion: this.version, algorithmId,
      configHash: stableHash({ algorithm, rotation, axisTolerance, straightness, closure, minLength, minDiagonal,
        samples, smoothing, reverse, cyclic, mirror, gateAxis, gateStraight, gateClosure, gateStrokes,
        gateCross, sigma, sigmaP, activeIds: activeIds && [...activeIds].sort() }),
      rawCandidates: [], eligibleCandidates: [], resampled: [], normalized: [], computeMs: 0, reasonCodes: [],
      activeIds: activeIds && [...activeIds],
    };
    function finish(error?: Status, reason?: string) {
      return { ...result, error, reasonCodes: reason ? [reason] : [], computeMs: performance.now() - started };
    }
    if (input.cancellation) return finish('cancelled', input.cancellation);
    const invalid = validateStrokes(input.strokes);
    if (invalid) return finish('invalid', invalid);
    const strokes = input.strokes.map(deduplicate);
    const features = describe(strokes, input.strokes);
    result.features = features;
    if (features.length < minLength || features.diagonal < minDiagonal || features.strokeCount !== strokes.length) {
      return finish('invalid', features.strokeCount !== strokes.length ? 'degenerate_stroke' : 'minimum_size');
    }
    result.resampled = sampleStrokes(strokes, samples, smoothing);
    result.normalized = normalize(result.resampled);

    const cloud = algorithmId === 'point-cloud-p';
    if (!cloud && input.strokes.length !== 1) return finish('unsupported', 'ordered_single_stroke');
    const active = this.templates.filter(t => !activeIds || activeIds.includes(t.classId));
    const compatible = cloud ? active : active.filter(t => t.strokes.length === 1);
    if (!compatible.length) return finish(active.length ? 'unsupported' : 'no_candidates');

    const normalized = result.normalized.flat();
    let cyclicPoints: XY[] | undefined;
    const candidates = compatible.map(template => {
      const circular = !cloud && template.closed && cyclic && template.allowCyclicShift && features.closure <= closure;
      if (circular && !cyclicPoints) cyclicPoints = periodic(strokes[0], samples, smoothing);
      const prepared = this.prepare(template, config, circular, cloud);
      const match = cloud ? cloudMatch(normalized, prepared.cloud)
        : orderedMatch(circular ? cyclicPoints! : normalized, prepared.ordered);
      return {
        classId: template.classId, templateId: template.id, distance: match.distance, points: match.points,
        strokeSizes: prepared.strokeSizes,
        score: 100 * Math.exp(-match.distance / (cloud ? sigmaP : sigma)),
        reasons: gate(features, template, config), thresholdOverride: template.thresholdOverride,
      };
    });
    result.rawCandidates = bestByClass(candidates);
    result.eligibleCandidates = bestByClass(candidates.filter(c => !c.reasons.length));
    return finish();
  }

  decide(ranking: RankingResult, policy: DecisionPolicy) {
    const { targetId, targetPolicy, minScore, minScoreP, minMargin, targetCompetitorMargin, overrides } = policy;
    const snapshot = { targetId, targetPolicy, minScore, minScoreP, minMargin, targetCompetitorMargin, overrides };
    const start = performance.now();
    const result = decide(ranking, snapshot);
    return { ...result, configHash: stableHash([ranking.configHash, snapshot]), computeMs: result.computeMs + performance.now() - start };
  }

  recognize(input: GestureInput, config: EngineConfig) {
    return this.decide(this.rank(input, config), config);
  }
}
