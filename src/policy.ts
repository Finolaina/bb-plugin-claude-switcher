// Account choice policy. A pure port of the rules the author's shell account
// switcher applies, so both tools pick the same account.
//
// The three Claude Code limits are NOT interchangeable: the 5-hour session,
// the 7-day weekly and the 7-day per-model windows reset on their own clocks.
// An account is usable only while session and weekly are both under 100 %;
// with a preferred model, only accounts that can still run it are chosen.

export interface UsageWindow {
  usedPercent: number;
  /** Epoch milliseconds, or null when the provider gave no reset. */
  resetsAt: number | null;
  /**
   * The provider reported no such window at all: a Team seat's general
   * weekly (measured 2026-10-11: session and per-model windows only), or
   * the session of an Ultra account without the 5-hour window (measured
   * 2026-10-30: five_hour null, weekly_all only). Set
   * only by the usage parser; a window whose reset merely passed is not
   * absent, it is empty until the next measurement.
   */
  absent?: true;
  /** The answer left this window out: its 100 % is what is not known, not a measure. */
  missing?: true;
}

export interface AccountUsage {
  name: string;
  /** The provider reported a lock (locked_reason) or the data is unusable. */
  blocked: boolean;
  /** Set when a session or weekly window was missing from the answer: `blocked` then means "unknown", not "out". */
  unknown?: true;
  session: UsageWindow;
  weekly: UsageWindow;
  /** Per-model weekly windows keyed by display name ("Fable", "Opus"...). */
  models: Record<string, UsageWindow>;
  /**
   * The login is a Team seat, whatever windows it reports: since November
   * 2026 a Team seat reports a general weekly too (`list --json`, 2026-11-03),
   * so `weekly.absent` no longer tells one. Set where the login is known
   * (measuredAccounts).
   */
  team?: true;
  /**
   * The account's read is older than two refreshes (its queries have been
   * failing since): its numbers still let it run as before, but give no
   * room (opusRoom), for its quota may have moved elsewhere since (Codex r1
   * medium 4). Set where the reads are known (measuredAccounts).
   */
  stale?: true;
}

export interface ChoiceOptions {
  /** Model display name as the usage API reports it; "" = any model. Case-insensitive. */
  preferredModel: string;
  /**
   * The model kept for its own threads (the configured preferred model).
   * When choosing for another named model, accounts that can no longer run
   * it come first, so a turn sent with Opus does not spend the Fable of an
   * account that still has it. "", unset, or the same model = no effect.
   */
  reserveModel?: string;
  /**
   * Seats free on an account (see src/seats.ts); set, an account with none
   * is left out, and the rest keep their order. Unset = seats do not count.
   */
  freeSeats?: (account: string) => number;
  /**
   * Set for background work only (a thread another thread, an automation or
   * a plugin opened): the accounts saved for the user, their day's pace at
   * 90 % (see src/pace.ts), go behind every other usable one. Never left
   * out: with no other account, background work still runs there. Unset =
   * the pace does not count (the user's own threads).
   */
  savedForUser?: (account: string) => boolean;
  /**
   * An account that keeps the reserved model still takes a turn in another
   * model while its general weekly and the reserved model's window are both
   * at or under this share (Aitor 2026-11-05, «hay cuota de claude … Tenemos
   * opus!»): it then ranks after every Team seat, so it is used only when
   * none has a free seat. Unset or 0 = never (Aitor 2026-11-03, «Esperar
   * siempre»).
   */
  reserveSpareUpTo?: number;
  /**
   * The general weekly the reserved model spends per point of its own window
   * (see opusRoom). Set, the reserved model ranks by opusRoom in tiers of 10
   * points, a Team seat last, and a model held off the reserve ranks the
   * accounts it may use behind the Team seats by it too (Aitor 2026-11-07,
   * «fable se queda sin gastar»). Unset = the order before 0.2.48.
   */
  reserveShare?: number;
  /**
   * A model held off the reserve (Opus, Sonnet) with no Team seat able to
   * take it (`noTeamTakes`) may run on a Max or Ultra account whose opusRoom
   * is at least this, after every Team seat (reparto-fable PLAN §B5,
   * [SUPUESTO]: Aitor 2026-11-07, «tampoco quiero que hilos se queden parados
   * … el trabajo prima», with «sí o sí» of 2026-11-06 as the order). Unset,
   * 100 or more = never (the rule of 0.2.44), and so without a share.
   */
  opusOverflowRoom?: number;
  /**
   * No Team seat, measured or known by its login, can take a turn in
   * `model` now: its quota and a free seat (set by the server). Unset = a
   * Team seat may: no Max or Ultra takes the turn for its room.
   */
  noTeamTakes?: (model: string) => boolean;
  /**
   * The clock, epoch milliseconds: with it, a Team seat that would lose
   * weekly at its reset ranks first among the Team seats (see
   * teamLosesWeekly). Unset = the order before 0.2.55.
   */
  now?: number;
  /** Opus and Sonnet spend the Max and Ultra accounts too until a date (see opensToSpend). Unset = off. */
  spend?: SpendWindow;
}

