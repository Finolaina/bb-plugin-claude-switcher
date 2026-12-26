import { describe, expect, it } from "vitest";
import {
  listLog,
  logRows,
  type LogQuery,
  type LogRow,
} from "./bb-log-fixture.js";
import { accountAt, readTurn, type AccountOf } from "./corre.js";

const NOW = 1_000_000_000_000;
/** Each row a second after the one before. */
const at = (seq: number) => NOW + seq * 1_000;
const { identity, env, started, completed } = logRows(at);

/** The account a process ran on, by the reason of its variable; undefined: not one of the known. */
const accountOf: AccountOf = (entries) => {
  const own = entries.find((e) => e.name === "CLAUDE_CONFIG_DIR");
  if (own === undefined) return "main";
  return ["work", "spare"].find((name) => name === own.reason);
};
/** bb over `rows`, and what it was asked. */
function bb(rows: LogRow[]) {
  const asked: LogQuery[] = [];
  const list = async (args: LogQuery): Promise<unknown> => {
    asked.push(args);
    return listLog(rows, args);
  };
  return { list, asked };
}
type Seen = { turno: string; cuenta: string } | null;
const read = (rows: LogRow[], seen: Seen = null) =>
  readTurn(bb(rows).list, seen, accountOf);
const runs = (turno: string, seq: number, cuenta: string | null) => ({
  kind: "runs",
  turno,
  desde: at(seq),
  cuenta,
});

