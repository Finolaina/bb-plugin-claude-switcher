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
const row = { seq: z.int().nonnegative(), createdAt: z.number() };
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
        data: z.object({ parentToolCallId: z.undefined().optional() }),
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
  .max(1);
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

/**
 * The account the process of a turn started on; null when the log does not
 * say (yet). `startedSeq`: the turn's `turn/started`, of an open turn or of
 * one closed since. Its process is the last identity before it, and its
 * environment the first after that identity, before or after the turn began,
 * and before the next identity; the ones that follow were asked for in the
 * middle, for the same process.
 */
export async function accountAt(
  list: ListLog,
  startedSeq: number,
  accountOf: AccountOf,
): Promise<string | null> {
  let rows: z.infer<typeof processRows> = [];
  for (let page = 0; page <= OLDER_PAGES; page += 1) {
    const older = processRows.parse(
      await list({
        types: ["thread/identity", "provider.env-resolved"],
        order: "desc",
        limit: String(PAGE),
        ...(rows.length === 0 ? {} : { beforeSeq: String(rows[0]!.seq) }),
      }),
    );
    rows = [...older.sort((a, b) => a.seq - b.seq), ...rows];
    const own = rows
      .filter((r) => r.type === "thread/identity" && r.seq < startedSeq)
      .at(-1);
    if (own !== undefined) {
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

/** What bb's log says of a thread's latest turn. */
export type TurnRead =
  /** Under way since `desde`. `cuenta` null: not told yet, or not read (`why`). */
  | {
      kind: "runs";
      turno: string;
      desde: number;
      cuenta: string | null;
      why?: string;
    }
  | { kind: "ended"; turno: string; at: number }
  | { kind: "unread"; why: string };

const text = (error: unknown): string =>
  error instanceof z.ZodError
    ? `an answer of another shape (${error.issues[0]?.path.join(".") ?? ""}: ${error.issues[0]?.message ?? ""})`
    : error instanceof Error
      ? error.message
      : String(error);

/**
 * A thread's latest turn. `seen`: the turn whose account was read before; of
 * that one only whether it goes on is asked (one event). Never throws.
 */
export async function readTurn(
  list: ListLog,
  seen: { turno: string; cuenta: string } | null,
  accountOf: AccountOf,
): Promise<TurnRead> {
  let edge: z.infer<typeof edgeRows>[number] | undefined;
  try {
    [edge] = edgeRows.parse(
      await list({
        types: ["turn/started", "turn/completed"],
        order: "desc",
        limit: "1",
      }),
    );
  } catch (error) {
    return { kind: "unread", why: text(error) };
  }
  if (edge === undefined)
    return { kind: "unread", why: "no turn in the log yet" };
  const turno = edge.scope.turnId;
  if (edge.type === "turn/completed")
    return { kind: "ended", turno, at: edge.createdAt };
  const turn = { kind: "runs", turno, desde: edge.createdAt } as const;
  if (seen?.turno === turno) return { ...turn, cuenta: seen.cuenta };
  try {
    return { ...turn, cuenta: await accountAt(list, edge.seq, accountOf) };
  } catch (error) {
    return { ...turn, cuenta: null, why: text(error) };
  }
}
