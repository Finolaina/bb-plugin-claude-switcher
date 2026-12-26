// One calculation that picks the account of each turn (Aitor 2026-12-25: «no
// sé si en vez de poner estas reglas puedes poner como un algoritmo o algo que
// decida a qué cuenta va de una manera más óptima»), instead of the chain of
// exceptions of policy.ts. Pure: no clock, no I/O.
//
// Everything is counted in threads. For each account:
//
//   needed = points it can still give / (points a thread spends an hour × hours to its reset)
//
// is how many threads it takes, from now to its reset, to spend it whole. An
// account with fewer threads than that will lose quota: its points are free,
// and the one that resets first goes first. One with as many or more will run
// out before its reset: its points are dear, and it goes behind, the least
// short first. Threads added to an account use up its `needed`, so the turns
// spread by themselves. An account whose 5-hour session would run out before
// it resets goes last: a turn there would be cut.
//
// The hours to the reset as a price are TeamClaude's «expiry pressure»
// (github.com/KarpelesLab/teamclaude, docs/routing.md, MIT); the rest after a
// move, claude-swap's (github.com/realiti4/claude-swap, docs/auto-switch.md,
// MIT). Only the ideas are theirs.
import { canRunModel, isUsable, modelWindow, type AccountUsage } from "./policy.js";

const HOUR = 3_600_000;

/** What the accounts spend, learned from their samples (see learnRates). */
export interface Rates {
  /** Points of the general weekly one thread spends an hour on a Max or Ultra account. */
  ultra: number;
  /** The same on a Team seat. */
  team: number;
  /**
   * Points of an Ultra's weekly the reserved model spends an hour, all the
   * accounts together: what is kept for it is what it can really spend.
   */
  reserved: number;
}

/**
 * Before any sample: 15-21 December 2026, the usual weight (cuenta nuestra,
 * docs/algoritmo-2026-12-25). Learned rates replace them.
 */
export const DEFAULT_RATES: Rates = { ultra: 0.35, team: 0.76, reserved: 1.5 };

export interface Tuning {
  /** Points of the general weekly a point of the reserved model's own window spends (0.51, measured). */
  reservedShare: number;
  /** Points of a Team seat's 5-hour session per point of its weekly: 100 per 10.5 (measured on the five seats). */
  sessionPerWeekly: number;
  /** A thread at work spends more than the average one, which counts those waiting for an answer. */
  sessionHeadroom: number;
  /** No further than this is a session's end foreseen, hours. */
  sessionHorizonH: number;
  /** A thread with its cache warm leaves only when the session ends within this, hours. */
  leaveHorizonH: number;
  /** A window is taken as nearly spent at this use: the reads are whole points and lag a few minutes. */
  spentAt: number;
  /** The prompt cache of a thread lasts this long after its last turn. */
  cacheMs: number;
  /** After a move a thread rests this long, unless its account cannot take the turn. */
  restMs: number;
  /** A thread with its cache warm moves for quota about to be lost only when it resets within this. */
  soonMs: number;
  /** ... and off an account with nothing to spare, for one that has it, when that one resets within this. */
  soonerMs: number;
}

export const TUNING: Tuning = {
  reservedShare: 0.51,
  sessionPerWeekly: 9.5,
  sessionHeadroom: 1.4,
  sessionHorizonH: 2,
  leaveHorizonH: 0.5,
  spentAt: 97,
  cacheMs: HOUR,
  restMs: HOUR,
  soonMs: 6 * HOUR,
  soonerMs: 72 * HOUR,
};

export interface BalanceAccount {
  usage: AccountUsage;
  /** Threads with a turn under way or about to start there, this one not counted. */
  threads: number;
  /** Seats left for this turn. */
  free: number;
  /** Points of its 5-hour session spent an hour, as last measured; null when not known. */
  sessionPace?: number | null;
  /** Never read, or its read is not to be trusted: it goes last. */
  unknown?: boolean;
}

