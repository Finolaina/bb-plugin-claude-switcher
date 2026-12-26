import { describe, expect, it } from "vitest";
import {
  listLog,
  logRows,
  type LogQuery,
  type LogRow,
} from "./bb-log-fixture.js";
import {
  accountAt,
  Corre,
  readTurn,
  type AccountOf,
  type Reserva,
} from "./corre.js";

const NOW = 1_000_000_000_000;
const MIN = 60_000;
/** Each row a second after the one before. */
const at = (seq: number) => NOW + seq * 1_000;
const { identity, env, started, completed } = logRows(at, "a");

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
/** A variable of a process as bb notes it. */
const VARIABLE = { name: "GIT_CONFIG_COUNT", source: { core: "machine-git" }, value: "valor-de-prueba" };
type Seen = { turno: string; cuenta: string } | null;
const read = (rows: LogRow[], seen: Seen = null) =>
  readTurn(bb(rows).list, "a", seen, accountOf);
const runs = (turno: string, seq: number, cuenta: string | null) => ({
  kind: "runs",
  turno,
  seq,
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

  it("is of the conversation the turn began in: another's process is not its own", async () => {
    expect(
      await read([identity(1, "p"), env(2, "work", "p"), started(3, "t1", "q")]),
    ).toEqual(runs("t1", 3, null));
    expect(
      await read([
        identity(1, "p"),
        env(2, "work", "p"),
        identity(3, "q"),
        env(4, "spare", "q"),
        started(5, "t1", "q"),
      ]),
    ).toEqual(runs("t1", 5, "spare"));
  });

  it("is never read in another thread's rows", async () => {
    const other = logRows(at, "b");
    expect(
      await read([other.identity(1), other.env(2, "work"), other.started(3, "t1")]),
    ).toMatchObject({ kind: "unread", why: expect.stringContaining("threadId") });
    expect(
      await read([other.identity(1), other.env(2, "work"), started(3, "t1")]),
    ).toEqual({
      ...runs("t1", 3, null),
      why: expect.stringContaining("threadId"),
    });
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
      seq: 3,
      at: at(5),
    });
    // The error alone ends nothing.
    expect(await read([...log, killed])).toEqual(runs("t1", 3, "spare"));
  });

  it("goes by the last turn that began: bb can note the end of the one before late, behind that beginning", async () => {
    const log = [identity(1), env(2, "spare"), started(3, "t1"), started(4, "t2")];
    expect(await read([...log, completed(5, "t1")])).toEqual(
      runs("t2", 4, "spare"),
    );
    expect(
      await read([...log, completed(5, "t2"), completed(6, "t1")]),
    ).toMatchObject({ kind: "ended", turno: "t2" });
    // An end with no beginning in sight proves nothing.
    expect(await read([completed(5, "t1")])).toMatchObject({ kind: "unread" });
  });

  it("asks nothing more of a turn already seen, and all of another one", async () => {
    const log = [identity(1), env(2, "spare"), started(3, "t1")];
    const same = bb(log);
    const seen = { turno: "t1", cuenta: "work" };
    expect(await readTurn(same.list, "a", seen, accountOf)).toEqual(
      runs("t1", 3, "work"),
    );
    expect(same.asked).toHaveLength(1);
    const next = bb([...log, completed(4, "t1"), started(5, "t2")]);
    expect(await readTurn(next.list, "a", seen, accountOf)).toEqual(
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
      expect(await readTurn(log.list, "a", null, accountOf)).toEqual(
        runs("t1", 9_000, cuenta),
      );
      expect(log.asked).toHaveLength(reads);
    }
  });

  it("asks for no older page of a log that has none", async () => {
    const log = bb([env(2, "spare"), started(3, "t1")]);
    await readTurn(log.list, "a", null, accountOf);
    expect(log.asked).toHaveLength(2);
  });

  it("does not know what it could not read, and keeps the turn it did", async () => {
    const down = async () => {
      throw new Error("HTTP 503");
    };
    expect(await readTurn(down, "a", null, accountOf)).toEqual({
      kind: "unread",
      why: "HTTP 503",
    });
    expect(await read([])).toMatchObject({ kind: "unread" });
    const log = bb([identity(1), env(2, "spare"), started(3, "t1")]);
    const half = async (args: LogQuery) =>
      args.types?.includes("thread/identity") === true
        ? down()
        : log.list(args);
    expect(await readTurn(half, "a", null, accountOf)).toEqual({
      ...runs("t1", 3, null),
      why: "HTTP 503",
    });
  });

  it.each<[string, (row: LogRow) => unknown]>([
    ["not a list", (row) => ({ events: [row] })],
    ["no turn id", (row) => [{ ...row, scope: { kind: "thread" } }]],
    ["no seq", (row) => [{ ...row, seq: undefined }]],
    ["no time", (row) => [{ ...row, createdAt: "2026-12-26" }]],
    ["a time no date tells", (row) => [{ ...row, createdAt: 1e20 }]],
    ["a time no local date tells", (row) => [{ ...row, createdAt: 8.64e15 }]],
    ["a time before 1970", (row) => [{ ...row, createdAt: -1 }]],
    ["another type", (row) => [{ ...row, type: "turn/resumed" }]],
    [
      "no conversation",
      (row) => [{ ...row, data: { ...row.data, providerThreadId: undefined } }],
    ],
    ["no thread", (row) => [{ ...row, threadId: undefined }]],
    ["more than asked", (row) => Array.from({ length: 11 }, () => row)],
    [
      "a turn of a tool call, not the thread's",
      (row) => [{ ...row, data: { ...row.data, parentToolCallId: "c1" } }],
    ],
  ])("refuses an answer of another shape: %s", async (_what, shape) => {
    const got = await readTurn(
      async () => shape(started(3, "t1")),
      "a",
      { turno: "t1", cuenta: "spare" },
      accountOf,
    );
    expect(got).toMatchObject({ kind: "unread" });
  });

  it("refuses an end with a status it does not know", async () => {
    expect(
      await read([started(2, "t1"), completed(3, "t1", "paused")]),
    ).toMatchObject({ kind: "unread", why: expect.stringContaining("status") });
  });

  it.each<[string, Record<string, unknown>]>([
    ["no entries", { entries: undefined }],
    ["entries not a list", { entries: { CLAUDE_CONFIG_DIR: "spare" } }],
    [
      "a reason that is no text",
      { entries: [{ ...VARIABLE, name: "CLAUDE_CONFIG_DIR", reason: 3 }] },
    ],
    ["an entry with no name", { entries: [{ ...VARIABLE, name: undefined }] }],
    ["an entry with no source", { entries: [{ ...VARIABLE, source: undefined }] }],
    ["an entry with no value", { entries: [{ ...VARIABLE, value: undefined }] }],
    ["an entry with an empty value", { entries: [{ ...VARIABLE, value: null }] }],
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
      const told = await read(log);
      expect(told).toEqual({ ...runs("t1", 3, null), why: expect.any(String) });
      // No value of a variable goes out in the refusal.
      expect(JSON.stringify(told)).not.toContain(VARIABLE.value);
    },
  );

  it.each([
    ["no scope", undefined],
    ["a turn's scope", { kind: "turn", turnId: "t1" }],
  ])("nor a process's row with %s", async (_what, scope) => {
    for (const log of [
      [identity(1), { ...env(2, null), scope }, started(3, "t1")],
      [{ ...identity(1), scope }, env(2, null), started(3, "t1")],
    ])
      expect(await read(log)).toEqual({ ...runs("t1", 3, null), why: expect.stringContaining("scope") });
  });

  it("takes a source and a value as text or as an object, the two bb gives", async () => {
    const odd = env(2, null);
    for (const source of ["env", { core: "x" }])
      for (const value of ["1", { masked: true }]) {
        const entries = [{ name: "GIT_CONFIG_COUNT", source, value }];
        const log = [identity(1), { ...odd, data: { ...odd.data, entries } }, started(3, "t1")];
        expect(await read(log)).toEqual(runs("t1", 3, "main"));
      }
  });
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
    const of = (seq: number) =>
      accountAt(bb(log).list, "a", { seq, providerThreadId: "p" }, accountOf);
    expect(await of(3)).toBe("spare");
    expect(await of(7)).toBe("work");
  });
});

