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
const processRows = z
  .array(
    z.discriminatedUnion("type", [
      z.object({
        ...row,
        type: z.literal("thread/identity"),
        data: z.object({ providerThreadId: z.string() }),
      }),
      z.object({
        ...row,
        type: z.literal("provider.env-resolved"),
        data: z.object({
          providerThreadId: z.string(),
          entries: z.array(
            z.object({ name: z.string(), reason: z.string().optional() }),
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
  const begun = edges
    .filter((r) => r.type === "turn/started")
    .sort((a, b) => b.seq - a.seq)[0];
  if (begun === undefined)
    return { kind: "unread", why: "no turn begun in the log yet" };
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
  /** The last turn of the thread known as this one was announced: never this one, whatever the log says of it since. */
  previo: string | null;
  turno: string | null;
  /** Where in the log its turn began; -1 while that is not known. */
  seq: number;
  /** Where the log says it runs: once set, only another turn or its end takes it away. */
  cuenta: string | null;
  desde: number;
  /** The first read of this turn that did not tell its account: never set again. */
  fallo: number | null;
}

/** One thread to read: `row` is what it was then, and `seen` its turn if its account is known. */
export interface Asked {
  hilo: string;
  row: unknown;
  seen: { turno: string; cuenta: string } | null;
}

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
    this.rows.set(hilo, {
      proyecto,
      reservada,
      previo: this.last.get(hilo) ?? null,
      turno: null,
      seq: -1,
      cuenta: null,
      desde: now,
      fallo: null,
    });
  }

  /** bb lists the thread with a turn under way (after a load). */
  listed(hilo: string, proyecto: string, now: number): void {
    if (!this.rows.has(hilo)) this.begins(hilo, proyecto, null, now);
  }

  /** The thread's turn ended. */
  ends(hilo: string): void {
    this.rows.delete(hilo);
    this.ended.delete(hilo);
  }

  /** The thread went: no turn of it follows. */
  gone(hilo: string): void {
    this.ends(hilo);
    this.last.delete(hilo);
  }

  /** What a refresh reads: every row, seen or not. */
  asked(): Asked[] {
    return [...this.rows].map(([hilo, row]) => ({
      hilo,
      row,
      seen:
        row.turno === null || row.cuenta === null
          ? null
          : { turno: row.turno, cuenta: row.cuenta },
    }));
  }

  /** Everything a refresh read, in one step: nothing sees half of it. */
  apply(reads: readonly (Asked & { read: TurnRead })[], now: number): void {
    for (const { hilo, row: asked, read } of reads) {
      let row = this.rows.get(hilo);
      if (row === undefined || row !== asked) continue;
      // Of the turn before (this one's beginning is not in the log yet), or
      // an answer older than what is known: it proves nothing.
      const old =
        read.kind === "unread" ||
        read.turno === row.previo ||
        read.seq < row.seq;
      if (!old) this.last.set(hilo, read.turno);
      if (read.kind === "ended" && !old) {
        // Nor does, with its own turn not known, an end of before it was
        // announced.
        if (row.turno !== null || read.at > row.desde) {
          this.rows.delete(hilo);
          this.ended.set(hilo, read.turno);
          continue;
        }
      } else if (read.kind === "runs" && !old) {
        // Another turn than the one known: neither its seat nor its time.
        const same = row.turno === null || row.turno === read.turno;
        row = {
          ...row,
          ...(same ? {} : { reservada: null, fallo: null }),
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