export interface BalanceContext {
  /** The turn's model, as the usage API names it; "" = any. */
  model: string;
  /** The model whose turns are kept room for (the preferred one); "" = none. */
  reserveModel: string;
  now: number;
  rates: Rates;
  tuning?: Partial<Tuning>;
}

/**
 * How good an account is for a turn, best first:
 *  - "spare": it will lose quota at its reset, this thread included;
 *  - "tight": it will run out before its reset;
 *  - "risky": its session, or what is left of a window, may cut the turn.
 */
export type Tier = "spare" | "tight" | "risky";

export interface Score {
  account: string;
  /** It has a 5-hour session, as every Team seat. */
  session: boolean;
  /** Not read: its tier and its hours are made up. */
  unread: boolean;
  tier: Tier;
  /** Threads it takes to spend the account whole by its reset. */
  needed: number;
  threads: number;
  /** Hours to the reset that counts. */
  hours: number;
  /** Points of its weekly kept for the reserved model. */
  kept: number;
  /** It may cut the turn at once, not only further on: a warm thread leaves it too. */
  cutting: boolean;
}

/** A weekly window with no reset known has not started: it lasts a week from its first turn. */
const WEEK_H = 168;
/** Never fewer hours than these: a reset about to happen is no infinite price. */
const LEAST_H = 0.1;

function hoursTo(reset: number | null, now: number): number {
  return reset === null ? WEEK_H : Math.max(LEAST_H, (reset - now) / HOUR);
}

/** Points of the reserved model's window left there, as points of the weekly; 0 when it cannot run it. */
function reservedLeft(a: AccountUsage, reserve: string, share: number): number {
  const own = modelWindow(a, reserve);
  if (own === undefined || !isUsable(a) || !canRunModel(a, reserve)) return 0;
  return Math.min(share * (100 - own.usedPercent), 100 - a.weekly.usedPercent);
}

/** Every account that can take the turn, best first. */
export function rankAccounts(
  accounts: readonly BalanceAccount[],
  context: BalanceContext,
): Score[] {
  const t: Tuning = { ...TUNING, ...context.tuning };
  const { model, reserveModel, now, rates } = context;
  const reserving = reserveModel !== "" && model.toLowerCase() !== reserveModel.toLowerCase();
  // How many accounts share what the reserved model spends. On a Team seat
  // nothing is kept: its weekly is what the other models run on.
  const carriers = accounts.filter(
    ({ usage }) =>
      usage.team !== true && reservedLeft(usage, reserveModel, t.reservedShare) > 1,
  ).length;
  const scores: Score[] = [];
  for (const { usage, threads, free, sessionPace, unknown } of accounts) {
    if (unknown === true && free > 0) {
      scores.push({ account: usage.name, session: true, unread: true, tier: "risky", needed: 0, threads, hours: WEEK_H, kept: 0, cutting: false });
      continue;
    }
    if (free <= 0 || !isUsable(usage) || !canRunModel(usage, model)) continue;
    const rate = Math.max(0.01, usage.team === true ? rates.team : rates.ultra);
    let hours = hoursTo(usage.weekly.resetsAt, now);
    // What the reserved model can still spend here before the reset, no more:
    // near the reset it is nearly nothing, and the account opens by itself.
    const kept =
      !reserving || usage.team === true || carriers === 0
        ? 0
        : Math.min(
            reservedLeft(usage, reserveModel, t.reservedShare),
            (rates.reserved * hours) / carriers,
          );
    let needed = (100 - usage.weekly.usedPercent - kept) / (rate * hours);
    const own = modelWindow(usage, model);
    if (own !== undefined) {
      const ownHours = hoursTo(own.resetsAt, now);
      const byOwn = ((100 - own.usedPercent) * t.reservedShare) / (rate * ownHours);
      if (byOwn < needed) {
        needed = byOwn;
        hours = ownHours;
      }
    }
    const cuts = (horizonH: number) =>
      mayCut(usage, own?.usedPercent ?? 0, threads, rate, sessionPace ?? 0, needed, now, horizonH, t);
    scores.push({
      account: usage.name,
      session: usage.team === true || usage.session.absent !== true,
      unread: false,
      tier: cuts(t.sessionHorizonH)
        ? "risky"
        : needed >= threads + 1
          ? "spare"
          : "tight",
      needed,
      threads,
      hours,
      kept,
      cutting: cuts(Math.min(t.leaveHorizonH, t.sessionHorizonH)),
    });
  }
  return scores.sort(compareScores);
}

