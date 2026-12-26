// `bb claude-switcher health`: a stable read of every account for other
// threads and scripts (Optimizador informes/2026-10-30/ultra/SPEC.md §4,
// version 1). The same schema as the Mac's `claude-cuentas.py salud
// --json`: Spanish keys as they are, times ISO 8601 with Madrid's offset.
// New fields may be added; the meaning of one never changes without a new
// version.
import type { PlanInfo } from "./accounts.js";
import { DAY_ZONE, zoneOffsetMs, type Pace } from "./pace.js";
import type { Atasco, Espera, EsperaTeam } from "./atascos.js";
import type { Diferencia, Turno } from "./corre.js";
import { opusRoom, teamSpendsFirst, type AccountUsage, type UsageWindow } from "./policy.js";

export const HEALTH_VERSION = 1;

export interface HealthAccount {
  name: string;
  plan: PlanInfo;
  /** The latest usage, its passed resets already settled; null when none. */
  usage: AccountUsage | null;
  problem:
    { kind: "unauthenticated" } | { kind: "error"; message: string } | null;
  pace: Pace | null;
  /** Undefined when the plugin keeps none for the account. capacity 0 = no limit. */
  seats:
    | {
        capacity: number;
        running: number;
        reserved: number;
        /** Seats held from outside bb (`reserve`), counted as taken. */
        external?: ReadonlyArray<{ id: string; until: number }>;
      }
    | undefined;
  /**
   * Set when the policy no longer trusts the latest good read (see
   * UsageCollector.usable): it was out, only the clock frees it, and the
   * queries have failed for too long since. When that read was taken.
   */
  unconfirmedSince?: number;
  /** The same for a model's window alone: the policy does not trust the account for these. */
  unconfirmedModels?: readonly string[];
  /** It can run a turn now: logged in, measured whole, unlocked, session and weekly under 100 %, and a read the policy trusts. */
  usable: boolean;
}

interface Point {
  pct: number;
  /** Unrounded: 99.6 % is `pct` 100 and still runs a turn. */
  pctExacto: number;
  vuelve: string | null;
  /** Its reset passed with the queries failing: only the clock says it is free, and the policy does not trust it. Only when so. */
  sinConfirmar?: true;
}

