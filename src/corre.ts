// Where each turn under way runs, by bb's own log (the plan:
// docs/rediseno-2026-12-26/PLAN.md). As a process starts, bb notes an
// identity in its thread and the environment it gave it, with the account;
// `turn/started` and `turn/completed` open and close each turn. So the
// account of a turn is read there, not kept here from what this plugin told
// it. Delivery 2: counted beside the seats and compared; it decides nothing.
//
// No clock and no network in here: both are handed in.
import { z } from "zod";

/** bb gives 100 events at most. */
const PAGE = 100;
/** The beginnings and ends asked of a thread: its last turn, and the ends bb noted late behind it. */
const EDGES = 10;
/** Pages read further back when the process's identity is not in the first: a long turn asks for its environment many times. */
const OLDER_PAGES = 2;

type LogType =
  | "turn/started"
  | "turn/completed"
  | "thread/identity"
  | "provider.env-resolved";
/** One thread's log, as threads.events.list gives it. */
export type ListLog = (args: {
  types: [LogType, ...LogType[]];
  order: "desc";
  limit: string;
  beforeSeq?: string;
}) => Promise<unknown>;
/** The account a process with these variables runs on; undefined: none of the ones known. */
export type AccountOf = (
  entries: { name: string; reason?: string }[],
) => string | undefined;

// What comes in another shape is refused whole, never read as a default: an
// environment without entries would be the default account's.
const row = {
  threadId: z.string(),
  seq: z.int().nonnegative(),
  // One a local date can tell (Codex R2-007).
  createdAt: z.number().min(0).max(8.64e15 - 24 * 3_600_000),
};
const scope = z.object({
  kind: z.literal("turn"),
  turnId: z.string().min(1),
});
const edgeRows = z
  .array(
    z.discriminatedUnion("type", [
      z.object({
        ...row,
        type: z.literal("turn/started"),
        scope,
        // Set, it is a turn of a tool call, not the thread's (no Claude Code
        // turn has it in bb 0.51).
        data: z.object({
          providerThreadId: z.string(),
          parentToolCallId: z.undefined().optional(),
        }),
      }),
      z.object({
        ...row,
        type: z.literal("turn/completed"),
        scope,
        data: z.object({
          status: z.enum(["completed", "failed", "interrupted"]),
        }),
      }),
    ]),
  )
  .max(EDGES);
const ofThread = z.object({ kind: z.literal("thread") });
/** Asked for only to be there; what an object holds is dropped. */
const there = z.union([z.string(), z.object({})]);
const processRows = z
  .array(
    z.discriminatedUnion("type", [
      z.object({
        ...row,
        type: z.literal("thread/identity"),
        scope: ofThread,
        data: z.object({ providerThreadId: z.string() }),
      }),
      z.object({
        ...row,
        type: z.literal("provider.env-resolved"),
        scope: ofThread,
        data: z.object({
          providerThreadId: z.string(),
          entries: z.array(
            z.object({
              name: z.string(),
              source: there,
              value: there,
              reason: z.string().optional(),
            }),
          ),
        }),
      }),
    ]),
  )
  .max(PAGE);
/** bb's answer read as `schema`, every row of `hilo`; throws. */
function rowsOf<T extends { threadId: string }>(
  schema: z.ZodType<T[]>,
  hilo: string,
  answer: unknown,
): T[] {
  const rows = schema.parse(answer);
  if (rows.some((r) => r.threadId !== hilo))
    throw new Error("an answer of another shape (threadId: another thread)");
  return rows;
}

/**
 * The account the process of a turn started on; null when the log does not
 * say (yet). `started`: the turn's `turn/started`, of an open turn or of
 * one closed since. Its process is the last identity before it, of the
 * conversation the turn began in, and its environment the first after that
 * identity, before or after the turn began, and before the next identity;
 * the ones that follow were asked for in the middle, for the same process.
 */
