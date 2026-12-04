import type { Candidate, DecisionPolicy, RankingResult, RecognitionResult, Status } from './types.js';

export function decide(ranking: RankingResult, policy: DecisionPolicy): RecognitionResult {
  const targetId = policy.targetId;
  const [best, runner] = ranking.eligibleCandidates;
  const target = ranking.eligibleCandidates.find(c => c.classId === targetId);
  const rawTarget = ranking.rawCandidates.find(c => c.classId === targetId);
  const required = targetId ? target : best;
  const thresholdFor = (candidate?: Candidate) =>
    (policy.overrides ? candidate?.thresholdOverride : undefined) ??
    (ranking.algorithmId === 'point-cloud-p' ? policy.minScoreP : policy.minScore);
  const margin = best && runner ? best.score - runner.score : null;
  const result: RecognitionResult = {
    ...ranking, status: 'accepted', expectedId: targetId, margin,
    threshold: thresholdFor(required ?? rawTarget), targetScore: rawTarget?.score ?? null,
    ambiguityFlag: false, policy: { ...policy },
  };
  function reject(status: Status, reasons?: string[]): RecognitionResult {
    return { ...result, status, reasonCodes: reasons?.length ? reasons : [status] };
  }
  if (ranking.error) return reject(ranking.error, ranking.reasonCodes);
  if (targetId && !target) return reject(rawTarget ? 'structure_mismatch' : 'no_candidates', rawTarget?.reasons);
  if (!best || !required) return reject('structure_mismatch', ranking.rawCandidates[0]?.reasons);
  if (targetId && policy.targetPolicy !== 'strict') {
    const opponent = best.classId === targetId ? runner : best;
    if (required.score < thresholdFor(required)) {
      return reject(opponent && opponent.score >= thresholdFor(opponent) && policy.targetPolicy === 'priority'
        ? 'wrong_gesture' : 'low_score');
    }
    if (policy.targetPolicy === 'priority' && opponent) {
      const difference = opponent.score - required.score;
      if (difference > policy.targetCompetitorMargin) return reject('wrong_gesture');
      result.ambiguityFlag = difference > -policy.minMargin;
    }
    return { ...result, acceptedId: required.classId };
  }
  if (best.score < thresholdFor(best)) return reject('low_score');
  if (margin !== null && margin < policy.minMargin) return reject('ambiguous');
  if (targetId && targetId !== best.classId) return reject('wrong_gesture');
  return { ...result, acceptedId: best.classId };
}
