import { describe, expect, it } from "vitest";
import {
  availableAt,
  learnRates,
  placeThread,
  rankAccounts,
  type BalanceAccount,
  type BalanceContext,
} from "./balance.js";
import type { AccountUsage } from "./policy.js";

const NOW = Date.parse("2026-12-25T11:00:00+01:00");
const HOUR = 3_600_000;
const inHours = (h: number) => NOW + h * HOUR;

function ultra(
  name: string,
  weekly: number,
  hours: number | null,
  o: { fable?: number; threads?: number; free?: number } = {},
): BalanceAccount {
  const resetsAt = hours === null ? null : inHours(hours);
  const usage: AccountUsage = {
    name,
    blocked: false,
    session: { usedPercent: 0, resetsAt: null, absent: true },
    weekly: { usedPercent: weekly, resetsAt },
    models: { Fable: { usedPercent: o.fable ?? 0, resetsAt } },
  };
  return { usage, threads: o.threads ?? 0, free: o.free ?? 16 };
}
function team(
  name: string,
  weekly: number,
  hours: number,
  o: { session?: number; sessionHours?: number; threads?: number; free?: number; pace?: number } = {},
): BalanceAccount {
  const usage: AccountUsage = {
    name,
    blocked: false,
    team: true,
    session: {
      usedPercent: o.session ?? 0,
      resetsAt: o.sessionHours === undefined ? null : inHours(o.sessionHours),
    },
    weekly: { usedPercent: weekly, resetsAt: inHours(hours) },
    models: { Fable: { usedPercent: 0, resetsAt: inHours(hours) } },
  };
  return { usage, threads: o.threads ?? 0, free: o.free ?? 7, sessionPace: o.pace ?? null };
}
const opus: BalanceContext = {
  model: "Opus",
  reserveModel: "Fable",
  now: NOW,
  rates: { ultra: 0.23, team: 0.59, reserved: 1.5 },
};
const fable: BalanceContext = { ...opus, model: "Fable" };
const order = (accounts: BalanceAccount[], context = opus) =>
  rankAccounts(accounts, context).map((s) => s.account);

describe("which account a turn runs on", () => {
  it("the one that resets in an hour with half its quota left beats every other (siloeads, 2026-12-25)", () => {
    const accounts = [
      ultra("mariscal", 1, 24),
      ultra("siloeads", 53, 1, { fable: 24, threads: 3 }),
      ultra("viaulab", 0, 110),
      team("team2", 0, 78),
    ];
    expect(order(accounts)[0]).toBe("siloeads");
    expect(order(accounts, fable)[0]).toBe("siloeads");
  });

  it("full, it gives way to the next one to reset", () => {
    expect(
      order([
        ultra("viaulab", 0, 110),
        ultra("mariscal", 1, 24),
        ultra("siloeads", 53, 1, { threads: 16, free: 0 }),
      ]),
    ).toEqual(["mariscal", "viaulab"]);
  });

  it("an account with threads enough to spend it whole gives way, though it resets first", () => {
    // 5 points in 10 hours at 0.23 a thread and hour: 2.2 threads.
    const near = (threads: number) => ultra("near", 95, 10, { fable: 100, threads });
    const far = ultra("far", 10, 60);
    expect(order([far, near(1)])[0]).toBe("near");
    expect(order([far, near(2)])[0]).toBe("far");
  });

  it("with every account short, the least short one", () => {
    expect(
      order([
        ultra("worse", 90, 100, { fable: 100, threads: 4 }),
        ultra("better", 60, 100, { fable: 100, threads: 4 }),
      ]),
    ).toEqual(["better", "worse"]);
  });

  it("a Team seat with its session at 80 % takes no more threads, seats or not", () => {
    const busy = team("team1", 30, 20, { session: 80, sessionHours: 2, threads: 2 });
    expect(order([busy, ultra("viaulab", 40, 110, { threads: 8 })])[0]).toBe("viaulab");
    // Its session about to reset, it does.
    const soon = team("team1", 30, 20, { session: 80, sessionHours: 0.2, threads: 2 });
    expect(order([soon, ultra("viaulab", 40, 110, { threads: 8 })])[0]).toBe("team1");
  });

  it("a session going fast counts as measured, not by its threads", () => {
    const at = (pace: number) => team("team1", 0, 20, { session: 40, sessionHours: 3, threads: 1, pace });
    const other = ultra("viaulab", 40, 110, { threads: 8 });
    expect(order([at(5), other])[0]).toBe("team1");
    expect(order([at(35), other])[0]).toBe("viaulab");
  });

  it("with nothing else able, the risky seat still takes the turn: nobody waits with quota left", () => {
    const only = team("team1", 30, 100, { session: 90, sessionHours: 3, threads: 3 });
    expect(rankAccounts([only], opus)).toMatchObject([{ account: "team1", tier: "risky" }]);
  });

  it("leaves out what cannot take the turn: locked, a window spent, the model spent, no seat", () => {
    const locked = ultra("locked", 0, 10);
    locked.usage.blocked = true;
    expect(
      order([
        locked,
        ultra("spent", 100, 10),
        team("session", 0, 10, { session: 100, sessionHours: 1 }),
        ultra("full", 0, 10, { free: 0 }),
      ]),
    ).toEqual([]);
    const noFable = ultra("noFable", 60, 10, { fable: 100 });
    expect(order([noFable], fable)).toEqual([]);
    expect(order([noFable])).toEqual(["noFable"]);
  });

  it("a weekly not started yet (no reset) lasts a week", () => {
    const [s] = rankAccounts([ultra("new", 0, null, { fable: 100 })], opus);
    expect(s!.hours).toBe(168);
  });
});