export async function accountAt(
  list: ListLog,
  hilo: string,
  started: { seq: number; providerThreadId: string },
  accountOf: AccountOf,
): Promise<string | null> {
  let rows: z.infer<typeof processRows> = [];
  for (let page = 0; page <= OLDER_PAGES; page += 1) {
    const older = rowsOf(
      processRows,
      hilo,
      await list({
        types: ["thread/identity", "provider.env-resolved"],
        order: "desc",
        limit: String(PAGE),
        ...(rows.length === 0 ? {} : { beforeSeq: String(rows[0]!.seq) }),
      }),
    );
    rows = [...older.sort((a, b) => a.seq - b.seq), ...rows];
    const own = rows
      .filter((r) => r.type === "thread/identity" && r.seq < started.seq)
      .at(-1);
    if (own !== undefined) {
      if (own.data.providerThreadId !== started.providerThreadId) return null;
      for (const r of rows.slice(rows.indexOf(own) + 1)) {
        if (r.type === "thread/identity") return null;
        if (r.data.providerThreadId === own.data.providerThreadId)
          return accountOf(r.data.entries) ?? null;
      }
      return null;
    }
    if (older.length < PAGE) return null;
  }
  return null;
}

/** What bb's log says of the last turn a thread began, noted there at `seq`. */
export type TurnRead =
  /** Under way since `desde`. `cuenta` null: not told yet, or not read (`why`). */
  | {
      kind: "runs";
      turno: string;
      seq: number;
      desde: number;
      cuenta: string | null;
      why?: string;
    }
  | { kind: "ended"; turno: string; seq: number; at: number }
  | { kind: "unread"; why: string };

/** Why a thread whose first turn has not begun is not read. */
export const NOT_BEGUN = "no turn begun in the log yet";

const text = (error: unknown): string =>
  error instanceof z.ZodError
    ? `an answer of another shape (${error.issues[0]?.path.join(".") ?? ""}: ${error.issues[0]?.message ?? ""})`
    : error instanceof Error
      ? error.message
      : String(error);

/**
 * The last turn a thread began. It ended only by its own `turn/completed`:
 * bb can note the end of the one before late, behind its beginning. `seen`:
 * the turn whose account was read before; of that one only whether it goes
 * on is asked (one read). Never throws.
 */
export async function readTurn(
  list: ListLog,
  hilo: string,
  seen: { turno: string; cuenta: string } | null,
  accountOf: AccountOf,
): Promise<TurnRead> {
  let edges: z.infer<typeof edgeRows>;
  try {
    edges = rowsOf(
      edgeRows,
      hilo,
      await list({
        types: ["turn/started", "turn/completed"],
        order: "desc",
        limit: String(EDGES),
      }),
    );
  } catch (error) {
    return { kind: "unread", why: text(error) };
  }
  const begun = edges.find((r) => r.type === "turn/started");
  if (begun === undefined)
    return { kind: "unread", why: NOT_BEGUN };
  const { seq } = begun;
  const turno = begun.scope.turnId;
  const end = edges.find(
    (r) => r.type === "turn/completed" && r.scope.turnId === turno,
  );
  if (end !== undefined)
    return { kind: "ended", turno, seq, at: end.createdAt };
  const turn = { kind: "runs", turno, seq, desde: begun.createdAt } as const;
  if (seen?.turno === turno) return { ...turn, cuenta: seen.cuenta };
  try {
    const { providerThreadId } = begun.data;
    const started = { seq, providerThreadId };
    return { ...turn, cuenta: await accountAt(list, hilo, started, accountOf) };
  } catch (error) {
    return { ...turn, cuenta: null, why: text(error) };
  }
}
/** How long a turn whose start could not be read counts where it was let go, from the first read that failed. */
export const UNCHECKED_MS = 10 * 60_000;

/** A turn as `health` tells it. `cuenta`: where it counts; null when nowhere, or when that is not known. */
export interface Turno {
  hilo: string;
  turno: string | null;
  cuenta: string | null;
  estado: "reservado" | "visto" | "sin comprobar" | "sin plaza";
  /** When the turn began, by the log; till it is read, when it was announced (or reserved). */
  desde: number;
}

/** A turn counted now on `hoy` and by the log on `nueva`; null: on none, or ended. */
export interface Diferencia {
  hilo: string;
  turno: string | null;
  hoy: string | null;
  nueva: string | null;
}

interface Row {
  proyecto: string;
  /** The seat its dispatch took. */
  reservada: string | null;
  /**
   * The last turn of the thread known as this one was announced. Its end is
   * not this one's; and it is this one, announced again as its machine came
   * back, only once the log says twice that it goes on: the start of one
   * just sent takes a moment to be noted.
   */
  previo: string | null;
  /** The log said once, since the announcement, that `previo` goes on. */
  sigue: boolean;
  /** Found before its announcement, which is still to come. */
  porAvisar: boolean;
  /** When it was announced, its turn read before: one ended by then is not the one announced. */
  avisado: number | null;
  turno: string | null;
  /** Where in the log its turn began; -1 while that is not known. */
  seq: number;
  /** Where the log says it runs: once set, only another turn or its end takes it away. */
  cuenta: string | null;
  desde: number;
  /** The first read of this turn that did not tell its account: never set again. */
  fallo: number | null;
}

