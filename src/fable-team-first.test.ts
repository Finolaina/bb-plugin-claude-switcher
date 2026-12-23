// Aitor 2026-12-10: «hay una con fable que tiene todavía y se reinicia hoy,
// mira si tienes que corregir el swicthcer». For a Fable turn with a share
// set, every Team seat went last (0.2.48 B2), also the one that would lose
// its weekly at the reset (teamSpendsFirst, 0.2.55): its Fable was lost
// while the Ultras still had some. The production read of 2026-12-10 09:53
// (`health --json`), with names made up: uG and uV are the Ultras with Fable
// left, uM, uA, uF and uJ are out of Fable, uS is out of weekly; t1 is the
// Team seat that resets at 12:00 with 23 points of weekly left.
import { describe, expect, it } from "vitest";
import {
  chooseAccount,
  RESET_JITTER_MS,
  teamSpendsFirst,
  type AccountUsage,
  type ChoiceOptions,
  type UsageWindow,
} from "./policy.js";
import { decidePlacement, type PlacementInput } from "./switch.js";

const HOUR = 60 * 60 * 1_000;
const NOW = Date.parse("2026-12-10T09:53:01+01:00");
const at = (iso: string) => Date.parse(iso);
const win = (usedPercent: number, resetsAt: number | null): UsageWindow => ({
  usedPercent,
  resetsAt,
});
const NO_SESSION: UsageWindow = {
  usedPercent: 0,
  resetsAt: null,
  absent: true,
};

function ultra(
  name: string,
  weekly: number,
  weeklyAt: string,
  fable: number,
  fableAt: string,
): AccountUsage {
  return {
    name,
    blocked: false,
    session: NO_SESSION,
    weekly: win(weekly, at(weeklyAt)),
    models: { Fable: win(fable, at(fableAt)) },
  };
}

function team(
  name: string,
  session: number,
  sessionAt: string,
  weekly: number,
  fable: number,
  resetAt: string,
): AccountUsage {
  return {
    name,
    blocked: false,
    team: true,
    session: win(session, at(sessionAt)),
    weekly: win(weekly, at(resetAt)),
    models: { Fable: win(fable, at(resetAt)) },
  };
}

const read = (): AccountUsage[] => [
  ultra(
    "uM",
    67,
    "2026-12-12T11:00:00+01:00",
    100,
    "2026-12-12T11:00:00+01:00",
  ),
  ultra(
    "uA",
    83,
    "2026-12-13T18:00:00+01:00",
    100,
    "2026-12-13T17:59:59+01:00",
  ),
  ultra(
    "uF",
    72,
    "2026-12-13T19:00:00+01:00",
    100,
    "2026-12-13T19:00:00+01:00",
  ),
  ultra("uG", 60, "2026-12-13T22:00:00+01:00", 75, "2026-12-13T22:00:00+01:00"),
  ultra(
    "uJ",
    78,
    "2026-12-14T08:59:59+01:00",
    100,
    "2026-12-14T08:59:59+01:00",
  ),
  ultra(
    "uS",
    100,
    "2026-12-11T12:00:00+01:00",
    98,
    "2026-12-11T12:00:00+01:00",
  ),
  team(
    "t1",
    1,
    "2026-12-10T14:00:00+01:00",
    77,
    83,
    "2026-12-10T12:00:00+01:00",
  ),
  team("t2", 0, "2026-12-10T12:00:00+01:00", 5, 0, "2026-12-14T17:00:00+01:00"),
  team("t3", 0, "2026-12-10T14:00:00+01:00", 7, 0, "2026-12-15T10:00:00+01:00"),
  team(
    "t4",
    0,
    "2026-12-10T12:00:00+01:00",
    13,
    5,
    "2026-12-14T17:00:00+01:00",
  ),
  team("t5", 0, "2026-12-10T14:00:00+01:00", 0, 0, "2026-12-17T07:00:00+01:00"),
  ultra("uV", 85, "2026-12-16T01:00:00+01:00", 89, "2026-12-16T01:00:00+01:00"),
];

// Free seats as read that morning: t1 full (5 of 5).
const SEATS: Record<string, number> = {
  uM: 10,
  uA: 9,
  uF: 11,
  uG: 10,
  uJ: 11,
  uS: 4,
  t1: 0,
  t2: 5,
  t3: 5,
  t4: 5,
  t5: 3,
  uV: 2,
};

// What the server passes (reserveOf, server.ts) with the production
// settings: reserve Fable, otherModelUpTo 50, reserveShare 0.5,
// opusOverflowRoom 15.
function options(
  model: string,
  seats: Record<string, number>,
  more: Partial<ChoiceOptions> = {},
): ChoiceOptions {
  return {
    preferredModel: model,
    reserveModel: "Fable",
    reserveSpareUpTo: 50,
    reserveShare: 0.5,
    opusOverflowRoom: 15,
    noTeamTakes: () => false,
    freeSeats: (n) => seats[n] ?? 0,
    now: NOW,
    ...more,
  };
}