describe("Corre: hilo → { turno, cuenta, estado, desde }", () => {
  /** Every thread's log, bb down or not, and the table over it, as the refresh uses it. */
  function world(logs: Record<string, LogRow[]> = {}) {
    const corre = new Corre();
    const w = {
      corre,
      logs,
      now: NOW,
      down: false,
      /** The seats reserved now. */
      held: [] as Reserva[],
      /** What the refresh reads, not applied yet. */
      reads: () =>
        Promise.all(
          corre.asked(w.held).map(async (ask) => ({
            ...ask,
            read: await readTurn(
              async (args) => {
                if (w.down) throw new Error("HTTP 503");
                return listLog(w.logs[ask.hilo] ?? [], args);
              },
              ask.hilo,
              ask.seen,
              accountOf,
            ),
          })),
        ),
      pass: async () => corre.apply(await w.reads(), w.now, w.held),
      /** One line per thread; the project's account is work. */
      table: () =>
        corre
          .table(w.now, () => "work", w.held)
          .map((t) => `${t.hilo} ${t.turno} ${t.cuenta} ${t.estado}`),
      begins: (hilo: string, reservada: string | null = null) =>
        corre.begins(hilo, "proj-1", reservada, w.now),
    };
    return w;
  }
  const onAccount = (hilo: string, account: string) => {
    const log = logRows(at, hilo);
    return [log.identity(1), log.env(2, account), log.started(3, "t1")];
  };
  const onSpare = onAccount("a", "spare");

  it("a turn that began is not checked, on the seat it had or its project's, till the log says where it runs", async () => {
    const w = world({ a: onSpare });
    w.begins("a", "main");
    w.begins("b");
    expect(w.table()).toEqual([
      "a null main sin comprobar",
      "b null work sin comprobar",
    ]);
    await w.pass();
    expect(w.table()).toEqual([
      "a t1 spare visto",
      "b null work sin comprobar",
    ]);
    // As old as its turn, not as its read.
    expect(w.corre.table(w.now, () => null, [])[0]).toMatchObject({
      desde: at(3),
    });
  });

  it("a reservation is told from what is seen, and gives way to it", async () => {
    const w = world({ a: onSpare });
    const held = [
      { threadId: "a", account: "main", at: NOW },
      { threadId: "b", account: "main", at: NOW + 1 },
    ];
    w.begins("a");
    await w.pass();
    expect(w.corre.table(w.now, () => null, held)).toEqual([
      {
        hilo: "a",
        turno: "t1",
        cuenta: "spare",
        estado: "visto",
        desde: at(3),
      },
      {
        hilo: "b",
        turno: null,
        cuenta: "main",
        estado: "reservado",
        desde: NOW + 1,
      },
    ]);
  });

  const reserve = (threadId: string, account: string, when: number): Reserva => ({
    threadId,
    account,
    at: when,
    proyecto: "proj-1",
    plaza: {},
  });

  it("a reservation whose turn began by the log, its announcement lost, is that turn: it stays as the reservation goes, till its end", async () => {
    const w = world({ a: onSpare });
    w.held = [reserve("a", "main", NOW)];
    expect(w.table()).toEqual(["a null main reservado"]);
    await w.pass();
    expect(w.table()).toEqual(["a t1 spare visto"]);
    w.held = [];
    await w.pass();
    expect(w.table()).toEqual(["a t1 spare visto"]);
    // Announced at last: the same one.
    w.begins("a");
    expect(w.table()).toEqual(["a t1 spare visto"]);
    w.logs.a = [...onSpare, completed(4, "t1")];
    await w.pass();
    expect(w.table()).toEqual([]);
    expect(w.corre.endedTurn("a")).toBe("t1");
  });

  it("... a turn as any other: the one before is no longer told as ended, and it is the last one known", async () => {
    const w = world({ a: [...onSpare, completed(4, "t1")] });
    w.begins("a");
    await w.pass();
    expect(w.corre.endedTurn("a")).toBe("t1");
    w.held = [reserve("a", "main", at(5))];
    w.logs.a = [...w.logs.a!, started(6, "t2")];
    await w.pass();
    expect(w.table()).toEqual(["a t2 spare visto"]);
    expect(w.corre.endedTurn("a")).toBeUndefined();
    // Read once, as a row; not again for its reservation.
    expect(w.corre.asked(w.held)).toHaveLength(1);
    // Its end, noted late, is not the end of the next.
    w.corre.ends("a");
    w.held = [];
    w.begins("a");
    w.logs.a = [...w.logs.a, completed(7, "t2")];
    await w.pass();
    expect(w.table()).toEqual(["a null work sin comprobar"]);
  });

  it("... and with its account not told, on the reserved one for its ten minutes", async () => {
    const w = world({ a: [identity(1), started(3, "t1")] });
    w.held = [reserve("a", "main", NOW)];
    await w.pass();
    w.held = [];
    w.now += 10 * MIN - 1;
    // Announced or not.
    w.begins("a");
    expect(w.table()).toEqual(["a t1 main sin comprobar"]);
    w.now += 1;
    expect(w.table()).toEqual(["a t1 null sin plaza"]);
    w.logs.a = onSpare;
    await w.pass();
    expect(w.table()).toEqual(["a t1 spare visto"]);
  });

  it.each<[string, (w: ReturnType<typeof world>) => Promise<void> | void]>([
    ["began before it was reserved", (w) => {
      w.held = [reserve("a", "main", at(4))];
    }],
    ["is the last one known of the thread", async (w) => {
      w.begins("a");
      await w.pass();
      w.corre.ends("a");
    }],
    ["ended already", (w) => {
      w.logs.a = [...onSpare, completed(4, "t1")];
    }],
    ["was not read", (w) => {
      w.down = true;
    }],
  ])("a reservation stays one while the last turn in the log %s", async (_what, before) => {
    const w = world({ a: onSpare });
    w.held = [reserve("a", "main", NOW)];
    await before(w);
    for (let i = 0; i < 3; i += 1) await w.pass();
    expect(w.table()).toEqual(["a null main reservado"]);
    w.held = [];
    expect(w.table()).toEqual([]);
  });

  it.each<[string, (w: ReturnType<typeof world>) => void, string[]]>([
    ["another took its place", (w) => {
      w.held = [reserve("a", "main", NOW)];
    }, ["a null main reservado"]],
    ["it was let go", (w) => {
      w.held = [];
    }, []],
    ["its turn was announced", (w) => {
      w.held = [];
      w.begins("a", "main");
    }, ["a null main sin comprobar"]],
  ])("what was read for a reservation says nothing once %s", async (_what, meanwhile, then) => {
    const w = world({ a: onSpare });
    w.held = [reserve("a", "main", NOW)];
    const reads = await w.reads();
    expect(reads).toMatchObject([{ hilo: "a", read: { kind: "runs", turno: "t1" } }]);
    meanwhile(w);
    w.corre.apply(reads, w.now, w.held);
    expect(w.table()).toEqual(then);
  });

  it("what was seen stays through any time without a read, till the turn is another", async () => {
    const w = world({ a: onSpare });
    w.begins("a");
    await w.pass();
    w.down = true;
    for (let i = 0; i < 5; i += 1) {
      w.now += 30 * MIN;
      await w.pass();
      expect(w.table()).toEqual(["a t1 spare visto"]);
    }
    // Another turn, its process not told: never seen, with its own time.
    w.down = false;
    w.logs.a = [...onSpare, completed(4, "t1"), identity(5), started(6, "t2")];
    await w.pass();
    expect(w.table()).toEqual(["a t2 work sin comprobar"]);
    w.now += 10 * MIN - 1;
    await w.pass();
    expect(w.table()).toEqual(["a t2 work sin comprobar"]);
    w.now += 1;
    expect(w.table()).toEqual(["a t2 null sin plaza"]);
  });

  it("not read, it counts for 10 min from the first failed read, which the next ones do not renew", async () => {
    const w = world({ a: onSpare });
    w.down = true;
    w.begins("a", "main");
    // Not asked about yet: nothing failed.
    w.now += 20 * MIN;
    expect(w.table()).toEqual(["a null main sin comprobar"]);
    for (let i = 0; i < 5; i += 1) {
      await w.pass();
      expect(w.table()).toEqual(["a null main sin comprobar"]);
      w.now += 2 * MIN;
    }
    expect(w.table()).toEqual(["a null null sin plaza"]);
    // Half read, its turn known: the same time goes on.
    w.down = false;
    w.logs.a = [identity(1), started(3, "t1")];
    await w.pass();
    expect(w.table()).toEqual(["a t1 null sin plaza"]);
    // Back at last: where it runs, as old as its turn.
    w.logs.a = onSpare;
    await w.pass();
    expect(w.corre.table(w.now, () => "work", [])).toEqual([
      {
        hilo: "a",
        turno: "t1",
        cuenta: "spare",
        estado: "visto",
        desde: at(3),
      },
    ]);
  });

  it("another turn never seen has neither the seat nor the time of the one before", async () => {
    const w = world({ a: [identity(1), started(3, "t1")] });
    w.begins("a", "main");
    await w.pass();
    expect(w.table()).toEqual(["a t1 main sin comprobar"]);
    w.now += 9 * MIN;
    w.logs.a = [
      ...w.logs.a!,
      completed(4, "t1"),
      identity(5),
      started(6, "t2"),
    ];
    await w.pass();
    w.now += 9 * MIN;
    expect(w.table()).toEqual(["a t2 work sin comprobar"]);
  });

  it("a turn seen that ended in the instant it began goes too", async () => {
    const w = world({ a: onSpare });
    w.begins("a");
    await w.pass();
    w.logs.a = [...onSpare, { ...completed(4, "t1"), createdAt: at(3) }];
    await w.pass();
    expect(w.table()).toEqual([]);
  });

  it("a turn whose end was not announced goes as it is read, also long after and never seen; the one before it ends nothing", async () => {
    const ofC = logRows(at, "c");
    const t0 = [ofC.started(2, "t0"), ofC.completed(3, "t0")];
    const w = world({ a: onSpare, c: t0 });
    w.begins("a");
    await w.pass();
    // Asked for after t0 ended: its own start is not in the log yet.
    w.now = at(4);
    w.begins("c");
    w.begins("b");
    w.logs.a = [...onSpare, completed(4, "t1", "interrupted")];
    await w.pass();
    expect(w.table()).toEqual([
      "b null work sin comprobar",
      "c null work sin comprobar",
    ]);
    expect(w.corre.endedTurn("a")).toBe("t1");
    w.now = at(5) + 11 * MIN;
    await w.pass();
    expect(w.table()).toEqual([
      "b null null sin plaza",
      "c null null sin plaza",
    ]);
    w.logs.c = [
      ...t0,
      ofC.started(5, "t1"),
      ofC.completed(6, "t1", "failed"),
    ];
    await w.pass();
    expect(w.table()).toEqual(["b null null sin plaza"]);
  });

  it("the end of the turn before noted late, behind the new one's beginning, does not end the new one", async () => {
    const w = world({ a: onSpare });
    w.begins("a");
    await w.pass();
    w.corre.ends("a");
    w.begins("a");
    w.logs.a = [...onSpare, started(4, "t2")];
    await w.pass();
    expect(w.table()).toEqual(["a t2 spare visto"]);
    w.logs.a.push(completed(5, "t1"));
    await w.pass();
    expect(w.table()).toEqual(["a t2 spare visto"]);
    expect(w.corre.endedTurn("a")).toBeUndefined();
  });

  it.each([true, false])("... nor noted before that beginning is (the end of the one before announced: %s)", async (announced) => {
    const w = world({ a: onSpare });
    w.begins("a");
    await w.pass();
    if (announced) w.corre.ends("a");
    w.begins("a", "main");
    // Nor is the turn before, not ended in the log yet, taken for the new one.
    await w.pass();
    expect(w.table()).toEqual(["a null main sin comprobar"]);
    w.logs.a = [...onSpare, { ...completed(4, "t1"), createdAt: NOW + MIN }];
    await w.pass();
    expect(w.table()).toEqual(["a null main sin comprobar"]);
    // Noted a moment before the turn was announced: its own all the same.
    w.logs.a.push({ ...started(5, "t2"), createdAt: NOW - 5 });
    await w.pass();
    expect(w.table()).toEqual(["a t2 spare visto"]);
    w.logs.a.push({ ...completed(6, "t2"), createdAt: NOW + 2 * MIN });
    await w.pass();
    expect(w.table()).toEqual([]);
    expect(w.corre.endedTurn("a")).toBe("t2");
  });

  it("the announcement of a turn already read as bb listed it is its own: its account, its place in the log and its time stay", async () => {
    const w = world({ a: onSpare });
    w.corre.listed("a", "proj-1", NOW);
    await w.pass();
    w.begins("a");
    expect(w.table()).toEqual(["a t1 spare visto"]);
    // An older answer than what was read is one still.
    w.logs.a = [started(2, "t0")];
    await w.pass();
    w.logs.a = onSpare;
    await w.pass();
    expect(w.table()).toEqual(["a t1 spare visto"]);
    w.logs.a = [...onSpare, completed(4, "t1")];
    await w.pass();
    expect(w.table()).toEqual([]);
    expect(w.corre.endedTurn("a")).toBe("t1");
    // Its account not told yet: no time given again.
    const half = world({ a: [identity(1), started(3, "t1")] });
    half.corre.listed("a", "proj-1", NOW);
    await half.pass();
    half.now += 9 * MIN;
    half.begins("a");
    await half.pass();
    expect(half.table()).toEqual(["a t1 work sin comprobar"]);
    half.now += MIN;
    expect(half.table()).toEqual(["a t1 null sin plaza"]);
  });

  it.each<[string, (w: ReturnType<typeof world>) => void]>([
    ["the end of the first announced", (w) => w.corre.ends("a")],
    ["the first announced before", (w) => w.begins("a")],
    // Only the log says it, when it is read again.
    ["the end of the first lost", (w) => {
      w.logs.a = [...onSpare, completed(4, "t1")];
      w.now = at(5);
    }],
  ])("... and a later one's is another turn: %s", async (_what, meanwhile) => {
    const w = world({ a: onSpare });
    w.corre.listed("a", "proj-1", NOW);
    await w.pass();
    meanwhile(w);
    w.begins("a", "main");
    await w.pass();
    expect(w.table()).toEqual(["a null main sin comprobar"]);
    // Nor does the end of the first, still the last in the log, end it.
    w.logs.a = [...onSpare, completed(4, "t1")];
    await w.pass();
    expect(w.table()).toEqual(["a null main sin comprobar"]);
    w.logs.a.push(started(6, "t2"));
    await w.pass();
    expect(w.table()).toEqual(["a t2 spare visto"]);
  });

  it.each([true, false])("a turn announced again (its thread failed and its machine came back; the failure announced: %s) is the same one once the log says so twice, and its end ends it", async (announced) => {
    const w = world({ a: onSpare });
    w.begins("a");
    await w.pass();
    if (announced) w.corre.ends("a");
    w.begins("a");
    // No answer says nothing.
    w.down = true;
    await w.pass();
    w.down = false;
    await w.pass();
    expect(w.table()).toEqual(["a null work sin comprobar"]);
    await w.pass();
    expect(w.table()).toEqual(["a t1 spare visto"]);
    w.logs.a = [...onSpare, completed(4, "t1")];
    await w.pass();
    expect(w.table()).toEqual([]);
    expect(w.corre.endedTurn("a")).toBe("t1");
  });

  it("an answer older than what is known changes nothing", async () => {
    const w = world({ a: [...onSpare, started(6, "t2")] });
    w.begins("a");
    await w.pass();
    for (const old of [onSpare, [...onSpare, completed(4, "t1")]]) {
      w.logs.a = old;
      await w.pass();
      expect(w.table()).toEqual(["a t2 spare visto"]);
    }
    // A later one, begun and ended between two looks, ended the known one too.
    w.logs.a = [...onSpare, started(6, "t2"), started(8, "t3"), completed(9, "t3")];
    await w.pass();
    expect(w.table()).toEqual([]);
  });

  it("a turn known only by the log to have ended is no longer told once another begins", async () => {
    const w = world({ a: [...onSpare, completed(4, "t1")] });
    w.now = at(3);
    w.begins("a");
    await w.pass();
    const told = () =>
      w.corre.differences(
        w.corre.table(w.now, () => null, []),
        new Map([["a", "spare"]]),
        (x, y) => x === y,
      );
    expect(told()).toEqual([{ hilo: "a", turno: "t1", hoy: "spare", nueva: null }]);
    w.begins("a");
    expect(told()).toEqual([]);
  });

  it("goes with its turn's end or its thread, never for missing from a list", async () => {
    const w = world({ a: onSpare, b: onAccount("b", "spare") });
    w.corre.listed("a", "proj-1", NOW);
    w.begins("b");
    await w.pass();
    // Listed again, or without it: as it was.
    w.corre.listed("a", "proj-1", NOW + MIN);
    expect(w.table()).toEqual(["a t1 spare visto", "b t1 spare visto"]);
    w.corre.ends("a");
    expect(w.table()).toEqual(["b t1 spare visto"]);
  });

  it("the failure of another turn than the one known does not end it; one that names none, or with none known, does", async () => {
    const w = world({ a: [...onSpare, completed(4, "t1"), started(5, "t2")] });
    w.begins("a");
    await w.pass();
    expect(w.corre.ends("a", "t1")).toBe(false);
    expect(w.table()).toEqual(["a t2 spare visto"]);
    expect(w.corre.ends("a", "t2")).toBe(true);
    expect(w.table()).toEqual([]);
    w.begins("a");
    expect(w.corre.ends("a", "t1")).toBe(true);
    expect(w.table()).toEqual([]);
    w.logs.a = onAccount("a", "spare").map((r) => ({ ...r, seq: r.seq + 10, ...(r.type === "turn/started" ? { scope: { kind: "turn", turnId: "t3" } } : {}) }));
    w.begins("a");
    await w.pass();
    expect(w.table()).toEqual(["a t3 spare visto"]);
    expect(w.corre.ends("a", null)).toBe(true);
    expect(w.table()).toEqual([]);
  });

  it("a read crossed by an announcement of its thread says nothing", async () => {
    const w = world({ a: onSpare, b: onAccount("b", "spare") });
    w.begins("a");
    w.begins("b");
    const reads = await w.reads();
    w.begins("a", "main");
    w.corre.ends("b");
    w.corre.apply(reads, w.now);
    expect(w.table()).toEqual(["a null main sin comprobar"]);
  });

  it.each([
    ["a", "b"],
    ["b", "a"],
  ])(
    "two threads crossed are put right together, whoever answers first (%s, %s)",
    async (...order) => {
      const w = world({
        a: onSpare,
        b: onAccount("b", "work"),
      });
      // The plugin has each where the other runs.
      w.begins("a", "work");
      w.begins("b", "spare");
      const reads = await w.reads();
      reads.sort((x, y) => order.indexOf(x.hilo) - order.indexOf(y.hilo));
      expect(w.table()).toEqual([
        "a null work sin comprobar",
        "b null spare sin comprobar",
      ]);
      w.corre.apply(reads, w.now);
      expect(w.table()).toEqual(["a t1 spare visto", "b t1 work visto"]);
    },
  );

  it("is compared by thread and turn with what is counted now: only what was seen, or is known to have ended", async () => {
    const w = world(
      Object.fromEntries(
        ["a", "b", "c", "e"].map((hilo) => [hilo, onAccount(hilo, "spare")]),
      ),
    );
    for (const hilo of ["a", "b", "c", "d", "e"]) w.begins(hilo);
    await w.pass();
    w.logs.e = [...w.logs.e!, logRows(at, "e").completed(4, "t1")];
    await w.pass();
    const counted = new Map([
      ["a", "spare"],
      ["b", "work"],
      ["d", "main"],
      ["e", "spare"],
      // Counted, and nothing known of it here.
      ["f", "work"],
    ]);
    const same = (x: string, y: string) => x === y;
    expect(
      w.corre.differences(
        w.corre.table(w.now, () => null, []),
        counted,
        same,
      ),
    ).toEqual([
      { hilo: "b", turno: "t1", hoy: "work", nueva: "spare" },
      { hilo: "c", turno: "t1", hoy: null, nueva: "spare" },
      { hilo: "e", turno: "t1", hoy: "spare", nueva: null },
    ]);
    // Two names of one login are one account.
    expect(
      w.corre.differences(
        w.corre.table(w.now, () => null, []),
        new Map([
          ["a", "x"],
          ["b", "x"],
          ["c", "x"],
        ]),
        () => true,
      ),
    ).toEqual([]);
  });
});