describe("what is kept for Fable", () => {
  it("Fable keeps what it can spend on the last account to reset, the only one left with it", () => {
    const last = ultra("last", 45, 100, { fable: 0, threads: 0 });
    const others = [ultra("a", 60, 20, { fable: 100 }), ultra("b", 70, 40, { fable: 100 })];
    const scores = rankAccounts([last, ...others], opus);
    const score = scores.find((s) => s.account === "last")!;
    // 1.5 points an hour for 100 hours is more than its window: all of it is kept.
    expect(score.kept).toBeCloseTo(51);
    expect(score.tier).toBe("tight");
    expect(scores[0]!.account).toBe("a");
    // For a Fable turn nothing is kept from it.
    expect(rankAccounts([last, ...others], fable)).toMatchObject([{ account: "last", kept: 0 }]);
  });

  it("near its reset the account opens to Opus by itself", () => {
    const kept = (hours: number) =>
      rankAccounts([ultra("siloeads", 53, hours, { fable: 24 })], opus)[0]!.kept;
    expect(kept(1)).toBeCloseTo(1.5);
    expect(kept(60)).toBeCloseTo(38.76);
  });

  it("a Fable turn counts what is left of Fable's own window, not only of the week", () => {
    expect(order([ultra("poca", 10, 100, { fable: 95 }), ultra("media", 50, 120, { fable: 50 })], fable)).toEqual([
      "media",
      "poca",
    ]);
  });

  it("an account nearly spent whose reset is far goes last: it would cut the turn", () => {
    expect(order([ultra("gastada", 98, 40), ultra("llena", 60, 40, { threads: 30, free: 5 })], fable)).toEqual([
      "llena",
      "gastada",
    ]);
  });

  it("the more accounts carry Fable, the less each keeps", () => {
    const scores = rankAccounts([ultra("a", 0, 40), ultra("b", 0, 40), ultra("c", 0, 40)], opus);
    expect(scores[0]!.kept).toBeCloseTo(20);
  });
});