export interface HealthReport {
  version: typeof HEALTH_VERSION;
  medido: string;
  inicioDia: number;
  /** The day's pace holds background work back (the plugin's paceHoldsBackground; off by default). */
  freno: boolean;
  /** Threads this plugin holds 10 min or more with another account free; null when the queue could not be read. */
  atascos: Atasco[] | null;
  /** Every Claude thread's message that has waited 10 min or more, whoever holds it and with or without an account free (0.3.0, Aitor 2026-12-25); null when the queue could not be read. */
  esperas: Espera[] | null;
  /** Who chooses the account of a turn: the rules, the rules with the single calculation noted beside, or the calculation. */
  balance: "rules" | "shadow" | "on";
  /** Opus and Sonnet turns this plugin holds for a Team seat, with the minutes (Aitor 2026-11-06); null when the queue could not be read. */
  esperandoTeam: EsperaTeam[] | null;
  /**
   * The accounts a turn failed on for want of a session, per machine, while
   * their mark stands (0.2.51, Aitor 2026-11-10): no project with threads on
   * that machine is placed there. `maquina` is bb's host id ("" when the
   * thread's machine could not be told).
   */
  sinSesion: SinSesion[];
  /**
   * The usage limits turns failed on, while their mark stands (0.2.52,
   * Aitor 2026-11-11): the account takes no turn in `modelo` ("todos": in
   * any model) where the placement, the rescue and a retry look, whatever
   * its read says, until `hasta`.
   */
  limites: Limite[];
  /**
   * The setting `spendUntil` (0.2.57, Aitor 2026-12-22): till `hasta`, Opus
   * and Sonnet spend the Max and Ultra accounts too; `activo` false once it
   * is past, or with opusOverflowRoom at 100. Null with no date set.
   */
  gasto: { hasta: string; activo: boolean; umbral: number } | null;
  /**
   * The accounts set aside by a refusal, while it stands (0.2.54, Aitor
   * 2026-11-13): no turn is placed there until `hasta`, or until lifted
   * (`unblock`, a turn that ends well there, or a run of refusals on one
   * machine taken as the machine's). `http`: the status bb gave, null when
   * none.
   */
  rechazos: Rechazo[];
  /**
   * The machines whose refusals are taken as their network's, not the
   * accounts', while the run lasts (0.2.54): «bloqueo de red» (a page of
   * Cloudflare's or HTML) or «cortacircuitos» (several accounts refused
   * there within minutes). `maquina` is bb's host id ("" when unknown).
   */
  red: Red[];
  /**
   * Where each turn under way runs by bb's log (src/corre.ts), and the ones
   * counted today on another account. Only looked at: it decides nothing.
   * `cuenta` is a guess while «sin comprobar». Null till the turns under way
   * are listed and counted after a load, or when this part failed (the log
   * says why); absent when not given.
   */
  corre?: { tabla: (Omit<Turno, "desde"> & { desde: string })[]; diferencias: Diferencia[] } | null;
  cuentas: Array<{
    nombre: string;
    plan: "ultra" | "max" | "team" | "desconocido";
    planTexto: string;
    cincoHoras: boolean | null;
    sesion: Point | null;
    semana: Point | null;
    modelos: Record<string, Point>;
    ritmo: {
      presupuesto: number;
      gastado: number;
      pctDia: number;
      /** It may take background work: always with the brake off. */
      fondo: boolean;
    } | null;
    plazas: {
      usadas: number;
      total: number | null;
      /** Held from outside bb (`reserve`); counted in usadas. */
      externas: { id: string; hasta: string }[];
    } | null;
    usable: boolean;
    problema: string | null;
    /**
     * Only with a reserve given (0.2.48). A Max or Ultra account's room for
     * another model in points of its weekly: (100 − weekly) − share ·
     * (100 − preferred) (see opusRoom in src/policy.ts), one decimal; null
     * for a Team seat or an account not read whole.
     */
    huecoOpus?: number | null;
    /**
     * Only with a reserve given (0.2.48). The points of the preferred
     * model's own window left unspent when the weekly reaches 100 % if the
     * account goes on as now: −huecoOpus / share when huecoOpus is below 0,
     * else 0; one decimal; null where huecoOpus is.
     */
    fablePerdida?: number | null;
    /**
     * Only with the clock given (0.2.55). A Team seat ranks first among the
     * Team seats, as rank() decides it: it would lose general weekly at its
     * reset and its session is under 75 % (see teamSpendsFirst in
     * src/policy.ts); null for a Max or Ultra account.
     */
    gastaAntes?: boolean | null;
    /**
     * Only with the clock given (0.2.55). The points of a Team seat's
     * general weekly left to spend before its reset (100 − weekly), one
     * decimal; null for a Max or Ultra account, or a Team seat with no
     * weekly read whole or no reset ahead.
     */
    semanalPorGastar?: number | null;
  }>;
}

/** One account without a session on one machine (see HealthReport.sinSesion). */
export interface SinSesion {
  cuenta: string;
  maquina: string;
  nombreMaquina: string;
  hasta: string;
}

/** One account kept from a model by a usage limit (see HealthReport.limites). */
export interface Limite {
  cuenta: string;
  modelo: string;
  hasta: string;
}

/** One account set aside by a refusal (see HealthReport.rechazos). */
export interface Rechazo {
  cuenta: string;
  http: number | null;
  hasta: string;
}

/** One machine whose refusals are taken as its network's (see HealthReport.red). */
export interface Red {
  maquina: string;
  nombre: string;
  desde: string;
  hasta: string;
  motivo: string;
}

/** What else keeps an account from turns, as the plugin holds it (see healthReport's input). */
interface Marks {
  rechazos?: ReadonlyArray<{ account: string; http: number | null; until: number }>;
  limites?: ReadonlyArray<{ account: string; scope: string; until: number }>;
  sinSesion?: ReadonlyArray<{ account: string; host: string; hostName: string; until: number }>;
}

/** A limit's scope as health names it: "todos" for the whole account, else the model with a capital. */
function scopeName(scope: string): string {
  return scope === "" ? "todos" : scope[0]!.toUpperCase() + scope.slice(1);
}

/** "2026-11-01T18:00:00+01:00": ISO 8601 with the zone's offset at that time. */
export function isoInZone(ms: number, timeZone: string = DAY_ZONE): string {
  const offset = zoneOffsetMs(ms, timeZone);
  const local = new Date(Math.floor(ms / 1000) * 1000 + offset)
    .toISOString()
    .slice(0, 19);
  const sign = offset < 0 ? "-" : "+";
  const minutes = Math.abs(offset) / 60_000;
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return `${local}${sign}${hh}:${mm}`;
}