/** The setting `spendUntil`, as a choice reads it (0.2.57). */
export interface SpendWindow {
  /** The date it ends, epoch milliseconds: at that instant it is off. */
  until: number;
  /**
   * The opusRoom an account needs: `opusOverflowRoom` as SET, never the −∞
   * of a turn held too long (that way out keeps asking for noTeamTakes;
   * Astra GASTO-001).
   */
  room: number;
  /**
   * The moment judged, epoch milliseconds: now, or when a retry is sent, so
   * that a wait past `until` finds the account reserved again (GASTO-003).
   */
  at: number;
}

/**
 * The setting `spendUntil` as epoch milliseconds; null for an empty text or
 * one that is not an ISO 8601 date and time with its zone: a date without
 * one would end at another hour on another machine.
 */
export function parseSpendUntil(text: string): number | null {
  const iso = text.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(iso)) return null;
  // Date.parse reads 30 February as a day of March (GASTO-015).
  const day = iso.slice(0, 10);
  const midnight = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return null;
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : at;
}

/** `options` as they stand at `at`, a send time (see SpendWindow.at). */
export function judgedAt(options: ChoiceOptions, at: number): ChoiceOptions {
  return options.spend === undefined
    ? options
    : { ...options, spend: { ...options.spend, at } };
}

/**
 * Points of a Team seat's general weekly one full 5-hour session spends:
 * 9.4 / 9.9 / 10.0 / 10.1 / 10.7 on the five seats (production history,
 * 12-19 Nov 2026, cuenta nuestra; evidence outside the repo, folder
 * `team-plazas-2026-11-19/`).
 */
export const TEAM_SESSION_WEEKLY_POINTS = 10;
/** Hours of one session (the 5-hour window). */
export const TEAM_SESSION_HOURS = 5;
/**
 * [SUPUESTO] (2026-11-19, the session that delegated): not every session
 * fills, and there are nights; how much longer than back to back sessions
 * spending what is left takes.
 */
export const TEAM_SPEND_SLACK = 1.5;

/**
 * Whether a Team seat would lose general weekly at its reset unless it gets
 * the threads first (Aitor 2026-11-19, «La Team que va a perder cuota en su
 * reinicio recibe los hilos antes, desde unos 2 días antes»): what is left of
 * its weekly (100 − used) takes, at TEAM_SESSION_WEEKLY_POINTS a session,
 * at least as long (× TEAM_SPEND_SLACK) as there is until the reset. Never
 * a Max or Ultra account, a weekly at 100 %, or a reset unknown or past.
 */
export function teamLosesWeekly(account: AccountUsage, now: number): boolean {
  const reset = account.weekly.resetsAt;
  if (account.team !== true || reset === null || reset <= now) return false;
  // A weekly at 100 % has nothing left: it needs no time, so never in.
  const left = 100 - account.weekly.usedPercent;
  const needMs =
    (left / TEAM_SESSION_WEEKLY_POINTS) *
    TEAM_SESSION_HOURS *
    3_600_000 *
    TEAM_SPEND_SLACK;
  return reset - now <= needMs;
}