describe("whether a thread changes of account", () => {
  const here = (o: Partial<Parameters<typeof placeThread>[1] & object> = {}) => ({
    account: "home",
    lastTurnAt: NOW - 5 * 60_000,
    movedAt: null,
    ...o,
  });
  /** With quota to spare, this thread included. */
  const home = ultra("home", 40, 60);

  it("a new thread goes to the best one", () => {
    expect(placeThread([home, ultra("sooner", 40, 30)], null, opus)).toMatchObject({
      account: "sooner",
      why: "best",
    });
  });

  it("a warm one does not move for a small difference, nor to even out percentages", () => {
    expect(placeThread([home, ultra("sooner", 10, 50)], here(), opus)).toMatchObject({
      account: "home",
      why: "stay",
    });
  });

  it("a warm one moves for quota about to be lost", () => {
    expect(placeThread([home, ultra("siloeads", 53, 1)], here(), opus)).toMatchObject({
      account: "siloeads",
      why: "expiring",
    });
    // Not off another account about to lose its own.
    const alsoSoon = ultra("home", 40, 5, { threads: 2 });
    expect(placeThread([alsoSoon, ultra("siloeads", 53, 1)], here(), opus).account).toBe("home");
  });

  describe("on an account with nothing to spare (Aitor 2026-12-26: «que las primeras cuentas en gastar sean las próximas»)", () => {
    // 26-dic 11:14: siloeads at 37 %, 3 threads and six days ahead; it takes 0.6 to spend it.
    const far = ultra("home", 37, 144, { threads: 3 });
    const near = ultra("near", 4, 32, { threads: 1 });

    it("a warm one leaves for the Ultra with quota to spare that resets first", () => {
      expect(placeThread([far, ultra("later", 4, 46), near], here(), opus)).toMatchObject({ account: "near", why: "sooner" });
    });
    it("past a Team that resets before: its session would cut more turns than it saves", () => {
      expect(placeThread([far, near, team("seat", 1, 20)], here(), opus)).toMatchObject({ account: "near", why: "sooner" });
      expect(placeThread([far, team("seat", 1, 20)], here(), opus)).toMatchObject({ account: "home", why: "stay" });
    });
    it("not for one that resets in more than three days, nor later than its own", () => {
      expect(placeThread([far, ultra("near", 4, 73)], here(), opus).account).toBe("home");
      expect(placeThread([far, ultra("near", 4, 72)], here(), opus).account).toBe("home");
      expect(placeThread([far, ultra("near", 4, 71.9)], here(), opus).account).toBe("near");
      const close = ultra("home", 90, 30, { threads: 6 });
      expect(placeThread([close, near], here(), opus).account).toBe("home");
    });
    it("not for one that its own threads will spend, nor full of turns", () => {
      expect(placeThread([far, ultra("near", 4, 32, { threads: 14 })], here(), opus).account).toBe("home");
      expect(placeThread([far, ultra("near", 4, 32, { free: 0 })], here(), opus).account).toBe("home");
    });
    it("nor for one with a 5-hour session, its plan not known: it may be a Team seat", () => {
      const other = team("seat", 1, 20);
      const { team: _, ...usage } = other.usage;
      expect(placeThread([far, { ...other, usage }], here(), opus).account).toBe("home");
    });
    it("nor off an account not read: nothing says it has none to spare", () => {
      expect(placeThread([{ ...far, unknown: true }, near], here(), opus)).toMatchObject({ account: "home", why: "stay" });
    });
    it("stays with quota to spare at home, while it rests, or put there by hand", () => {
      expect(placeThread([ultra("home", 10, 144), near], here(), opus).account).toBe("home");
      expect(placeThread([far, near], here({ movedAt: NOW - 30 * 60_000 }), opus).account).toBe("home");
      expect(placeThread([far, near], here({ pinned: true }), opus).account).toBe("home");
    });
  });

  it("after a move it rests an hour, unless its account cannot take the turn", () => {
    const rested = here({ movedAt: NOW - 30 * 60_000 });
    expect(placeThread([home, ultra("siloeads", 53, 1)], rested, opus).account).toBe("home");
    expect(placeThread([ultra("home", 100, 60), ultra("other", 10, 80)], rested, opus)).toMatchObject({
      account: "other",
      why: "out",
    });
  });

  it("its cache gone cold, it goes to the best one", () => {
    expect(
      placeThread([home, ultra("sooner", 10, 50)], here({ lastTurnAt: NOW - HOUR }), opus),
    ).toMatchObject({ account: "sooner", why: "best" });
  });

  it("leaves a seat that would cut its turn", () => {
    const hot = team("home", 30, 60, { session: 92, sessionHours: 3, threads: 3 });
    expect(placeThread([hot, ultra("other", 30, 90)], here(), opus)).toMatchObject({
      account: "other",
      why: "risk",
    });
  });

  it("put there by hand, it stays while the account can take the turn", () => {
    const cold = here({ pinned: true, lastTurnAt: null });
    expect(placeThread([home, ultra("siloeads", 53, 1)], cold, opus).account).toBe("home");
    expect(placeThread([ultra("home", 100, 60), ultra("other", 10, 80)], cold, opus).account).toBe("other");
  });

  it("with no account able, it says so", () => {
    expect(placeThread([ultra("home", 100, 60)], here(), opus)).toMatchObject({ account: null });
  });
});

