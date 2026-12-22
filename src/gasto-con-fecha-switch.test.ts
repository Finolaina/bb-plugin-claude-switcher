// `spendUntil` (Aitor 2026-12-22) through the decisions: before a turn, after
// a failure, ahead of the limit, while a turn waits and for the advice to
// switch to Opus. The order itself: src/gasto-con-fecha.test.ts.
import { describe, expect, it } from "vitest";
import { makeTurnFailedEvent } from "@get-bb/plugin-sdk/testing";
import type { AccountUsage, UsageWindow } from "./policy.js";
import {
  decideAhead,
  decidePlacement,
  decideSwitch,
  opusInstead,
  placedOn,
  reserveWait,
  type PlacementInput,
} from "./switch.js";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-22T10:16:00+01:00");
const win = (usedPercent: number, hours: number): UsageWindow => ({
  usedPercent,
  resetsAt: NOW + hours * HOUR,
});
const ultra = (
  name: string,
  weekly: number,
  fable: number,
  hours = 100,
): AccountUsage => ({
  name,
  blocked: false,
  session: { usedPercent: 0, resetsAt: null, absent: true },
  weekly: win(weekly, hours),
  models: { Fable: win(fable, hours) },
});
const team = (
  name: string,
  session: number,
  weekly: number,
  sessionHours = 3,
): AccountUsage => ({
  name,
  blocked: false,
  team: true,
  session: win(session, sessionHours),
  weekly: win(weekly, 150),
  models: { Fable: win(5, 150) },
});
const spendTill = (hours: number) => ({
  until: NOW + hours * HOUR,
  room: 15,
  at: NOW,
});
const rules = {
  reserveModel: "Fable",
  reserveShare: 0.5,
  opusOverflowRoom: 15,
  now: NOW,
};
const place = (more: Partial<PlacementInput>): PlacementInput => ({
  ...rules,
  currentAccount: "u",
  isNew: false,
  accounts: [ultra("u", 10, 10), team("t", 0, 10)],
  preferredModel: "Opus",
  noTeamTakes: () => false,
  spend: spendTill(74),
  ...more,
});

describe("before a turn", () => {
  it("an Opus turn on an Ultra with room stays there; without the date it goes to the Team seat", () => {
    expect(decidePlacement(place({}))).toEqual({ kind: "keep" });
    expect(decidePlacement(place({ spend: undefined }))).toEqual({
      kind: "move",
      account: "t",
      why: "current-reserved",
    });
  });

  it("the date past, it goes back to the Team seat by itself", () => {
    expect(decidePlacement(place({ spend: spendTill(0) }))).toMatchObject({
      kind: "move",
      account: "t",
    });
  });

  it("from a Team seat out of quota it goes to the Ultra that loses the most soonest, not to another Team seat", () => {
    const accounts = [
      team("out", 100, 50),
      team("t", 0, 10),
      ultra("late", 10, 10, 140),
      ultra("soon", 10, 10, 60),
    ];
    expect(
      decidePlacement(place({ currentAccount: "out", accounts })),
    ).toMatchObject({ account: "soon" });
    expect(
      decidePlacement(
        place({ currentAccount: "out", accounts, spend: undefined }),
      ),
    ).toMatchObject({ account: "t" });
  });

  it("with the seats of its account full, the Ultra is a target too", () => {
    const accounts = [
      team("full", 0, 10),
      team("t", 0, 60),
      ultra("u", 10, 10, 60),
    ];
    const input = place({
      currentAccount: "full",
      accounts,
      seatsFull: true,
      freeSeats: () => 1,
    });
    expect(decidePlacement(input)).toMatchObject({
      account: "u",
      why: "current-full",
    });
    expect(decidePlacement({ ...input, spend: undefined })).toMatchObject({
      account: "t",
    });
  });

  it("placedOn names the Ultra the turn stays on (GASTO-005)", () => {
    expect(placedOn(place({}))).toBe("u");
  });
});

describe("a wait past the date finds the Ultra reserved again (GASTO-003)", () => {
  // The Ultra's mark ends in 4 h, the Team seat's session in 5 h.
  const accounts = [
    team("out", 100, 50, 6),
    team("t", 100, 10, 5),
    ultra("u", 10, 10),
  ];
  const limitedUntil = (name: string) => (name === "u" ? NOW + 4 * HOUR : null);

  it("while a turn waits before it starts", () => {
    const wait = (hours: number) =>
      reserveWait(
        place({
          currentAccount: "out",
          accounts,
          limitedUntil,
          spend: spendTill(hours),
        }),
      )?.account;
    expect(wait(74)).toBe("u");
    expect(wait(1)).toBe("t");
  });

  it("after a failure", () => {
    const sentTo = (hours: number) =>
      decideSwitch({
        ...rules,
        failure: makeTurnFailedEvent({
          threadId: "thr-1",
          requestId: "creq_1",
          errorInfo: { category: "rate-limit", providerCode: "usage_limit_reached", httpStatusCode: 429 },
          rateLimits: {
            providerId: "claude-code",
            status: "blocked",
            kind: "subscription-window",
            overageReason: null,
            overageStatus: null,
            reachedReason: null,
            windows: [{ providerKey: "primary", label: "Current session", status: "blocked", resetsAtMs: NOW + 6 * HOUR }],
          },
        }),
        currentAccount: "out",
        accounts,
        preferredModel: "Opus",
        noTeamTakes: () => false,
        limitedUntil,
        maximumWaitMs: null,
        random: 0,
        spend: spendTill(hours),
      });
    expect(sentTo(74)).toMatchObject({ kind: "wait", account: "u" });
    expect(sentTo(1)).toMatchObject({ kind: "wait", account: "t" });
  });
});

describe("ahead of the limit", () => {
  it("an Opus project leaves its Team seat for the Ultra that loses the most soonest", () => {
    const input = {
      ...rules,
      currentAccount: "near",
      accounts: [team("near", 0, 96), team("t", 0, 10), ultra("u", 10, 10, 60)],
      preferredModel: "Opus",
      noTeamTakes: () => false,
      threshold: 95,
    };
    expect(decideAhead({ ...input, spend: spendTill(74) })).toMatchObject({
      kind: "move",
      account: "u",
    });
    expect(decideAhead(input)).toMatchObject({ kind: "move", account: "t" });
  });
});

describe("the advice to switch to Opus", () => {
  it("names the Ultra the Opus turn would stay on (GASTO-005)", () => {
    // Out of Fable, its window resets before the weekly: only the date opens it.
    const u: AccountUsage = {
      ...ultra("u", 10, 100),
      models: { Fable: win(100, 50) },
    };
    const accounts = [
      u,
      { ...team("t", 0, 10), models: { Fable: win(100, 150) } },
    ];
    const { currentAccount: _, ...placement } = place({ accounts });
    expect(
      opusInstead(
        { kind: "decline", reason: "no-account-usable" },
        {
          ...rules,
          currentAccount: "u",
          failedAccount: null,
          accounts,
          preferredModel: "Fable",
          stuck: true,
        },
        [],
        placement,
      ),
    ).toBe("u");
  });
});