/**
 * Whether a Team seat ranks first among the Team seats (the step of rank()):
 * it would lose weekly at its reset (teamLosesWeekly) and its session is
 * under 75 % (quarter below 3). With the session nearly spent it would take
 * the project only for the next turn to move it on, for nothing (review
 * R2-001 of 0.2.55, decision of the session that delegated).
 */
export function teamSpendsFirst(account: AccountUsage, now: number): boolean {
  return teamLosesWeekly(account, now) && sessionQuarter(account) < 3;
}

export interface Choice {
  account: string;
  model: string;
}

const FAR_FUTURE = Number.MAX_SAFE_INTEGER;

export function isUsable(account: AccountUsage): boolean {
  return (
    !account.blocked &&
    account.session.usedPercent < 100 &&
    account.weekly.usedPercent < 100
  );
}

/** The account's window for `model`, matched case-insensitively; undefined when it has none or no model is given. */
export function modelWindow(
  account: AccountUsage,
  model: string,
): UsageWindow | undefined {
  if (model === "") return undefined;
  const wanted = model.toLowerCase();
  for (const [name, window] of Object.entries(account.models)) {
    if (name.toLowerCase() === wanted) return window;
  }
  return undefined;
}

/** No row for the model means it counts against the general weekly window. */
export function canRunModel(account: AccountUsage, model: string): boolean {
  const window = modelWindow(account, model);
  return window === undefined || window.usedPercent < 100;
}

/**
 * When the account's room for `model` runs out: the earliest reset among the
 * windows a turn with that model counts against (the general weekly one and
 * the model's own). A Team seat (measured 2026-10-11) has no general weekly
 * reset, only its model window's; a window with no reset binds nothing.
 */
function deadline(account: AccountUsage, model: string): number {
  const resets = [
    account.weekly.resetsAt,
    modelWindow(account, model)?.resetsAt ?? null,
  ].filter((at): at is number => at !== null);
  return resets.length > 0 ? Math.min(...resets) : FAR_FUTURE;
}

/**
 * Whether a turn with `model` on this account spends no weekly the reserved
 * model needs: a Team seat, or an account with no general weekly at all, and
 * no window of the model's own. A window of the model that exists, settled
 * or not, counts as spent.
 */
export function spendsNoWeekly(account: AccountUsage, model: string): boolean {
  return (
    (account.team === true || account.weekly.absent === true) &&
    modelWindow(account, model) === undefined
  );
}

/** Whether `options` choose for a model other than the reserved one. */
export function reserving(options: ChoiceOptions): boolean {
  const reserve = options.reserveModel ?? "";
  return (
    reserve !== "" &&
    options.preferredModel !== "" &&
    reserve.toLowerCase() !== options.preferredModel.toLowerCase()
  );
}

/**
 * Whether a turn with `preferredModel` on this account would spend a weekly
 * window the reserved model still needs: the account keeps the reserved
 * model (its window under 100 %, or no window of it: then it counts against
 * the general weekly) and is a Max account: a Team seat spends nothing the
 * reserved model needs, whether it reports a weekly or not (it reports one
 * since November 2026). On a Max account the
 * general weekly and Fable's window reset together (measured 2026-10-13),
 * so what another model spends there is Fable's. Such an account is never
 * chosen for another model, not even as the last resort: the turn waits or
 * stays where it is ("the Max accounts are Fable's", 2026-10-13). A Team seat
 * never keeps it, also once it reports a weekly: it is where those turns go
 * (Aitor 2026-11-03, «Esperar siempre»: the first free Team seat).
 */
export function spendsReservedWeekly(
  account: AccountUsage,
  options: ChoiceOptions,
): boolean {
  if (!reserving(options) || account.team === true) return false;
  // Aitor 2026-11-06 («los Opus tienen que salir por Team sí o sí»): a model
  // held off the reserve runs on a Team seat only, known as one by its login
  // (`team`). A Max or Ultra account is the reserved model's whatever it has
  // left of it and whatever its margin, also when it reports no weekly
  // (Codex r1 high 3): with no Team seat the turn waits.
  if (reserveSpentTillWeekly(account, options.reserveModel!)) return false;
  if (overflowsByRoom(account, options)) return false;
  if (opensToSpend(account, options)) return false;
  if (holdsForReserve(options)) return true;
  if (account.weekly.absent === true) return false;
  return (
    canRunModel(account, options.reserveModel!) &&
    !reserveToSpare(account, options)
  );
}

