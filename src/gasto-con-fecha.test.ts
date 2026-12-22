// Aitor 2026-12-22: «tenemos que gastar en tres días mucho», «quiero que haya
// más hilos … sobre todo en las cuentas Ultra». Until `spendUntil`, Opus and
// Sonnet also run on an Ultra with room beyond what Fable needs, and go first
// where the most weekly is lost soonest. Off, the order is 0.2.56's.
import { describe, expect, it } from "vitest";
import {
  chooseAccount,
  parseSpendUntil,
  type AccountUsage,
  type ChoiceOptions,
  type UsageWindow,
} from "./policy.js";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-22T10:16:00+01:00");
const UNTIL = Date.parse("2026-12-25T12:00:00+01:00");
const win = (usedPercent: number, hours: number): UsageWindow => ({
  usedPercent,
  resetsAt: NOW + hours * HOUR,
});
const ultra = (
  name: string,
  weekly: number,
  fable: number,
  hours = 100,
  more: Partial<AccountUsage> = {},
): AccountUsage => ({
  name,
  blocked: false,
  session: { usedPercent: 0, resetsAt: null, absent: true },
  weekly: win(weekly, hours),
  models: { Fable: win(fable, hours) },
  ...more,
});
const team = (
  name: string,
  session: number,
  weekly: number,
  hours = 150,
  more: Partial<AccountUsage> = {},
): AccountUsage => ({
  name,
  blocked: false,
  team: true,
  session: win(session, 3),
  weekly: win(weekly, hours),
  models: { Fable: win(5, hours) },
  ...more,
});
const spend = { until: UNTIL, room: 15, at: NOW };
const opus = (more: Partial<ChoiceOptions> = {}): ChoiceOptions => ({
  preferredModel: "Opus",
  reserveModel: "Fable",
  reserveShare: 0.5,
  opusOverflowRoom: 15,
  // A Team seat may take the turn: only the date opens an Ultra.
  noTeamTakes: () => false,
  now: NOW,
  spend,
  ...more,
});
/** Every account the policy would choose, best first. */
function order(accounts: AccountUsage[], options: ChoiceOptions): string[] {
  const out: string[] = [];
  let left = accounts;
  for (;;) {
    const next = chooseAccount(left, options)?.account;
    if (next === undefined) return out;
    out.push(next);
    left = left.filter((a) => a.name !== next);
  }
}