/** A seat reserved for a turn not begun, as far as was announced. `plaza`: the seat itself, another each time one is reserved. */
export interface Reserva {
  threadId: string;
  account: string;
  at: number;
  proyecto: string;
  plaza: unknown;
}

/** One thread to read: `row` is what it was then (the seat, of one only `reservado`), and `seen` its turn if its account is known. */
export interface Asked {
  hilo: string;
  row: unknown;
  seen: { turno: string; cuenta: string } | null;
  reservado: boolean;
}

/** A turn nothing is known of but that it began, by `desde`. */
const unknown = (
  proyecto: string,
  reservada: string | null,
  previo: string | null,
  desde: number,
): Row => ({
  proyecto,
  reservada,
  previo,
  sigue: false,
  porAvisar: false,
  avisado: null,
  turno: null,
  seq: -1,
  cuenta: null,
  desde,
  fallo: null,
});

/**
 * The turns under way and where each runs. A row goes by proof (its end
 * announced or read in the log, its thread gone), never for missing from a
 * list. An announcement makes another row, so that what was being read of
 * the one before is dropped.
 */
export class Corre {
  private readonly rows = new Map<string, Row>();
  /** The last turn of each thread whose end only the log told. */
  private readonly ended = new Map<string, string>();
  /** The last turn of each thread read in the log. */
  private readonly last = new Map<string, string>();

  /** A turn of the thread was announced. `reservada`: the account of the seat its dispatch took. */
  begins(
    hilo: string,
    proyecto: string,
    reservada: string | null,
    now: number,
  ): void {
    this.ended.delete(hilo);
    const row = this.rows.get(hilo);
    // The announcement that was to come, of a turn read already (Codex
    // R2-012): all that is known of it stays.
    this.rows.set(
      hilo,
      row?.porAvisar === true && row.turno !== null
        ? {
            ...row,
            reservada: reservada ?? row.reservada,
            porAvisar: false,
            avisado: now,
          }
        : unknown(proyecto, reservada, this.last.get(hilo) ?? null, now),
    );
  }

  /** bb lists the thread with a turn under way (after a load); `porAvisar`: starting still, its announcement to come. */
  listed(hilo: string, proyecto: string, now: number, porAvisar = true): void {
    if (this.rows.has(hilo)) return;
    this.begins(hilo, proyecto, null, now);
    this.rows.get(hilo)!.porAvisar = porAvisar;
  }

  /** The thread's turn ended: `turno`, when told. False: that one is not the turn known, which goes on (Codex R2-013). */
  ends(hilo: string, turno: string | null = null): boolean {
    const known = this.rows.get(hilo)?.turno ?? null;
    if (turno !== null && known !== null && turno !== known) return false;
    this.rows.delete(hilo);
    this.ended.delete(hilo);
    return true;
  }

  /** The thread went: no turn of it follows. */
  gone(hilo: string): void {
    this.ends(hilo);
    this.last.delete(hilo);
  }

  /** What a refresh reads: every row, seen or not, and every seat reserved. */
  asked(reservas: readonly Reserva[] = []): Asked[] {
    return [
      ...[...this.rows].map(([hilo, row]) => ({
        hilo,
        row,
        seen:
          row.turno === null || row.cuenta === null
            ? null
            : { turno: row.turno, cuenta: row.cuenta },
        reservado: false,
      })),
      ...reservas
        .filter((r) => !this.rows.has(r.threadId))
        .map((r) => ({
          hilo: r.threadId,
          row: r.plaza,
          seen: null,
          reservado: true,
        })),
    ];
  }

  /** The turn of a reservation began by the log: a row from now on, whatever becomes of the reservation (Codex R2-011). */
  private found(r: Reserva, read: TurnRead, now: number): void {
    const hilo = r.threadId;
    // One of before the reservation is not its turn.
    if (
      read.kind !== "runs" ||
      read.desde <= r.at ||
      read.turno === this.last.get(hilo)
    )
      return;
    this.last.set(hilo, read.turno);
    this.ended.delete(hilo);
    this.rows.set(hilo, {
      ...unknown(r.proyecto, r.account, null, read.desde),
      porAvisar: true,
      turno: read.turno,
      seq: read.seq,
      cuenta: read.cuenta,
      fallo: read.cuenta === null ? now : null,
    });
  }