/**
 * How much later than the reserved model's own window the general weekly may
 * reset and still count as resetting with it (measured 2026-11-06: one Ultra
 * reports Fable at 21:59:59 and its weekly at 22:00:00).
 */
export const RESET_TOGETHER_MS = 10 * 60 * 1_000;

/**
 * How much earlier than the general weekly the reserved model's own window
 * may reset and still count as resetting with it in teamSparesReserve: the
 * provider reports the two a second apart (read of 2026-12-10: 17:59:59 and
 * 18:00:00). Seconds, not RESET_TOGETHER_MS: a window of minutes lets a new
 * reserved-model window spend the old weekly kept for Opus before the reset
 * (inspection r3, REV-R3-001).
 */
export const RESET_JITTER_MS = 2_000;

/**
 * Whether the reserved model's own window is spent (100 %) until the general
 * weekly resets with it: what is left of the weekly is lost at that reset,
 * so a turn in another model spends nothing the reserved model needs (Aitor
 * 2026-11-06, «si fable llega al 100 se abre opus en esa cuenta»). Not with
 * either reset unknown or no weekly reported.
 */
export function reserveSpentTillWeekly(
  account: AccountUsage,
  reserve: string,
): boolean {
  const own = modelWindow(account, reserve);
  return (
    own !== undefined &&
    own.usedPercent >= 100 &&
    own.resetsAt !== null &&
    account.weekly.absent !== true &&
    account.weekly.resetsAt !== null &&
    account.weekly.resetsAt <= own.resetsAt + RESET_TOGETHER_MS
  );
}

/**
 * A Max or Ultra account that takes a model held off the reserve only because
 * the reserved model is spent there until its weekly resets, or because no
 * Team seat can and it has room (overflowsByRoom, 0.2.48): it comes after
 * every Team seat, whatever their session or windows (Codex R047-002), for a
 * Team seat runs both models and a project with threads in each stays put.
 */
export function afterTeams(
  account: AccountUsage,
  options: ChoiceOptions,
): boolean {
  return (
    holdsForReserve(options) &&
    account.team !== true &&
    // With `spendUntil` ahead it takes its place among them.
    !(
      spendingNow(options) &&
      (opensToSpend(account, options) ||
        reserveSpentTillWeekly(account, options.reserveModel!))
    ) &&
    (reserveSpentTillWeekly(account, options.reserveModel!) ||
      overflowsByRoom(account, options))
  );
}

/**
 * A Max or Ultra account that takes a model held off the reserve because no
 * Team seat can and its opusRoom is at least `opusOverflowRoom` (see
 * ChoiceOptions.opusOverflowRoom): what that turn spends is weekly the
 * reserved model will not need. Never one not read whole (opusRoom null).
 */
export function overflowsByRoom(
  account: AccountUsage,
  options: ChoiceOptions,
): boolean {
  const threshold = options.opusOverflowRoom;
  const share = options.reserveShare;
  if (threshold === undefined || !(threshold < 100) || share === undefined)
    return false;
  if (!holdsForReserve(options) || account.team === true) return false;
  const room = opusRoom(account, options.reserveModel!, share);
  return (
    room !== null &&
    room >= threshold &&
    options.noTeamTakes?.(options.preferredModel) === true
  );
}

/**
 * Whether `spendUntil` is open for a turn (Aitor 2026-12-22, «tenemos que
 * gastar en tres días mucho … sobre todo en las cuentas Ultra»): its date is
 * ahead, `opusOverflowRoom` is not 100, and the turn is an Opus or a Sonnet
 * one held off the reserve. Those two by name: with another model preferred,
 * Fable is held off too and keeps its order (GASTO-006).
 */
export function spendingNow(options: ChoiceOptions): boolean {
  const spend = options.spend;
  return (
    spend !== undefined &&
    spend.at < spend.until &&
    spend.room < 100 &&
    /^(opus|sonnet)$/i.test(options.preferredModel) &&
    holdsForReserve(options)
  );
}