describe("readTurn: where a turn's process started, by bb's log", () => {
  it("is the environment that follows the last identity before the turn; with no variable, the default account", async () => {
    expect(
      await read([identity(1), env(2, "spare"), started(3, "t1")]),
    ).toEqual(runs("t1", 3, "spare"));
    expect(await read([identity(1), env(2, null), started(3, "t1")])).toEqual(
      runs("t1", 3, "main"),
    );
  });

  it("is the same one when bb noted it after the turn began", async () => {
    expect(
      await read([identity(1), started(2, "t1"), env(3, "spare")]),
    ).toEqual(runs("t1", 2, "spare"));
  });

  it("goes on for the later turns of the process, whatever a query in the middle says", async () => {
    const log = [
      identity(1),
      env(2, "spare"),
      started(3, "t1"),
      env(4, "work"),
      completed(5, "t1"),
      env(6, "work"),
      started(7, "t2"),
      env(8, "work"),
    ];
    expect(await read(log)).toEqual(runs("t2", 7, "spare"));
  });

  it("is not of a process newer than the turn, noted while it was read", async () => {
    const log = [
      identity(1),
      env(2, "spare"),
      started(3, "t1"),
      identity(4),
      env(5, "work"),
    ];
    expect(await read(log)).toEqual(runs("t1", 3, "spare"));
    // Nor is the newer one's taken for the missing one of its own.
    expect(
      await read([identity(1), started(2, "t1"), identity(3), env(4, "work")]),
    ).toEqual(runs("t1", 2, null));
  });

  it("is the identity's own: not another conversation's", async () => {
    expect(
      await read([
        identity(1, "p"),
        env(2, "work", "q"),
        env(3, "spare", "p"),
        started(4, "t1"),
      ]),
    ).toEqual(runs("t1", 4, "spare"));
  });

  it("is not told while its environment is missing, there was no process, or the account is none of ours", async () => {
    for (const log of [
      [identity(1), started(3, "t1")],
      [env(1, "spare"), started(3, "t1")],
      [started(3, "t1")],
      [identity(1), env(2, "a mano"), started(3, "t1")],
    ])
      expect(await read(log)).toEqual(runs("t1", 3, null));
  });

  it("tells a turn that ended, failed too (its process killed: SIGKILL)", async () => {
    const log = [identity(1), env(2, "spare"), started(3, "t1")];
    const killed: LogRow = {
      ...completed(4, "t1"),
      type: "provider/error",
      data: { detail: "Claude Code process terminated by signal SIGKILL" },
    };
    expect(await read([...log, killed, completed(5, "t1", "failed")])).toEqual({
      kind: "ended",
      turno: "t1",
      at: at(5),
    });
    // The error alone ends nothing.
    expect(await read([...log, killed])).toEqual(runs("t1", 3, "spare"));
  });

  it("asks nothing more of a turn already seen, and all of another one", async () => {
    const log = [identity(1), env(2, "spare"), started(3, "t1")];
    const same = bb(log);
    const seen = { turno: "t1", cuenta: "work" };
    expect(await readTurn(same.list, seen, accountOf)).toEqual(
      runs("t1", 3, "work"),
    );
    expect(same.asked).toHaveLength(1);
    const next = bb([...log, completed(4, "t1"), started(5, "t2")]);
    expect(await readTurn(next.list, seen, accountOf)).toEqual(
      runs("t2", 5, "spare"),
    );
    expect(next.asked).toHaveLength(2);
  });

  it("goes back at most two pages of 100 for the process's identity", async () => {
    /** The process, `queries` environments asked for meanwhile, and the turn. */
    const long = (queries: number) => [
      identity(1),
      env(2, "spare"),
      ...Array.from({ length: queries }, (_, i) => env(3 + i, "work")),
      started(9_000, "t1"),
    ];
    for (const [queries, reads, cuenta] of [
      [98, 2, "spare"],
      [99, 3, "spare"],
      [298, 4, "spare"],
      [299, 4, null],
    ] as const) {
      const log = bb(long(queries));
      expect(await readTurn(log.list, null, accountOf)).toEqual(
        runs("t1", 9_000, cuenta),
      );
      expect(log.asked).toHaveLength(reads);
    }
  });

  it("does not know what it could not read, and keeps the turn it did", async () => {
    const down = async () => {
      throw new Error("HTTP 503");
    };
    expect(await readTurn(down, null, accountOf)).toEqual({
      kind: "unread",
      why: "HTTP 503",
    });
    expect(await read([])).toMatchObject({ kind: "unread" });
    const log = bb([identity(1), env(2, "spare"), started(3, "t1")]);
    const half = async (args: LogQuery) =>
      args.types?.includes("thread/identity") === true
        ? down()
        : log.list(args);
    expect(await readTurn(half, null, accountOf)).toEqual({
      ...runs("t1", 3, null),
      why: "HTTP 503",
    });
  });

  it.each<[string, (row: LogRow) => unknown]>([
    ["not a list", (row) => ({ events: [row] })],
    ["no turn id", (row) => [{ ...row, scope: { kind: "thread" } }]],
    ["no seq", (row) => [{ ...row, seq: undefined }]],
    ["no time", (row) => [{ ...row, createdAt: "2026-12-26" }]],
    ["another type", (row) => [{ ...row, type: "turn/resumed" }]],
    ["more than asked", (row) => [row, row]],
    [
      "a turn of a tool call, not the thread's",
      (row) => [{ ...row, data: { ...row.data, parentToolCallId: "c1" } }],
    ],
  ])("refuses an answer of another shape: %s", async (_what, shape) => {
    const got = await readTurn(
      async () => shape(started(3, "t1")),
      { turno: "t1", cuenta: "spare" },
      accountOf,
    );
    expect(got).toMatchObject({ kind: "unread" });
  });

  it("refuses an end with a status it does not know", async () => {
    expect(await read([completed(3, "t1", "paused")])).toMatchObject({
      kind: "unread",
    });
  });

  it.each<[string, Record<string, unknown>]>([
    ["no entries", { entries: undefined }],
    ["entries not a list", { entries: { CLAUDE_CONFIG_DIR: "spare" } }],
    [
      "a reason that is no text",
      { entries: [{ name: "CLAUDE_CONFIG_DIR", reason: 3 }] },
    ],
    ["no conversation", { providerThreadId: undefined }],
  ])(
    "never takes an environment of another shape for the default account's: %s",
    async (_what, data) => {
      const odd = env(2, "spare");
      const log = [
        identity(1),
        { ...odd, data: { ...odd.data, ...data } },
        started(3, "t1"),
      ];
      expect(await read(log)).toMatchObject(runs("t1", 3, null));
    },
  );
});

describe("accountAt: any turn, open or closed", () => {
  it("is that turn's own process, whatever ran since", async () => {
    const log = [
      identity(1),
      env(2, "spare"),
      started(3, "t1"),
      completed(4, "t1", "failed"),
      identity(5),
      env(6, "work"),
      started(7, "t2"),
    ];
    expect(await accountAt(bb(log).list, 3, accountOf)).toBe("spare");
    expect(await accountAt(bb(log).list, 7, accountOf)).toBe("work");
  });
});