  /** Everything a refresh read, in one step: nothing sees half of it. `reservas`: the seats reserved now. */
  apply(
    reads: readonly (Asked & { read: TurnRead })[],
    now: number,
    reservas: readonly Reserva[] = [],
  ): void {
    for (const { hilo, row: asked, read } of reads) {
      let row = this.rows.get(hilo);
      if (row === undefined) {
        const held = reservas.find((r) => r.plaza === asked);
        if (held !== undefined) this.found(held, read, now);
        continue;
      }
      if (row !== asked) continue;
      // Of the turn before (this one's beginning is not in the log yet), or
      // an answer older than what is known: it proves nothing.
      const before = read.kind !== "unread" && read.turno === row.previo;
      const goesOn = before && read.kind === "runs";
      const old =
        read.kind === "unread" ||
        (before && !(goesOn && row.sigue)) ||
        read.seq < row.seq;
      if (goesOn) row.sigue = true;
      if (!old) this.last.set(hilo, read.turno);
      if (read.kind === "ended" && !old) {
        // Nor does an end of before it was announced.
        const since = row.turno === null ? row.desde : row.avisado;
        if (since === null || read.at > since) {
          this.rows.delete(hilo);
          this.ended.set(hilo, read.turno);
          continue;
        }
        // What was read before was of a turn over by then: this is another.
        if (row.turno !== null) {
          row = unknown(row.proyecto, row.reservada, read.turno, since);
          this.rows.set(hilo, row);
        }
      } else if (read.kind === "runs" && !old) {
        // Another turn than the one known: neither its seat nor its time.
        const same = row.turno === null || row.turno === read.turno;
        row = {
          ...row,
          ...(same ? {} : { reservada: null, fallo: null, avisado: null }),
          previo: null,
          turno: read.turno,
          seq: read.seq,
          cuenta: read.cuenta,
          desde: read.desde,
        };
        this.rows.set(hilo, row);
      }
      if (row.cuenta === null) row.fallo ??= now;
    }
  }

  /** The thread's turn that ended with no announcement, if any. */
  endedTurn(hilo: string): string | undefined {
    return this.ended.get(hilo);
  }

  /**
   * Every turn, by thread. `home`: the project's account, for a turn not
   * read and not reserved; `reserved`: the seats reserved for turns not
   * begun.
   */
  table(
    now: number,
    home: (proyecto: string) => string | null,
    reserved: readonly { threadId: string; account: string; at: number }[],
  ): Turno[] {
    const out = [...this.rows].map(([hilo, row]): Turno => {
      const { turno, cuenta, desde, fallo } = row;
      if (cuenta !== null)
        return { hilo, turno, cuenta, estado: "visto", desde };
      if (fallo !== null && now - fallo >= UNCHECKED_MS)
        return { hilo, turno, cuenta: null, estado: "sin plaza", desde };
      return {
        hilo,
        turno,
        cuenta: row.reservada ?? home(row.proyecto),
        estado: "sin comprobar",
        desde,
      };
    });
    for (const { threadId, account, at } of reserved)
      if (!this.rows.has(threadId))
        out.push({
          hilo: threadId,
          turno: null,
          cuenta: account,
          estado: "reservado",
          desde: at,
        });
    return out.sort((a, b) => (a.hilo < b.hilo ? -1 : 1));
  }

  /**
   * The turns `counted` elsewhere (thread → account) than where the log says
   * they run. Only what is known: one not checked differs from nothing.
   * `same`: two names of one login are one account.
   */
  differences(
    table: readonly Turno[],
    counted: ReadonlyMap<string, string>,
    same: (a: string, b: string) => boolean,
  ): Diferencia[] {
    const out: Diferencia[] = [];
    for (const { hilo, turno, cuenta, estado } of table) {
      const hoy = counted.get(hilo) ?? null;
      if (estado === "visto" && (hoy === null || !same(hoy, cuenta!)))
        out.push({ hilo, turno, hoy, nueva: cuenta });
    }
    for (const [hilo, hoy] of counted) {
      const turno = this.ended.get(hilo);
      if (turno !== undefined) out.push({ hilo, turno, hoy, nueva: null });
    }
    return out;
  }
}