/**
 * A Max or Ultra account that takes an Opus or Sonnet turn while
 * `spendUntil` is ahead, with a Team seat free or not: its opusRoom is at
 * least the one set, so the reserved model keeps what it needs.
 */
export function opensToSpend(
  account: AccountUsage,
  options: ChoiceOptions,
): boolean {
  if (!spendingNow(options) || options.reserveShare === undefined) return false;
  const room = opusRoom(account, options.reserveModel!, options.reserveShare);
  return room !== null && room >= options.spend!.room;
}

/**
 * What a point of a Team seat's weekly is worth in points of an Ultra's: a
 * window of Fable is 300 $ of list on a Team seat and 520 $ on an Ultra, and
 * each spends 51-52 points of its weekly (measured 2026-12-10, cuenta
 * nuestra; evidence outside the repo).
 */
export const TEAM_POINT_IN_ULTRA = 0.58;

/**
 * Points of an Ultra's weekly the account loses per hour left to its weekly
 * reset if nothing spends them: the soonest reset with the most left goes
 * first. 0 with no reset known, one past, or a read not fresh (GASTO-007).
 */
export function spendRate(account: AccountUsage, options: ChoiceOptions): number {
  const reset = account.weekly.resetsAt;
  const at = options.spend?.at;
  if (at === undefined || reset === null || reset <= at || account.stale === true)
    return 0;
  const left = 100 - account.weekly.usedPercent;
  const reserve = options.reserveModel ?? "";
  const points =
    account.team === true
      ? left * TEAM_POINT_IN_ULTRA
      : reserveSpentTillWeekly(account, reserve)
        ? left
        : (opusRoom(account, reserve, options.reserveShare ?? 0) ?? 0);
  return points / ((reset - at) / 3_600_000);
}

/**
 * The general weekly a Max or Ultra account has left beyond what its own
 * window of the reserved model still needs: `(100 − weekly) − share ·
 * (100 − reserved)`, in points of the weekly (Aitor 2026-11-07, «se sigue
 * disparando el tema la cuenta semanal y fable se queda sin gastar»).
 * Positive: weekly another model may spend without taking any from the
 * reserved model. Negative: the account reaches 100 % of its weekly with
 * that much left to spend of the reserved model times `share`, lost at the
 * reset. `share` is the weekly the reserved model spends per point of its
 * own window (measured 0.45-0.6 per account, ±40 %, reparto-fable PLAN §0).
 * Null for a Team seat, an incomplete read, a read not fresh (`stale`), no
 * weekly reported, or no window of the reserved model: nothing to weigh.
 */
export function opusRoom(
  account: AccountUsage,
  reserve: string,
  share: number,
): number | null {
  if (
    account.team === true ||
    account.unknown === true ||
    account.stale === true ||
    account.weekly.absent === true
  )
    return null;
  const own = modelWindow(account, reserve);
  if (own === undefined) return null;
  return 100 - account.weekly.usedPercent - share * (100 - own.usedPercent);
}

/**
 * The account keeps enough of the reserved model's weekly for a turn in
 * another model to run there (see ChoiceOptions.reserveSpareUpTo).
 */
export function reserveToSpare(
  account: AccountUsage,
  options: ChoiceOptions,
): boolean {
  const upTo = options.reserveSpareUpTo ?? 0;
  return (
    upTo > 0 &&
    account.weekly.usedPercent <= upTo &&
    (modelWindow(account, options.reserveModel ?? "")?.usedPercent ?? 0) <= upTo
  );
}

/**
 * Whether a turn with `preferredModel` is held off every account where it
 * would spend the reserved model's weekly, rather than run there as the
 * last resort (Aitor 2026-11-03, «Esperar siempre»): any model other than
 * the reserved one but Haiku, which spends little and runs the small
 * threads (titles, the cache's ticks) that would stop for hours.
 */
export function holdsForReserve(options: ChoiceOptions): boolean {
  return reserving(options) && !/^haiku$/i.test(options.preferredModel);
}

/**
 * The session's quarter: 0 for 0-24 %, 1 for 25-49 %, 2 for 50-74 %, 3 for
 * 75-99 % (100 % is not usable). Measured 9-16 Oct 2026: ordering by the
 * deadline alone sent every new session to the same account until its
 * 5-hour window burned, while accounts with the same model sat idle.
 */