/** Whether a turn more on the account may be cut by a limit before it ends. */
function mayCut(
  usage: AccountUsage,
  ownUsed: number,
  threads: number,
  rate: number,
  sessionPace: number,
  needed: number,
  now: number,
  horizonH: number,
  t: Tuning,
): boolean {
  // Nearly spent, it is safe only when what is left lasts till its reset.
  if (Math.max(usage.weekly.usedPercent, ownUsed) >= t.spentAt && needed < threads + 1)
    return true;
  if (usage.session.absent === true) return false;
  // Where its session will be by its reset, no further than the horizon, with
  // this thread too: the faster of what was measured and of its threads.
  const perThread = rate * t.sessionPerWeekly * t.sessionHeadroom;
  const hours = Math.min(horizonH, hoursTo(usage.session.resetsAt, now));
  const end =
    usage.session.usedPercent +
    (Math.max(sessionPace, perThread * threads) + perThread) * hours;
  return end >= 100;
}

const TIERS: Record<Tier, number> = { spare: 0, tight: 1, risky: 2 };

/** With quota to spare, the reset that comes first; else the least short of it. Then the name. */
function compareScores(a: Score, b: Score): number {
  return (
    TIERS[a.tier] - TIERS[b.tier] ||
    (a.tier === "spare" ? a.hours - b.hours : 0) ||
    b.needed / (b.threads + 1) - a.needed / (a.threads + 1) ||
    (a.account < b.account ? -1 : 1)
  );
}

/**
 * When the windows that keep the account from `model` have reset: `now` when
 * none does, null when one says no reset or the account is locked.
 */
export function availableAt(a: AccountUsage, model: string, now: number): number | null {
  if (a.blocked) return null;
  let at = now;
  for (const w of [a.session, a.weekly, modelWindow(a, model)]) {
    if (w === undefined || w.usedPercent < 100) continue;
    if (w.resetsAt === null) return null;
    at = Math.max(at, w.resetsAt);
  }
  return at;
}

export interface ThreadPlace {
  account: string;
  /** When its last turn ended; null when it never ran, or is not known. */
  lastTurnAt: number | null;
  /** When it last changed of account; null when never. */
  movedAt: number | null;
  /** Its project was put on this account by hand. */
  pinned?: boolean;
}

export type BalanceWhy =
  /** Nowhere yet, or its cache is gone: the best account. */
  | "best"
  /** Its account cannot take the turn. */
  | "out"
  /** Its account may cut the turn, and another would not. */
  | "risk"
  /** Quota about to be lost elsewhere. */
  | "expiring"
  /** Its account has nothing to spare, and another that has resets sooner. */
  | "sooner"
  | "stay";

export interface BalanceDecision {
  /** Null: no account can take the turn now. */
  account: string | null;
  why: BalanceWhy;
  /** Every account that could, best first: what a log or a preview says. */
  scores: Score[];
}

/**
 * Where a thread's turn runs. With its cache warm it stays, for moving reads
 * its whole context again, unless its account cannot take the turn or may cut
 * it, or another has quota it is about to lose: there that reading is free.
 * Nor does it stay on an account with nothing to spare while another with
 * quota to spare resets sooner. Never for one with a 5-hour session, as a Team
 * seat: with those in, the simulator cuts more turns (SIMULADOR.md, 26 December).
 */