describe("what a thread spends, learned from the samples", () => {
  const samples = (account: string, threads: number, perHour: number, hours: number) =>
    Array.from({ length: hours * 12 + 1 }, (_, i) => ({
      at: NOW - hours * HOUR + (i * HOUR) / 12,
      account,
      threads,
      weekly: Math.floor(10 + (perHour * i) / 12),
      reserved: 0,
    }));
  it("points spent over thread hours, each plan apart", () => {
    const rates = learnRates(
      [...samples("u", 4, 2, 24), ...samples("t", 2, 2, 24)],
      (name) => name === "t",
      NOW,
    );
    expect(rates.ultra).toBeCloseTo(0.5, 1);
    expect(rates.team).toBeCloseTo(1, 1);
  });
  it("a reset is no spending, and an account at 100 % teaches nothing", () => {
    const l = samples("u", 4, 2, 24);
    const reset = [...l, { at: NOW + 1, account: "u", threads: 4, weekly: 0, reserved: 0 }];
    const full = samples("full", 9, 0, 24).map((s) => ({ ...s, weekly: 100 }));
    expect(learnRates([...reset, ...full], () => false, NOW).ultra).toBeCloseTo(0.5, 1);
  });
  it("with little to learn from, the known rate", () => {
    expect(learnRates([], () => false, NOW)).toEqual({ ultra: 0.35, team: 0.76, reserved: 1.5 });
  });
});

describe("an account not read yet", () => {
  const unread = (name: string): BalanceAccount => ({ ...team(name, 0, 100), unknown: true });
  it("goes last, and is taken when nothing else can run the turn", () => {
    expect(order([unread("team9"), ultra("a", 90, 100)])).toEqual(["a", "team9"]);
    expect(order([unread("team9"), ultra("a", 100, 100)])).toEqual(["team9"]);
  });
  it("keeps the warm thread that is on it", () => {
    const d = placeThread(
      [unread("team9"), ultra("a", 10, 100)],
      { account: "team9", lastTurnAt: NOW - 60_000, movedAt: null },
      opus,
    );
    expect(d).toMatchObject({ account: "team9", why: "stay" });
  });
});

describe("when an account out of quota can take a turn again", () => {
  it("is the latest reset of the windows that keep it out", () => {
    expect(availableAt(team("t", 40, 50, { session: 100, sessionHours: 2 }).usage, "Opus", NOW)).toBe(inHours(2));
    expect(availableAt(team("t", 100, 50, { session: 100, sessionHours: 2 }).usage, "Opus", NOW)).toBe(inHours(50));
    expect(availableAt(team("t", 100, 1, { session: 100, sessionHours: 2 }).usage, "Opus", NOW)).toBe(inHours(2));
  });
  it("counts the model's own window only for that model", () => {
    const u = ultra("u", 40, 30, { fable: 100 }).usage;
    expect(availableAt(u, "Fable", NOW)).toBe(inHours(30));
    expect(availableAt(u, "Opus", NOW)).toBe(NOW);
  });
  it("is not known without a reset, nor for a blocked account", () => {
    expect(availableAt(ultra("u", 100, null).usage, "Opus", NOW)).toBeNull();
    expect(availableAt({ ...ultra("u", 10, 30).usage, blocked: true }, "Opus", NOW)).toBeNull();
  });
});