describe("with `spendUntil` ahead, Opus and Sonnet spend the Ultras too (2026-12-22)", () => {
  it("cut: an Ultra at room 15 takes Opus with a Team seat free, at 14.9 it does not", () => {
    // (100 - 80) - 0.5 * (100 - 90) = 15; one tenth more of weekly, 14.9.
    expect(order([ultra("u", 80, 90)], opus())).toEqual(["u"]);
    expect(order([ultra("u", 80.1, 90)], opus())).toEqual([]);
    expect(
      order([ultra("u", 80, 90)], opus({ preferredModel: "Sonnet" })),
    ).toEqual(["u"]);
  });

  it("cut: open 1 ms before the date, closed at the date", () => {
    const at = (t: number) => opus({ spend: { ...spend, at: t } });
    expect(order([ultra("u", 10, 10, 200)], at(UNTIL - 1))).toEqual(["u"]);
    expect(order([ultra("u", 10, 10, 200)], at(UNTIL))).toEqual([]);
  });

  it("opusOverflowRoom 100 closes it whatever the date", () => {
    // Fable spent, resetting before the weekly: room 100, not the 0.2.47 case.
    const whole = ultra("u", 0, 100, 100, { weekly: win(0, 120) });
    expect(order([whole], opus())).toEqual(["u"]);
    expect(order([whole], opus({ spend: { ...spend, room: 100 } }))).toEqual(
      [],
    );
  });

  it("the way out of a turn held too long does not lower the room (GASTO-001)", () => {
    // Room -5 with a Team seat free: held off, as without the date.
    expect(
      order([ultra("u", 90, 70)], opus({ opusOverflowRoom: -Infinity })),
    ).toEqual([]);
  });

  it("first where the most is lost soonest, an Ultra or a Team seat", () => {
    // Points of an Ultra per hour: soon 48/50 = 0.96; seat 100*0.58/100 =
    // 0.58; late 48/140 = 0.34.
    expect(
      order(
        [
          ultra("late", 2, 0, 140),
          team("seat", 0, 0, 100),
          ultra("soon", 2, 0, 50),
        ],
        opus(),
      ),
    ).toEqual(["soon", "seat", "late"]);
  });

  it("a point of a Team seat weighs 0.58 of an Ultra's", () => {
    // Ultra: room 50 in 100 h. Team: 86 left weigh 49.9, 87 left 50.5.
    expect(
      order([ultra("u", 0, 0, 100), team("t", 0, 14, 100)], opus()),
    ).toEqual(["u", "t"]);
    expect(
      order([ultra("u", 0, 0, 100), team("t", 0, 13, 100)], opus()),
    ).toEqual(["t", "u"]);
  });

  it("an Ultra out of Fable until its weekly resets counts all it has left, no longer behind the Team seats", () => {
    const spent = ultra("spent", 75, 100, 14);
    expect(order([team("t", 0, 0, 150), spent], opus())).toEqual([
      "spent",
      "t",
    ]);
    expect(
      order([team("t", 0, 0, 150), spent], opus({ spend: undefined })),
    ).toEqual(["t", "spent"]);
    // At room 2 it is still open: 2 left in 14 h (0.14) after 0.39 of the seat.
    expect(
      order([ultra("last", 98, 100, 14), team("t", 0, 0, 150)], opus()),
    ).toEqual(["t", "last"]);
  });

  it("an Ultra out of Fable below the room still takes its place by rate", () => {
    // 10 left, under the room of 15, in 5 h: 2 an hour against 0.39.
    expect(
      order([team("t", 0, 0, 150), ultra("spent", 90, 100, 5)], opus()),
    ).toEqual(["spent", "t"]);
  });

  it("cut: a Team seat at 75 % of its session goes last, at 74 % its rate decides", () => {
    const u = ultra("u", 60, 60, 140);
    expect(order([team("t", 74, 0, 50), u], opus())).toEqual(["t", "u"]);
    expect(order([team("t", 75, 0, 50), u], opus())).toEqual(["u", "t"]);
  });

  it("a read not fresh opens no Ultra and gives a Team seat no rate (GASTO-007)", () => {
    expect(order([ultra("u", 0, 0, 100, { stale: true })], opus())).toEqual([]);
    expect(
      order(
        [team("a", 0, 0, 50, { stale: true }), team("b", 0, 50, 150)],
        opus(),
      ),
    ).toEqual(["b", "a"]);
  });

  it("without a date, and for Fable or Haiku with one, the order is the one before", () => {
    const all = [
      ultra("soon", 2, 0, 50),
      ultra("late", 2, 0, 140),
      ultra("spent", 75, 100, 14),
      team("seat", 0, 0, 100),
      team("busy", 80, 30, 60),
    ];
    expect(order(all, opus({ spend: undefined }))).toEqual([
      "seat",
      "busy",
      "spent",
    ]);
    for (const model of ["Fable", "Haiku"])
      expect(order(all, opus({ preferredModel: model }))).toEqual(
        order(all, opus({ preferredModel: model, spend: undefined })),
      );
  });

  it("with Opus preferred, a Fable turn keeps its order (GASTO-006)", () => {
    const u = ultra("u", 0, 0, 100, { models: { Opus: win(0, 100) } });
    expect(
      order([u], opus({ preferredModel: "Fable", reserveModel: "Opus" })),
    ).toEqual([]);
  });

  it("a day that does not exist is no date (GASTO-015)", () => {
    const at = (day: string) => parseSpendUntil(`${day}T12:00:00+01:00`);
    expect(at("2026-12-25")).toBe(UNTIL);
    for (const day of ["2027-02-29", "2028-02-30", "2027-04-31", "2027-13-01", "2027-01-00"])
      expect([day, at(day)]).toEqual([day, null]);
    for (const day of ["2028-02-29", "2027-04-30", "2027-01-31"])
      expect([day, at(day)]).not.toEqual([day, null]);
  });

  it("an account out of quota or without a free seat stays out", () => {
    expect(order([team("t", 0, 100), ultra("u", 100, 100)], opus())).toEqual(
      [],
    );
    expect(order([ultra("full", 0, 0)], opus({ freeSeats: () => 0 }))).toEqual(
      [],
    );
  });
});