function point(w: UsageWindow): Point {
  return {
    pct: Math.round(w.usedPercent),
    pctExacto: w.usedPercent,
    vuelve: w.resetsAt === null ? null : isoInZone(w.resetsAt),
  };
}

function problemText(a: HealthAccount, marks: Marks): string | null {
  if (a.problem?.kind === "unauthenticated") return "sin login";
  const refused = marks.rechazos?.find((r) => r.account === a.name);
  if (refused !== undefined)
    return `vetada por rechazo (HTTP ${refused.http ?? "?"}) hasta ${isoInZone(refused.until)}`;
  if (a.unconfirmedSince !== undefined)
    return `reset sin confirmar: la última lectura buena (${isoInZone(a.unconfirmedSince)}) la daba agotada y las consultas fallan desde entonces${a.problem?.kind === "error" ? ` (${a.problem.message})` : ""}`;
  if (a.problem?.kind === "error")
    return `consulta fallida: ${a.problem.message}`;
  const u = a.usage;
  if (u === null) return "sin medir";
  if (u.unknown === true) return "datos incompletos de la API de uso";
  if (u.blocked) return "bloqueada por Anthropic";
  const full = [u.session, u.weekly].filter((w) => w.usedPercent >= 100);
  if (full.length > 0) {
    const until = full.some((w) => w.resetsAt === null)
      ? null
      : Math.max(...full.map((w) => w.resetsAt!));
    return `agotada hasta ${until === null ? "sin fecha" : isoInZone(until)}`;
  }
  // Marks that keep it from some turns, its numbers apart: the whole
  // account's limit first, then a model's, then a machine's session.
  const limits = (marks.limites ?? [])
    .filter((m) => m.account === a.name)
    .sort((x, y) => (x.scope === "" ? 0 : 1) - (y.scope === "" ? 0 : 1));
  const limit = limits[0];
  if (limit !== undefined)
    return `marcada por límite (${limit.scope === "" ? "toda la cuenta" : scopeName(limit.scope)}) hasta ${isoInZone(limit.until)}`;
  const lost = marks.sinSesion?.find((m) => m.account === a.name);
  if (lost !== undefined) return `sin sesión en ${lost.hostName} hasta ${isoInZone(lost.until)}`;
  return a.usable
    ? null
    : "no usable sin causa en el informe: ni login, lectura, ventanas, bloqueo, rechazo ni marca lo explican";
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function healthReport(input: {
  /** When the latest measurement was taken (or the report, without one). */
  measured: number;
  dayStartHour: number;
  /** The brake is on: an account past 90 % of its day takes no background work. */
  holdsBackground: boolean;
  /** See HealthReport.atascos. */
  atascos: Atasco[] | null;
  /** See HealthReport.esperas. */
  esperas?: Espera[] | null;
  /** See HealthReport.balance. */
  balance?: "rules" | "shadow" | "on";
  /** See HealthReport.esperandoTeam. */
  esperandoTeam: EsperaTeam[] | null;
  /** See HealthReport.sinSesion; `until` in ms. */
  sinSesion?: ReadonlyArray<{ account: string; host: string; hostName: string; until: number }>;
  /** See HealthReport.limites; `scope` "" for every model, else the model's name in lower case; `until` in ms. */
  limites?: ReadonlyArray<{ account: string; scope: string; until: number }>;
  /** See HealthReport.gasto; `until` in ms. */
  gasto?: { until: number; open: boolean; room: number };
  /** See HealthReport.rechazos; `until` in ms. */
  rechazos?: ReadonlyArray<{ account: string; http: number | null; until: number }>;
  /** See HealthReport.red; times in ms. */
  red?: ReadonlyArray<{ host: string; hostName: string; since: number; until: number; why: string }>;
  /** See HealthReport.corre and correReport. */
  corre?: HealthReport["corre"];
  accounts: HealthAccount[];
  /** The preferred model and the weekly it spends per point of its own window (reserveShare): adds huecoOpus and fablePerdida. */
  reserve?: { model: string; share: number };
  /** The clock: adds gastaAntes and semanalPorGastar (0.2.55). */
  now?: number;
}): HealthReport {
  return {
    version: HEALTH_VERSION,
    medido: isoInZone(input.measured),
    inicioDia: input.dayStartHour,
    freno: input.holdsBackground,
    atascos: input.atascos,
    esperas: input.esperas ?? null,
    balance: input.balance ?? "rules",
    esperandoTeam: input.esperandoTeam,
    sinSesion: (input.sinSesion ?? []).map((m) => ({
      cuenta: m.account,
      maquina: m.host,
      nombreMaquina: m.hostName,
      hasta: isoInZone(m.until),
    })),
    limites: (input.limites ?? []).map((m) => ({
      cuenta: m.account,
      modelo: scopeName(m.scope),
      hasta: isoInZone(m.until),
    })),
    gasto:
      input.gasto === undefined
        ? null
        : { hasta: isoInZone(input.gasto.until), activo: input.gasto.open, umbral: input.gasto.room },
    rechazos: (input.rechazos ?? []).map((r) => ({
      cuenta: r.account,
      http: r.http,
      hasta: isoInZone(r.until),
    })),
    red: (input.red ?? []).map((r) => ({
      maquina: r.host,
      nombre: r.hostName,
      desde: isoInZone(r.since),
      hasta: isoInZone(r.until),
      motivo: r.why,
    })),
    ...(input.corre === undefined ? {} : { corre: input.corre }),
    cuentas: input.accounts.map((a) => {
      const u = a.usage;
      const whole = u !== null && u.unknown !== true;
      return {
        nombre: a.name,
        plan: a.plan.plan === "unknown" ? "desconocido" : a.plan.plan,
        planTexto: a.plan.label,
        cincoHoras: a.plan.fiveHour,
        sesion: whole && u.session.absent !== true ? point(u.session) : null,
        semana: whole && u.weekly.absent !== true ? point(u.weekly) : null,
        // Only the windows the usage API reports: no model is made up.
        modelos: Object.fromEntries(
          Object.entries(u?.models ?? {}).map(([m, w]) => [
            m,
            a.unconfirmedModels?.includes(m) === true
              ? { ...point(w), sinConfirmar: true as const }
              : point(w),
          ]),
        ),
        ritmo:
          a.pace === null
            ? null
            : {
                presupuesto: round1(a.pace.budget),
                gastado: round1(a.pace.spent),
                pctDia: Math.round(a.pace.dayPercent),
                fondo: !input.holdsBackground || a.pace.background,
              },
        plazas:
          a.seats === undefined
            ? null
            : {
                usadas:
                  a.seats.running +
                  a.seats.reserved +
                  (a.seats.external?.length ?? 0),
                total: a.seats.capacity === 0 ? null : a.seats.capacity,
                externas: (a.seats.external ?? []).map((e) => ({
                  id: e.id,
                  hasta: isoInZone(e.until),
                })),
              },
        usable: a.usable,
        problema: problemText(a, input),
        ...(input.reserve === undefined ? {} : roomOf(a, input.reserve)),
        ...(input.now === undefined ? {} : teamSpendOf(a, input.now)),
      };
    }),
  };
}

/** huecoOpus and fablePerdida of an account (see HealthReport). */
function roomOf(
  a: HealthAccount,
  reserve: { model: string; share: number },
): { huecoOpus: number | null; fablePerdida: number | null } {
  const room =
    a.usage === null || (a.plan.plan !== "max" && a.plan.plan !== "ultra")
      ? null
      : opusRoom(a.usage, reserve.model, reserve.share);
  if (room === null) return { huecoOpus: null, fablePerdida: null };
  return {
    huecoOpus: round1(room),
    fablePerdida: room < 0 && reserve.share > 0 ? round1(-room / reserve.share) : 0,
  };
}

/** gastaAntes and semanalPorGastar of an account (see HealthReport). */
function teamSpendOf(
  a: HealthAccount,
  now: number,
): { gastaAntes: boolean | null; semanalPorGastar: number | null } {
  if (a.plan.plan !== "team") return { gastaAntes: null, semanalPorGastar: null };
  const u = a.usage;
  if (u === null || u.unknown === true || u.weekly.absent === true)
    return { gastaAntes: false, semanalPorGastar: null };
  const reset = u.weekly.resetsAt;
  return {
    gastaAntes: teamSpendsFirst({ ...u, team: true }, now),
    semanalPorGastar:
      reset === null || reset <= now ? null : round1(Math.max(0, 100 - u.weekly.usedPercent)),
  };
}

/** The same report as text: one line per account. */
export function healthText(report: HealthReport): string {
  const width = Math.max(0, ...report.cuentas.map((c) => c.nombre.length));
  const lines = report.cuentas.map((c) => {
    const parts = [
      c.planTexto,
      ...(c.sesion === null ? [] : [`ses ${c.sesion.pct}%`]),
      ...(c.semana === null ? [] : [`sem ${c.semana.pct}%`]),
      ...Object.entries(c.modelos).map(([m, p]) => `${m} ${p.pct}%`),
      ...(c.ritmo === null
        ? []
        : [`ritmo ${c.ritmo.pctDia}% (fondo ${c.ritmo.fondo ? "sí" : "no"})`]),
      ...(c.plazas === null
        ? []
        : [`plazas ${c.plazas.usadas}/${c.plazas.total ?? "sin límite"}`]),
      ...(c.huecoOpus === undefined || c.huecoOpus === null
        ? []
        : [`hueco Opus ${c.huecoOpus} (Fable perdida ${c.fablePerdida})`]),
      ...(c.gastaAntes === true && c.usable
        ? [
            // With `spendUntil` open the rate decides, not that step (GASTO-013).
            `pierde ${c.semanalPorGastar} de semanal en su reinicio${report.gasto?.activo === true ? "" : ": va primero"}`,
          ]
        : []),
      ...report.limites
        .filter((l) => l.cuenta === c.nombre)
        .map((l) => `límite ${l.modelo === "todos" ? "" : `${l.modelo} `}hasta ${l.hasta}`),
      c.usable ? "usable" : `no usable: ${c.problema ?? "el informe no trae su causa"}`,
    ];
    return `${c.nombre.padEnd(width)}  ${parts.join(" · ")}`;
  });
  return [
    `medido ${report.medido} · el día empieza a las ${report.inicioDia}:00 · freno de fondo ${report.freno ? "encendido" : "apagado"}`,
    ...(report.gasto === null
      ? []
      : [
          report.gasto.activo
            ? `gasto abierto hasta ${report.gasto.hasta}: Opus y Sonnet también en las Ultra`
            : `gasto cerrado (fecha puesta: ${report.gasto.hasta})`,
        ]),
    ...lines,
    ...(report.atascos === null
      ? ["atascos: la cola no se pudo leer"]
      : report.atascos.map(
          (a) =>
            `atasco: ${a.cuenta} retiene ${a.hilo} (${a.modelo}) ${a.minutos} min; ${a.libres.length === 0 ? `sin cuenta libre para ${a.modelo}${a.vuelve === undefined ? "" : ` hasta ${a.vuelve}`}` : `libres: ${a.libres.join(", ")}`}${a.proyectoOcupado ? "; proyecto con otro hilo en marcha" : ""}`,
        )),
    ...(report.esperas ?? []).map(
      (e) =>
        `espera: ${e.hilo} (${e.modelo ?? "sin modelo"}) ${e.minutos} min, la retiene ${e.quien}${e.motivo === undefined ? "" : `: ${e.motivo}`}`,
    ),
    ...(report.esperandoTeam === null
      ? ["esperando Team: la cola no se pudo leer"]
      : report.esperandoTeam.map((e) => `esperando Team: ${e.hilo} (${e.modelo}) ${e.minutos} min`)),
    ...report.sinSesion.map((m) => `sin sesión: ${m.cuenta} en ${m.nombreMaquina} hasta ${m.hasta}`),
    ...report.red.map((r) => `red: ${r.nombre} (${r.motivo}) desde ${r.desde} hasta ${r.hasta}`),
    ...(report.corre === undefined ? [] : [`recuento nuevo (solo mira): ${correText(report.corre)}`]),
    "",
  ].join("\n");
}

/** HealthReport.corre with its times told; apart, so that its failure is only its own. */
export function correReport(
  corre: { tabla: Turno[]; diferencias: Diferencia[] } | null,
): Exclude<HealthReport["corre"], undefined> {
  if (corre === null) return null;
  return { ...corre, tabla: corre.tabla.map((t) => ({ ...t, desde: isoInZone(t.desde) })) };
}
function correText(corre: NonNullable<HealthReport["corre"]> | null): string {
  if (corre === null) return "sin datos (los turnos en marcha aún no se han contado, o falló: mira el registro)";
  const n = (estado: Turno["estado"]) => corre.tabla.filter((t) => t.estado === estado).length;
  return `${n("visto")} vistos, ${n("sin comprobar")} sin comprobar, ${n("sin plaza")} sin plaza, ${corre.diferencias.length} distintos`;
}