function sessionQuarter(account: AccountUsage): number {
  return Math.floor(account.session.usedPercent / 25);
}

/** Whether `options` choose for the reserved model itself. */
export function choosingReserve(options: ChoiceOptions): boolean {
  const reserve = options.reserveModel ?? "";
  return (
    reserve !== "" &&
    reserve.toLowerCase() === options.preferredModel.toLowerCase()
  );
}

/** Width of an opusRoom tier, in points of the weekly (reparto-fable PLAN §B2). */
export const ROOM_TIER = 10;

/**
 * The account's opusRoom tier, lowest first: −floor(room / ROOM_TIER), so a
 * room of 46 comes before one of 9.9 and a negative one after both; within
 * a tier the quarter and the deadline decide. 0 (as a room of 0-9.9) when
 * nothing ranks by room: no share, a model it does not apply to, or no room
 * known for the account.
 */
function roomTier(account: AccountUsage, options: ChoiceOptions): number {
  const share = options.reserveShare;
  if (share === undefined) return 0;
  if (!choosingReserve(options) && !holdsForReserve(options)) return 0;
  const room = opusRoom(account, options.reserveModel!, share);
  return room === null ? 0 : -Math.floor(room / ROOM_TIER);
}

/**
 * Whether a Team seat takes the reserved model before a Max or Ultra
 * (2026-12-10; Aitor: «hay una con fable que tiene todavía y se reinicia
 * hoy, mira si tienes que corregir el swicthcer»): with the clock and a share
 * set, a turn in the reserved model, the seat in the step of 0.2.55
 * (teamSpendsFirst), a window of the reserved model that does not reset
 * before the weekly (RESET_JITTER_MS, 2 seconds of slack: the provider
 * reports the two a second apart), and weekly enough for both: once the reserved
 * model spends all it has left there (`share` points of weekly a point;
 * measured 0.51 on a Team seat, cuenta nuestra), what is left still covers
 * what Opus would spend until the reset at the pace of teamLosesWeekly; never
 * on a read not fresh (`stale`). A
 * project placed there stays after the reset like any other (no rule takes
 * it off: a project that can run is not moved).
 */
export function teamSparesReserve(
  account: AccountUsage,
  options: ChoiceOptions,
): boolean {
  const now = options.now;
  const share = options.reserveShare;
  if (now === undefined || share === undefined || !choosingReserve(options))
    return false;
  // A read not fresh gives no room, as in opusRoom (Codex inspect r1 REV-001).
  if (account.stale === true || !teamSpendsFirst(account, now)) return false;
  const reset = account.weekly.resetsAt!;
  const own = modelWindow(account, options.reserveModel!);
  if (
    own === undefined ||
    own.resetsAt === null ||
    own.resetsAt + RESET_JITTER_MS < reset
  )
    return false;
  const opusNeeds =
    ((reset - now) / (TEAM_SESSION_HOURS * 3_600_000 * TEAM_SPEND_SLACK)) *
    TEAM_SESSION_WEEKLY_POINTS;
  return (
    100 - account.weekly.usedPercent - share * (100 - own.usedPercent) >=
    opusNeeds
  );
}