/** Every account chooseAccount would take, best first. */
function order(accounts: AccountUsage[], opts: ChoiceOptions): string[] {
  const out: string[] = [];
  let left = accounts;
  for (;;) {
    const c = chooseAccount(left, opts);
    if (c === null) return out;
    out.push(c.account);
    left = left.filter((a) => a.name !== c.account);
  }
}

describe("Fable: the Team seat that would lose weekly goes before the Ultras (2026-12-10)", () => {
  it("the read of 2026-12-10: t1 loses weekly at 12:00, the others do not", () => {
    const spends = read()
      .filter((a) => a.team === true && teamSpendsFirst(a, NOW))
      .map((a) => a.name);
    expect(spends).toEqual(["t1"]);
  });

  it("with one seat free on t1, a Fable turn goes there first; the rest keep their order", () => {
    expect(order(read(), options("Fable", { ...SEATS, t1: 1 }))).toEqual([
      "t1",
      "uG",
      "uV",
      "t2",
      "t4",
      "t3",
      "t5",
    ]);
  });

  it("t1 full, as it was: the order of 0.2.55 (uG, uV, then the Team seats)", () => {
    expect(order(read(), options("Fable", SEATS))).toEqual([
      "uG",
      "uV",
      "t2",
      "t4",
      "t3",
      "t5",
    ]);
  });

  it("without the clock: the order before (every Team seat after the Ultras)", () => {
    expect(
      order(read(), options("Fable", { ...SEATS, t1: 1 }, { now: undefined })),
    ).toEqual(["uG", "uV", "t1", "t2", "t4", "t3", "t5"]);
  });

  it("without a share: the 0.2.55 step already put t1 first, and still does", () => {
    expect(
      chooseAccount(
        read(),
        options("Fable", { ...SEATS, t1: 1 }, { reserveShare: undefined }),
      )?.account,
    ).toBe("t1");
  });

  it("a Team seat and an Ultra that reset the same day: the Team seat that loses weekly first", () => {
    const sameDay = "2026-12-10T12:00:00+01:00";
    const accounts = [
      ultra("u", 10, sameDay, 12, sameDay),
      team("t", 1, "2026-12-10T14:00:00+01:00", 77, 83, sameDay),
    ];
    expect(
      chooseAccount(accounts, options("Fable", { u: 5, t: 1 }))?.account,
    ).toBe("t");
  });

  it("t1 with its session at 75 % or more: last of all, as before", () => {
    const accounts = read().map((a) =>
      a.name === "t1" ? { ...a, session: win(75, NOW + 4 * HOUR) } : a,
    );
    expect(order(accounts, options("Fable", { ...SEATS, t1: 1 }))).toEqual([
      "uG",
      "uV",
      "t2",
      "t4",
      "t3",
      "t5",
      "t1",
    ]);
  });

  it("t1 blocked, or with Fable at 100 %: not a candidate", () => {
    const blocked = read().map((a) =>
      a.name === "t1" ? { ...a, blocked: true } : a,
    );
    expect(order(blocked, options("Fable", { ...SEATS, t1: 1 }))).toEqual([
      "uG",
      "uV",
      "t2",
      "t4",
      "t3",
      "t5",
    ]);
    const out = read().map((a) =>
      a.name === "t1"
        ? { ...a, models: { Fable: win(100, a.weekly.resetsAt) } }
        : a,
    );
    expect(order(out, options("Fable", { ...SEATS, t1: 1 }))).toEqual([
      "uG",
      "uV",
      "t2",
      "t4",
      "t3",
      "t5",
    ]);
  });

  it("Opus and Haiku keep their order", () => {
    expect(order(read(), options("Opus", { ...SEATS, t1: 1 }))).toEqual([
      "t1",
      "t2",
      "t4",
      "t3",
      "t5",
      "uM",
      "uF",
      "uJ",
      "uA",
    ]);
    expect(order(read(), options("Opus", SEATS))).toEqual([
      "t2",
      "t4",
      "t3",
      "t5",
      "uM",
      "uF",
      "uJ",
      "uA",
    ]);
    expect(order(read(), options("Haiku", { ...SEATS, t1: 1 }))).toEqual([
      "uM",
      "uA",
      "uF",
      "uJ",
      "t1",
      "t2",
      "t4",
      "t3",
      "t5",
    ]);
  });
});

