import { stableHash, type GestureInput, type Profile, type RecognitionResult } from '@gesture-lab/engine';
import { percentile, rate } from '../data/benchmark';

export type RoundMode = 'target' | 'free' | 'combo';
export interface RoundOptions {
  mode: RoundMode;
  seed: string;
  active: string[];
  profile: Profile;
  combo: string[];
  comboMs: number;
  resetOnFail: boolean;
  areaTarget: boolean;
}
export interface Enemy { id: number; classId: string; hp: number }
interface Attempt {
  captureId: string;
  expected?: string;
  status: RecognitionResult['status'];
  acceptedId?: string;
  duration?: number;
  cast?: boolean;
  reportedMisfire?: boolean;
}
export interface Round extends RoundOptions {
  id: string;
  started: number;
  ended?: number;
  completed: boolean;
  enemies: Enemy[];
  nextEnemy: number;
  comboStep: number;
  comboLastAt: number;
  combos: number;
  comboStarts: number;
  damageEvents: number;
  enemiesDefeated: number;
  attempts: Attempt[];
  streakAttempts: number;
  firstSuccesses: number;
  retries: number;
}

function createEnemy(seed: string, active: readonly string[], id: number): Enemy {
  const index = parseInt(stableHash([seed, id]), 16) % active.length;
  return { id, classId: active[index], hp: id % 4 === 3 ? 2 : 1 };
}
export function startRound(id: string, now: number, options: RoundOptions): Round {
  return {
    ...structuredClone(options), id, started: now, completed: false,
    enemies: Array.from({ length: 3 }, (_, i) => createEnemy(options.seed, options.active, i)),
    nextEnemy: 3, comboStep: 0, comboLastAt: 0, combos: 0, comboStarts: 0,
    damageEvents: 0, enemiesDefeated: 0, attempts: [], streakAttempts: 0, firstSuccesses: 0, retries: 0,
  };
}
export function advanceRound(round: Round, now: number, stop = false): Round {
  if (round.ended !== undefined) return round;
  if (stop || now >= round.started + 60_000) {
    return { ...round, ended: Math.min(now, round.started + 60_000), completed: now >= round.started + 60_000 };
  }
  if (round.comboStep && now - round.comboLastAt > round.comboMs) return { ...round, comboStep: 0 };
  return round;
}
export function expected(round: Round) {
  if (round.mode === 'combo') return round.combo[round.comboStep];
  if (round.mode === 'target') return round.enemies[0]?.classId;
}
export function applyAttempt(previous: Round, input: GestureInput, result: RecognitionResult, now: number): Round {
  const round = advanceRound(previous, now);
  if (round.ended !== undefined || round.attempts.some(a => a.captureId === input.captureId)) return round;
  const target = expected(round);
  const success = !!result.acceptedId && (round.mode === 'free' || result.acceptedId === target);
  const status = result.acceptedId && !success ? 'wrong_gesture' : result.status;
  const attempt: Attempt = { captureId: input.captureId, expected: target, status,
    acceptedId: success ? result.acceptedId : undefined, duration: result.features?.durationMs };
  let next = {
    ...round, attempts: [...round.attempts, attempt],
  };
  if (status === 'cancelled') return next;
  next = { ...next, streakAttempts: success ? 0 : round.streakAttempts + 1,
    retries: round.retries + (round.streakAttempts > 0 ? 1 : 0),
    firstSuccesses: round.firstSuccesses + (success && round.streakAttempts === 0 ? 1 : 0) };
  if (!success) {
    if (round.mode === 'combo' && round.resetOnFail) next.comboStep = 0;
    return next;
  }
  if (round.mode === 'combo') {
    if (!round.comboStep) next.comboStarts++;
    next.comboLastAt = now;
    next.comboStep++;
    if (next.comboStep < round.combo.length) return next;
    next.comboStep = 0;
    next.combos++;
  }
  const acceptedId = result.acceptedId;
  const area = round.mode === 'free' && acceptedId === 'circle' ? 3 : round.mode === 'free' && acceptedId === 'zigzag_z' ? 2 : 1;
  const survivors: Enemy[] = [];
  for (const [index, enemy] of round.enemies.entries()) {
    const hit = round.mode === 'target' && round.areaTarget ? enemy.classId === target : index < area;
    if (!hit || enemy.hp > 1) survivors.push({ ...enemy, hp: enemy.hp - Number(hit) });
    else next.enemiesDefeated++;
  }
  while (survivors.length < 3) survivors.push(createEnemy(next.seed, next.active, next.nextEnemy++));
  attempt.cast = true;
  return { ...next, enemies: survivors, damageEvents: next.damageEvents + 1 };
}

export function toggleLastMisfire(round: Round) {
  const index = round.attempts.findLastIndex(attempt => attempt.cast);
  if (index < 0 || round.ended !== undefined) return round;
  return { ...round, attempts: round.attempts.map((attempt, i) =>
    i === index ? { ...attempt, reportedMisfire: !attempt.reportedMisfire } : attempt) };
}

export function roundStats(round: Round, now: number) {
  const duration = Math.max(0, Math.min(60_000, (round.ended ?? now) - round.started));
  const attempts = round.attempts.filter(a => a.status !== 'cancelled');
  const successful = attempts.filter(a => a.status === 'accepted').length;
  const attemptsWithIntent = round.mode === 'free' ? 0 : successful + Number(round.streakAttempts > 0);
  const histogram = Object.fromEntries(round.active.map(id => [id, attempts.filter(a => a.acceptedId === id).length]));
  return {
    duration, attempts: attempts.length, successful, failures: attempts.length - successful, retries: round.retries,
    firstTry: rate(round.firstSuccesses, attemptsWithIntent), reject: rate(attempts.length - successful, attempts.length),
    wrong: round.mode === 'free' ? null : attempts.filter(a => a.status === 'wrong_gesture').length,
    reportedMisfires: attempts.filter(a => a.reportedMisfire).length,
    ratePerMinute: duration > 0 ? successful * 60_000 / duration : null,
    medianInput: percentile(attempts.flatMap(a => a.duration === undefined ? [] : [a.duration]), 0.5),
    combo: rate(round.combos, round.comboStarts),
    completion: rate(round.completed ? 1 : 0, 1), histogram,
  };
}