function rank(
  account: AccountUsage,
  options: ChoiceOptions,
): [number, number, number, number, number, number, number, number, number, number] {
  const saved = options.savedForUser?.(account.name) === true ? 1 : 0;
  // With `spendUntil` ahead, Opus and Sonnet go where the most is lost
  // soonest, Max, Ultra or Team; a session nearly spent last, for the next
  // turn would move the project on (as teamSpendsFirst).
  if (spendingNow(options))
    return [
      afterTeams(account, options) ? 1 : 0,
      saved,
      sessionQuarter(account) >= 3 ? 1 : 0,
      0,
      0,
      -spendRate(account, options),
      0,
      sessionQuarter(account),
      deadline(account, options.preferredModel),
      account.session.usedPercent,
    ];
  const keepsReserve =
    reserving(options) && canRunModel(account, options.reserveModel!) ? 1 : 0;
  // Among the accounts that keep the reserved model, a turn with another
  // model goes first where it spends no weekly window (a Team seat: only
  // its session), last where it spends the weekly the reserved model needs
  // (a Max account). The accounts already out of the reserve keep their
  // quarter and deadline order: nothing of theirs is spared by choosing
  // a seat.
  const spendsWeekly =
    keepsReserve === 1 && !spendsNoWeekly(account, options.preferredModel)
      ? 1
      : 0;
  // After every Team seat comes first, also before the day's pace (Codex
  // R047-R2-001): it only ever sets a held model apart.
  // The reserved model on a Team seat spends the weekly Opus runs on: last
  // (reparto-fable PLAN §A row 2), and only with a share set; first, before
  // a Max or Ultra, where that weekly is lost at the reset and the reserved
  // model's whole window fits (teamSparesReserve, 2026-12-10).
  const reserveOnTeam =
    options.reserveShare !== undefined &&
    choosingReserve(options) &&
    account.team === true
      ? teamSparesReserve(account, options)
        ? -1
        : 1
      : 0;
  return [
    afterTeams(account, options) ? 1 : 0,
    saved,
    keepsReserve,
    spendsWeekly,
    reserveOnTeam,
    roomTier(account, options),
    // A Team seat that would lose weekly at its reset, with session left,
    // first (0.2.55, teamSpendsFirst). Mostly among the Team seats, for the
    // steps above keep a Team seat apart from a Max or Ultra; where they tie
    // (no preferred model, or a Haiku turn with the reserved model spent on
    // both) it goes before a Max or Ultra too: the weekly it spends is lost
    // at the reset, and the other spends nothing the reserved model needs
    // (review R1-001).
    options.now !== undefined && teamSpendsFirst(account, options.now) ? 0 : 1,
    sessionQuarter(account),
    deadline(account, options.preferredModel),
    account.session.usedPercent,
  ];
}

/**
 * For background work, the accounts saved for the user last (see
 * savedForUser). Then accounts out of the reserved model first (when reserving), then those
 * that spend no weekly window for the model (Team seats), then (with a
 * share set, see ChoiceOptions.reserveShare) a Team seat last for the
 * reserved model (first where teamSparesReserve) and the opusRoom tier,
 * then (with the clock) a Team seat
 * that would lose weekly at its reset with session left (teamSpendsFirst),
 * then the lowest
 * session quarter, then the closest deadline for the model, then lowest
 * session use, then name: never the order measured. Within a quarter what
 * runs out first is spent first; the quarter keeps new sessions from piling
 * on one account until its 5-hour window burns. (The accounts that keep the
 * reserved model AND have a weekly window never get here: see
 * spendsReservedWeekly.)
 */
function sortedByRank(
  accounts: AccountUsage[],
  options: ChoiceOptions,
): AccountUsage[] {
  return [...accounts].sort((a, b) => {
    const [xa, va, ka, wa, ea, ra, la, ta, da, sa] = rank(a, options);
    const [xb, vb, kb, wb, eb, rb, lb, tb, db, sb] = rank(b, options);
    if (xa !== xb) return xa - xb;
    if (va !== vb) return va - vb;
    if (ka !== kb) return ka - kb;
    if (wa !== wb) return wa - wb;
    if (ea !== eb) return ea - eb;
    if (ra !== rb) return ra - rb;
    if (la !== lb) return la - lb;
    if (ta !== tb) return ta - tb;
    if (da !== db) return da - db;
    if (sa !== sb) return sa - sb;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
}

export function chooseAccount(
  accounts: AccountUsage[],
  options: ChoiceOptions,
): Choice | null {
  const first = accountsInOrder(accounts, options)[0];
  return first === undefined
    ? null
    : { account: first.name, model: options.preferredModel };
}

/** Every account that may take the turn, best first: chooseAccount takes the first. */
export function accountsInOrder(
  accounts: AccountUsage[],
  options: ChoiceOptions,
): AccountUsage[] {
  return sortedByRank(
    accounts
      .filter(isUsable)
      .filter((a) => canRunModel(a, options.preferredModel))
      .filter((a) => !spendsReservedWeekly(a, options))
      .filter(
        (a) => options.freeSeats === undefined || options.freeSeats(a.name) > 0,
      ),
    options,
  );
}