describe("Fable with its seats full (B4): the Team seat that would lose weekly before an Ultra (2026-12-10)", () => {
  const full = (
    seats: Record<string, number>,
    more: Partial<PlacementInput> = {},
  ): PlacementInput => ({
    currentAccount: "uV",
    isNew: false,
    accounts: read(),
    preferredModel: "Fable",
    reserveModel: "Fable",
    reserveShare: 0.5,
    seatsFull: true,
    freeSeats: (n) => seats[n] ?? 0,
    now: NOW,
    ...more,
  });

  it("t1 with a seat: there, not uG", () => {
    expect(decidePlacement(full({ ...SEATS, uV: 0, t1: 1 }))).toEqual({
      kind: "move",
      account: "t1",
      why: "current-full",
    });
  });

  it("t1 full: uG, as before", () => {
    expect(decidePlacement(full({ ...SEATS, uV: 0 }))).toEqual({
      kind: "move",
      account: "uG",
      why: "current-full",
    });
  });

  it("a Team seat that does not lose weekly still comes after uG", () => {
    expect(decidePlacement(full({ ...SEATS, uV: 0, t1: 0, t2: 5 }))).toEqual({
      kind: "move",
      account: "uG",
      why: "current-full",
    });
  });

  it("two seats wanted, t1 with one and uG with two: t1", () => {
    const seats = { ...SEATS, uV: 0, t1: 1, uG: 2 };
    expect(decidePlacement(full(seats, { seatsWanted: 2 }))).toEqual({
      kind: "move",
      account: "t1",
      why: "current-full",
    });
  });

  it("seats for all only: uG, which has them (the server then asks again for one)", () => {
    const seats = { ...SEATS, uV: 0, t1: 1, uG: 2 };
    expect(
      decidePlacement(full(seats, { seatsWanted: 2, seatsWantedOnly: true })),
    ).toEqual({ kind: "move", account: "uG", why: "current-full" });
  });

  it("t1 with a read not fresh (stale): uG", () => {
    const seats = { ...SEATS, uV: 0, t1: 1 };
    const accounts = read().map((a) => (a.name === "t1" ? { ...a, stale: true as const } : a));
    expect(decidePlacement(full(seats, { accounts }))).toEqual({ kind: "move", account: "uG", why: "current-full" });
  });

  it("t1 saved for the user, uG not: uG", () => {
    const seats = { ...SEATS, uV: 0, t1: 1 };
    expect(
      decidePlacement(full(seats, { savedForUser: (n) => n === "t1" })),
    ).toEqual({ kind: "move", account: "uG", why: "current-full" });
  });
});

describe("teamSparesReserve: the cuts (2026-12-10)", () => {
  // Weekly 50, Fable 60: 50 − 0.5 × 40 = 30 points left for Opus, what it
  // spends in 30 / 10 × 7.5 h = 22.5 h.
  const CUT = 22.5 * HOUR;
  const seat = (resetIn: number, fableResetIn = resetIn): AccountUsage => ({
    name: "t",
    blocked: false,
    team: true,
    session: win(10, NOW + 2 * HOUR),
    weekly: win(50, NOW + resetIn),
    models: { Fable: win(60, NOW + fableResetIn) },
  });
  const roomy = ultra(
    "u",
    10,
    "2026-12-14T10:00:00+01:00",
    12,
    "2026-12-14T10:00:00+01:00",
  );
  const fable = options("Fable", { t: 1, u: 5 });

  it("(iv): in at exactly what Opus needs, out 1 ms further from the reset", () => {
    expect(chooseAccount([roomy, seat(CUT)], fable)?.account).toBe("t");
    expect(chooseAccount([roomy, seat(CUT + 1)], fable)?.account).toBe("u");
  });

  it("(iii): Fable resetting up to 2 s before the weekly is in, 1 ms more is out", () => {
    expect(RESET_JITTER_MS).toBe(2_000);
    expect(chooseAccount([roomy, seat(2 * HOUR, 2 * HOUR)], fable)?.account).toBe("t");
    // The provider reports the two a second apart (2026-12-10 read).
    expect(chooseAccount([roomy, seat(2 * HOUR, 2 * HOUR - 1_000)], fable)?.account).toBe("t");
    expect(chooseAccount([roomy, seat(2 * HOUR, 2 * HOUR - 2_000)], fable)?.account).toBe("t");
    expect(chooseAccount([roomy, seat(2 * HOUR, 2 * HOUR - 2_000 - 1)], fable)?.account).toBe("u");
  });

  it("REV-R3-001: weekly 99 % at 20 min, Fable 99 % resetting 10 min earlier: out", () => {
    // Before the fix (10 min of slack) it went to the Team: at Fable's reset
    // a new Fable window would spend the point of old weekly kept for Opus.
    const r3: AccountUsage = {
      name: "t",
      blocked: false,
      team: true,
      session: win(10, NOW + 2 * HOUR),
      weekly: win(99, NOW + 20 * 60 * 1_000),
      models: { Fable: win(99, NOW + 10 * 60 * 1_000) },
    };
    expect(teamSpendsFirst(r3, NOW)).toBe(true);
    expect(chooseAccount([roomy, r3], fable)?.account).toBe("u");
  });

  it("no Fable window on the Team seat: last, as before", () => {
    expect(
      chooseAccount([roomy, { ...seat(2 * HOUR), models: {} }], fable)?.account,
    ).toBe("u");
  });

  it("a read not fresh (stale): last, as before", () => {
    expect(chooseAccount([roomy, { ...seat(2 * HOUR), stale: true }], fable)?.account).toBe("u");
  });

  it("saved for the user (background work): after an Ultra that is not", () => {
    const saved = { ...fable, savedForUser: (n: string) => n === "t" };
    expect(chooseAccount([roomy, seat(2 * HOUR)], saved)?.account).toBe("u");
  });
});