export function placeThread(
  accounts: readonly BalanceAccount[],
  place: ThreadPlace | null,
  context: BalanceContext,
): BalanceDecision {
  const t: Tuning = { ...TUNING, ...context.tuning };
  const { now } = context;
  const scores = rankAccounts(accounts, context);
  const best = scores[0];
  if (best === undefined) return { account: null, why: "out", scores };
  if (place === null) return { account: best.account, why: "best", scores };
  const here = scores.find((s) => s.account === place.account);
  if (here === undefined) return { account: best.account, why: "out", scores };
  const stay: BalanceDecision = { account: here.account, why: "stay", scores };
  if (here === best || place.pinned === true) return stay;
  if (here.cutting && best.tier !== "risky")
    return { account: best.account, why: "risk", scores };
  if (place.movedAt !== null && now - place.movedAt < t.restMs) return stay;
  if (place.lastTurnAt === null || now - place.lastTurnAt >= t.cacheMs)
    return { account: best.account, why: "best", scores };
  if (here.tier !== "spare" && !here.unread) {
    const sooner = scores.find(
      (s) => s.tier === "spare" && !s.session && s.hours < here.hours && s.hours * HOUR < t.soonerMs,
    );
    if (sooner !== undefined) return { account: sooner.account, why: "sooner", scores };
  }
  const expiring = (s: Score) => s.tier === "spare" && s.hours * HOUR <= t.soonMs;
  return expiring(best) && !expiring(here)
    ? { account: best.account, why: "expiring", scores }
    : stay;
}

export interface RateSample {
  at: number;
  account: string;
  /** Threads on it then. */
  threads: number;
  /** Its general weekly, %. */
  weekly: number | null;
  /** The reserved model's own window, %. */
  reserved: number | null;
}

/** How far back the rates are learned from: a day, so that a change of the provider's weights (a promotion) shows in hours. */
export const RATES_FROM_MS = 24 * HOUR;
/** The default rate counts as this many thread hours measured. */
const PRIOR_THREAD_HOURS = 10;
/** ... and the reserved model's as this many hours. */
const PRIOR_HOURS = 6;
/** Samples further apart than this say nothing of what was spent between them. */
const SAMPLE_GAP_MS = HOUR / 2;

/**
 * What a thread spends an hour by plan, and the reserved model an hour in
 * all, from the last day's samples: points spent over thread hours. An
 * account at 100 % spends nothing whatever its threads: it is left out.
 */
export function learnRates(
  samples: readonly RateSample[],
  isTeam: (account: string) => boolean,
  now: number,
  reservedShare = TUNING.reservedShare,
): Rates {
  const spent = { ultra: 0, team: 0 };
  const threadHours = { ultra: 0, team: 0 };
  let reserved = 0;
  let first = now;
  const last = new Map<string, RateSample>();
  for (const s of [...samples].sort((a, b) => a.at - b.at)) {
    if (now - s.at > RATES_FROM_MS || s.at > now) continue;
    const before = last.get(s.account);
    last.set(s.account, s);
    first = Math.min(first, s.at);
    if (before === undefined || s.at - before.at > SAMPLE_GAP_MS) continue;
    const plan = isTeam(s.account) ? "team" : "ultra";
    if (plan === "ultra" && s.reserved !== null && before.reserved !== null)
      reserved += Math.max(0, s.reserved - before.reserved) * reservedShare;
    if (s.weekly === null || before.weekly === null || before.weekly >= 100) continue;
    // A drop is a reset, not spending.
    spent[plan] += Math.max(0, s.weekly - before.weekly);
    threadHours[plan] += (before.threads * (s.at - before.at)) / HOUR;
  }
  const rate = (plan: "ultra" | "team") =>
    (DEFAULT_RATES[plan] * PRIOR_THREAD_HOURS + spent[plan]) /
    (PRIOR_THREAD_HOURS + threadHours[plan]);
  return {
    ultra: rate("ultra"),
    team: rate("team"),
    reserved:
      (DEFAULT_RATES.reserved * PRIOR_HOURS + reserved) / (PRIOR_HOURS + (now - first) / HOUR),
  };
}
