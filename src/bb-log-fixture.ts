// bb's log of a thread as threads.events.list answers it: the fixture of the
// tests that read it (src/corre.test.ts and server.test.ts). As bb 0.51 does,
// read in its server (listStoredEventRows, threadEventsQuerySchema).
export interface LogRow {
  seq: number;
  type: string;
  data: Record<string, unknown>;
  [field: string]: unknown;
}

export interface LogQuery {
  types?: readonly string[];
  order?: "asc" | "desc";
  limit?: string;
  afterSeq?: string;
  beforeSeq?: string;
}

/** Only the asked types, strictly between the two seqs, oldest first unless desc, then the limit. */
export function listLog(rows: readonly LogRow[], args: LogQuery): LogRow[] {
  for (const n of [args.limit, args.afterSeq, args.beforeSeq])
    if (n !== undefined && !/^\d+$/.test(n)) throw new Error(`Invalid thread event query: ${n}`);
  if (Number(args.limit ?? 0) > 100) throw new Error("Thread event limit cannot exceed 100");
  const { types, afterSeq, beforeSeq } = args;
  const found = rows
    .filter((row) => types === undefined || types.includes(row.type))
    .filter((row) => afterSeq === undefined || row.seq > Number(afterSeq))
    .filter((row) => beforeSeq === undefined || row.seq < Number(beforeSeq))
    .sort((a, b) => (args.order === "desc" ? b.seq - a.seq : a.seq - b.seq));
  return args.limit === undefined ? found : found.slice(0, Number(args.limit));
}

/** The four kinds of row that tell where a turn of `threadId` runs, with the shape bb gives them (a real thread's log, 2026-12-26). */
export function logRows(at: (seq: number) => number, threadId: string) {
  const row = (seq: number, type: string, data: Record<string, unknown>, turnId?: string): LogRow => ({
    id: `evt_${threadId}_${seq}`,
    scope: turnId === undefined ? { kind: "thread" } : { kind: "turn", turnId },
    threadId,
    seq,
    createdAt: at(seq),
    type,
    data: { providerThreadId: "p", ...data },
  });
  return {
    identity: (seq: number, providerThreadId = "p") => row(seq, "thread/identity", { providerThreadId }),
    /** `reason` null: no variable, the default account. */
    env: (seq: number, reason: string | null, providerThreadId = "p") =>
      row(seq, "provider.env-resolved", {
        providerThreadId,
        entries: [
          { name: "GIT_CONFIG_COUNT", source: { core: "machine-git" }, value: "1" },
          ...(reason === null
            ? []
            : [{ name: "CLAUDE_CONFIG_DIR", source: { core: "project-environment" }, reason, value: { masked: true } }]),
        ],
      }),
    started: (seq: number, turnId: string, providerThreadId = "p") => row(seq, "turn/started", { providerThreadId }, turnId),
    completed: (seq: number, turnId: string, status = "completed") => row(seq, "turn/completed", { status }, turnId),
  };
}
