// Repeats a real week, turn by turn, with the rules of 0.2.57 (their own
// functions: decidePlacement, decideAhead) and with the calculation of
// src/balance.ts, and counts what each loses. Nothing here runs in the plugin.
//
//   npx rolldown scripts/simulador/simular.ts --platform node --format esm -o /tmp/x/simular.mjs
//   node /tmp/x/simular.mjs carga.json [escenario]
//
// `carga.json` (not in the repo: it is public) comes from bb's log and the
// machines' transcripts: per turn, its thread, project, model, start, length
// and list price spent in each 5 minutes. See docs/algoritmo-2026-12-25.
import { readFileSync } from "node:fs";
import { learnRates, placeThread, type RateSample, type Tuning } from "../../src/balance.js";
import type { AccountUsage } from "../../src/policy.js";
import { chooseAccount } from "../../src/policy.js";
import { decideAhead, decidePlacement } from "../../src/switch.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const WEEK = 168 * HOUR;

interface Turno { t: string; p: string; m: string; s: number; d: number; c: [number, number, number][]; ctx: number }
interface Carga { T0: number; T1: number; turnos: Turno[]; suelto: Record<string, [number, number][]> }

/** $ of list per point: general weekly for Opus, for Fable, and Fable's own window (18-25 Dec 2026, cuenta nuestra). */
const PESO = {
  normal: { ultra: { opus: 40, fable: 22.5, own: 11.5 }, team: { opus: 21.5, fable: 11, own: 5.5 } },
  mitad: { ultra: { opus: 69, fable: 45, own: 23 }, team: { opus: 37, fable: 23, own: 11.8 } },
};
/** A Team seat's point in points of an Ultra: 37/69 and 21.5/40 of PESO, in Opus. */
const PUNTO_TEAM = 0.54;
/** Weekly of a Team seat a whole session spends. */
const SESION_SEMANAL = 10.5;

const lunes = (dia: number, hora: number) => (dia * 24 + hora) * HOUR;
/** Weekly resets, from Monday 00:00 in Madrid (GASTO.md, inventory). */
const CUENTAS: { name: string; team: boolean; reset: number }[] = [
  { name: "siloeads", team: false, reset: lunes(4, 12) },
  { name: "mariscal", team: false, reset: lunes(5, 11) },
  { name: "aitor", team: false, reset: lunes(6, 18) },
  { name: "ultra4", team: false, reset: lunes(6, 19) },
  { name: "ganaresenas", team: false, reset: lunes(6, 22) },
  { name: "joytorm", team: false, reset: lunes(0, 9) },
  { name: "viaulab", team: false, reset: lunes(2, 1) },
  { name: "team2", team: true, reset: lunes(0, 17) },
  { name: "team4", team: true, reset: lunes(0, 17) },
  { name: "team3", team: true, reset: lunes(1, 10) },
  { name: "team5", team: true, reset: lunes(3, 7) },
  { name: "team1", team: true, reset: lunes(3, 12) },
];
const LUNES0 = Date.parse("2026-12-14T00:00:00+01:00");

interface Cuenta {
  name: string; team: boolean;
  weekly: number; own: number; session: number;
  weeklyReset: number; sessionReset: number | null;
  /** What the last read said. */
  read: AccountUsage;
  sessionReads: { at: number; v: number }[];
}
interface Vivo { turno: Turno; at: number; i: number; start: number; account: string; waitFrom: number | null; model: string }
interface Hilo { account: string | null; lastEnd: number | null; movedAt: number | null; busy: boolean; next: Turno[]; ctx: number }

export interface Resultado {
  politica: string;
  perdidoUltra: number; perdidoTeam: number; perdido: number;
  cortes: number; movCaliente: number; movTotal: number; releido: number;
  espera: number; esperas: number; gastado: number; agotadas: number; sobra: number;
  /** Moves with a warm cache, by reason. */
  porque: Record<string, number>;
}

export function simular(
  carga: Carga,
  politica: "reglas" | "calculo",
  o: { escala: number; semanas: number; peso: keyof typeof PESO; plazas: [number, number]; spend?: boolean; tuning?: Partial<Tuning> },
): Resultado {
  const peso = PESO[o.peso];
  const inicio = carga.T0;
  const largo = carga.T1 - carga.T0;
  const fin = inicio + largo * o.semanas;
  let now = inicio;
  const cuentas = new Map<string, Cuenta>();
  for (const c of CUENTAS) {
    let reset = LUNES0 + c.reset;
    while (reset <= inicio) reset += WEEK;
    // As it would be midway through its week, spent evenly at 70 %.
    const weekly = Math.min(95, 70 * (1 - (reset - inicio) / WEEK));
    const cuenta: Cuenta = {
      name: c.name, team: c.team, weekly, own: weekly * 0.7, session: 0,
      weeklyReset: reset, sessionReset: null, read: null as never, sessionReads: [],
    };
    cuentas.set(c.name, cuenta);
  }
  const vivos = new Set<Vivo>();
  /** Those with a seat: the ones that wait can be thousands. */
  const corriendo = new Set<Vivo>();
  const enCuenta = (name: string) => { let n = 0; for (const v of corriendo) if (v.account === name) n += 1; return n; };
  const cap = (c: Cuenta) => (c.team ? o.plazas[1] : o.plazas[0]);
  const leer = (c: Cuenta) => {
    c.read = {
      name: c.name, blocked: false, ...(c.team ? { team: true as const } : {}),
      session: c.team
        ? { usedPercent: Math.min(100, Math.floor(c.session)), resetsAt: c.sessionReset }
        : { usedPercent: 0, resetsAt: null, absent: true },
      weekly: { usedPercent: Math.min(100, Math.floor(c.weekly)), resetsAt: c.weeklyReset },
      models: { Fable: { usedPercent: Math.min(100, Math.floor(c.own)), resetsAt: c.weeklyReset } },
    };
    c.sessionReads.push({ at: now, v: c.session });
    while (c.sessionReads[0]!.at < now - 30 * MIN) c.sessionReads.shift();
  };
  const muestras: RateSample[] = [];
  const r: Resultado = { politica, perdidoUltra: 0, perdidoTeam: 0, perdido: 0, cortes: 0, movCaliente: 0, movTotal: 0, releido: 0, espera: 0, esperas: 0, gastado: 0, agotadas: 0, sobra: 0, porque: {} };
  const hilos = new Map<string, Hilo>();
  const hilo = (t: string) => { let h = hilos.get(t); if (!h) hilos.set(t, (h = { account: null, lastEnd: null, movedAt: null, busy: false, next: [], ctx: 0 })); return h; };

  // ---- 0.2.57: by project ----------------------------------------------
  const proyectos = new Map<string, { account: string | null; excursion: string | null; moved: number }>();
  const enProyecto = (p: string, menos: Vivo | null) => { let n = 0; for (const v of corriendo) if (v !== menos && v.turno.p === p) n += 1; return n; };
  const sinPlaza = (name: string) => cap(cuentas.get(name)!) - enCuenta(name);
  const usos = () => [...cuentas.values()].map((c) => c.read);
  function porReglas(v: Vivo): string | null {
    const p = v.turno.p;
    let e = proyectos.get(p);
    if (!e) proyectos.set(p, (e = { account: null, excursion: null, moved: -Infinity }));
    const model = v.model;
    const libre = (a: AccountUsage) => a.session.usedPercent < 100 && a.weekly.usedPercent < 100 && (a.models[model]?.usedPercent ?? 0) < 100;
    const base = {
      preferredModel: model, reserveModel: "Fable", reserveSpareUpTo: 50, reserveShare: 0.5, opusOverflowRoom: 15, now,
      noTeamTakes: () => !usos().some((a) => a.team && libre(a) && sinPlaza(a.name) > 0),
      ...(o.spend ? { spend: { until: Infinity, room: 15, at: now } } : {}),
    };
    if (e.account === null) {
      e.account = chooseAccount(usos(), { ...base, preferredModel: "Fable", freeSeats: sinPlaza })?.account ?? "mariscal";
    }
    const otros = enProyecto(p, v);
    const lleno = sinPlaza(e.account) <= 0;
    const seatsFull = lleno && (otros === 0 || now - e.moved > 10 * MIN);
    const d = decidePlacement({
      ...base, currentAccount: e.account, isNew: false, accounts: usos(), freeSeats: sinPlaza,
      excursionFrom: model === "Fable" ? e.excursion : null, seatsFull, aheadThreshold: model === "Fable" ? 0 : 95,
      projectSeats: otros + 1, projectSeated: otros > 0, roomMoveGap: 20, movedRecently: now - e.moved <= 10 * MIN,
      justMovedHere: now - e.moved <= 10 * MIN,
    });
    if (d.kind === "move") {
      if (d.why === "current-reserved" && e.excursion === null) e.excursion = e.account;
      if (d.why === "back-from-excursion") e.excursion = null;
      if (d.why === "current-full" || d.why === "fable-room") e.moved = now;
      e.account = d.account;
      return d.account;
    }
    if (d.why === "current-reserved") return null;
    const aqui = cuentas.get(e.account)!.read;
    return libre(aqui) && sinPlaza(e.account) > 0 ? e.account : null;
  }
  function trasTurno(v: Vivo) {
    if (politica !== "reglas" || v.model === "Fable") return;
    const e = proyectos.get(v.turno.p)!;
    const d = decideAhead({
      currentAccount: e.account!, accounts: usos(), preferredModel: v.model, reserveModel: "Fable", reserveSpareUpTo: 50,
      reserveShare: 0.5, opusOverflowRoom: 15, noTeamTakes: () => false, threshold: 95, freeSeats: sinPlaza, now,
      ...(o.spend ? { spend: { until: Infinity, room: 15, at: now } } : {}),
    });
    if (d.kind === "move") e.account = d.account;
  }

  // ---- The calculation: by thread --------------------------------------
  let rates = learnRates([], () => false, now);
  let ultimoPorque = "";
  function porCalculo(v: Vivo): string | null {
    const h = hilo(v.turno.t);
    const d = placeThread(
      [...cuentas.values()].map((c) => {
        // As sessionPace in server.ts: between two reads, never what was spent since the last.
        const [a, b] = [c.sessionReads[0], c.sessionReads.at(-1)];
        const ritmo = a !== undefined && b !== undefined && b.at - a.at >= 5 * MIN ? Math.max(0, ((b.v - a.v) * HOUR) / (b.at - a.at)) : null;
        return { usage: c.read, threads: enCuenta(c.name), free: sinPlaza(c.name), sessionPace: ritmo };
      }),
      h.account === null ? null : { account: h.account, lastTurnAt: h.lastEnd, movedAt: h.movedAt },
      { model: v.model, reserveModel: "Fable", now, rates, tuning: o.tuning },
    );
    ultimoPorque = d.why;
    return d.account;
  }

  // ---- The clock --------------------------------------------------------
  type Ev = { at: number; n: number; f: () => void };
  const cola: Ev[] = [];
  let seq = 0;
  const en = (at: number, f: () => void) => {
    const e = { at, n: seq++, f };
    let i = cola.length;
    cola.push(e);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (cola[p]!.at < at || (cola[p]!.at === at && cola[p]!.n < e.n)) break;
      cola[i] = cola[p]!; i = p;
    }
    cola[i] = e;
  };
  const saca = (): Ev | undefined => {
    const top = cola[0];
    const ult = cola.pop();
    if (top === undefined || ult === undefined || cola.length === 0) return top;
    let i = 0;
    for (;;) {
      let k = 2 * i + 1;
      if (k >= cola.length) break;
      const b = cola[k + 1];
      if (b !== undefined && (b.at < cola[k]!.at || (b.at === cola[k]!.at && b.n < cola[k]!.n))) k += 1;
      if (ult.at < cola[k]!.at || (ult.at === cola[k]!.at && ult.n < cola[k]!.n)) break;
      cola[i] = cola[k]!; i = k;
    }
    cola[i] = ult;
    return top;
  };
  const cobra = (c: Cuenta, usd: number, usdFable: number) => {
    const w = c.team ? peso.team : peso.ultra;
    const pts = (usd - usdFable) / w.opus + usdFable / w.fable;
    c.weekly += pts;
    c.own += usdFable / w.own;
    r.gastado += pts * (c.team ? PUNTO_TEAM : 1);
    if (c.team) {
      if (c.sessionReset === null) c.sessionReset = now + 5 * HOUR;
      c.session += (pts * 100) / SESION_SEMANAL;
    }
  };
  const puede = (c: Cuenta, model: string) => c.weekly < 100 && c.session < 100 && (model !== "Fable" || c.own < 100);
  function coloca(v: Vivo) {
    const h = hilo(v.turno.t);
    const a = politica === "reglas" ? porReglas(v) : porCalculo(v);
    if (a === null) {
      if (v.waitFrom === null || v.waitFrom < 0) { v.waitFrom = now; r.esperas += 1; }
      if (now < fin) en(now + MIN, () => coloca(v));
      return;
    }
    // What waited goes on later by as much, before its next spend is set (Codex BAL-022).
    if (v.waitFrom !== null && v.waitFrom >= 0) {
      r.espera += (now - v.waitFrom) / HOUR;
      v.at += now - v.waitFrom;
    }
    v.waitFrom = null;
    v.account = a;
    corriendo.add(v);
    if (h.account !== null && h.account !== a) {
      r.movTotal += 1;
      h.movedAt = now;
      if (h.lastEnd !== null && now - h.lastEnd < HOUR) {
        r.movCaliente += 1;
        r.porque[ultimoPorque] = (r.porque[ultimoPorque] ?? 0) + 1;
        const usd = v.turno.ctx;
        r.releido += usd;
        cobra(cuentas.get(a)!, usd, v.model === "Fable" ? usd : 0);
      }
    }
    h.account = a;
    v.start = now;
    sigue(v);
  }
  function sigue(v: Vivo) {
    const c = v.turno.c[v.i];
    const hasta = c === undefined ? v.turno.d : c[0] * 1000;
    en(Math.max(now, v.at + hasta), () => {
      const cuenta = cuentas.get(v.account)!;
      if (c === undefined) {
        vivos.delete(v);
        corriendo.delete(v);
        const h = hilo(v.turno.t);
        h.busy = false; h.lastEnd = now;
        trasTurno(v);
        const n = h.next.shift();
        if (n) empieza(n);
        return;
      }
      if (!puede(cuenta, v.model)) {
        // Cut: the account is read at once, and the turn goes on elsewhere.
        r.cortes += 1;
        leer(cuenta);
        hilo(v.turno.t).lastEnd = now;
        v.waitFrom = -1;
        corriendo.delete(v);
        coloca(v);
        return;
      }
      cobra(cuenta, c[1], c[2]);
      v.i += 1;
      sigue(v);
    });
  }
  function empieza(turno: Turno) {
    const h = hilo(turno.t);
    if (h.busy) { h.next.push(turno); return; }
    h.busy = true;
    const v: Vivo = { turno, at: now, i: 0, start: now, account: "", waitFrom: -1, model: turno.m[0]!.toUpperCase() + turno.m.slice(1) };
    vivos.add(v);
    coloca(v);
  }
  for (const c of cuentas.values()) {
    leer(c);
    const vence = () => {
      const perdido = Math.max(0, 100 - c.weekly);
      if (c.team) r.perdidoTeam += perdido; else r.perdidoUltra += perdido;
      c.weekly = 0; c.own = 0; c.weeklyReset += WEEK;
      leer(c);
      en(c.weeklyReset, vence);
    };
    en(c.weeklyReset, vence);
  }
  const lee = () => {
    for (const c of cuentas.values()) {
      if (c.sessionReset !== null && c.sessionReset <= now) { c.session = 0; c.sessionReset = null; c.sessionReads = []; }
      leer(c);
      if (c.read.weekly.usedPercent >= 100 || c.read.session.usedPercent >= 100) r.agotadas += 1 / 12;
      muestras.push({ at: now, account: c.name, threads: enCuenta(c.name), weekly: c.read.weekly.usedPercent, reserved: c.read.models.Fable!.usedPercent });
    }
    while (muestras.length > 12 * 12 * 25) muestras.splice(0, 12 * 12);
    if (Math.round((now - inicio) / (5 * MIN)) % 6 === 0) rates = learnRates(muestras, (n) => cuentas.get(n)!.team, now);
    if (now < fin) en(now + 5 * MIN, lee);
  };
  en(inicio, lee);
  const copias = Math.floor(o.escala);
  const resto = o.escala - copias;
  for (let w = 0; w < o.semanas; w += 1)
    for (const [k, t] of carga.turnos.entries()) {
      const mete = (sufijo: string, desplaza: number) => {
        const s = (t.s + desplaza) % largo;
        const turno = { ...t, t: `${t.t}${sufijo}${w}`, p: t.p + sufijo };
        en(inicio + w * largo + s, () => empieza(turno));
      };
      for (let n = 0; n < copias; n += 1) mete(`#${n}`, n * 5 * HOUR);
      // A fixed share of the threads, by their name.
      if (parseInt(t.t.slice(0, 4), 16) / 65536 < resto) mete("#r", 11 * HOUR);
      void k;
    }
  for (let w = 0; w < o.semanas; w += 1)
    for (const [a, l] of Object.entries(carga.suelto)) {
      const c = cuentas.get(a);
      if (c) for (const [s, usd] of l) en(inicio + w * largo + s, () => cobra(c, usd * o.escala, 0));
    }
  for (let e = saca(); e !== undefined && e.at <= fin; e = saca()) { now = e.at; e.f(); }
  for (const v of vivos) if (v.waitFrom !== null && v.waitFrom >= 0) r.espera += (fin - v.waitFrom) / HOUR;
  for (const c of cuentas.values()) r.sobra += Math.max(0, 100 - c.weekly) * (c.team ? PUNTO_TEAM : 1);
  r.perdido = r.perdidoUltra + r.perdidoTeam * PUNTO_TEAM;
  return r;
}

const fichero = process.argv[2];
if (fichero !== undefined) {
  const carga = JSON.parse(readFileSync(fichero, "utf8")) as Carga;
  const fila = (n: string, r: Resultado) =>
    console.log(
      [n.padEnd(34), r.perdido.toFixed(0), `${r.perdidoUltra.toFixed(0)}+${r.perdidoTeam.toFixed(0)}`, r.cortes, r.movCaliente, r.movTotal, r.espera.toFixed(1), r.esperas, r.releido.toFixed(0), r.gastado.toFixed(0), r.agotadas.toFixed(0), r.sobra.toFixed(0), JSON.stringify(r.porque)].join(" | "),
    );
  console.log("caso | perdido (pts de Ultra) | Ultra+Team | cortes | mov. con caché | mov. | horas de espera | esperas | $ releídos | gastado | h agotadas | sobra al final | por qué");
  const variantes: Record<string, Partial<Tuning>> = JSON.parse(process.argv[3] ?? '{"cálculo":{}}');
  const solo = process.argv[5];
  for (const peso of (solo === undefined ? ["mitad", "normal"] : [solo]) as (keyof typeof PESO)[])
    for (const escala of (process.argv[4] ?? "1,1.5,2").split(",").map(Number)) {
      const caso = `${peso} ×${escala}`;
      const comun = { escala, semanas: 2, peso } as const;
      if (process.argv[6] !== "calculo") {
        fila(`${caso} reglas`, simular(carga, "reglas", { ...comun, plazas: [10, 5] }));
        fila(`${caso} reglas+spend`, simular(carga, "reglas", { ...comun, plazas: [16, 5], spend: true }));
        // The calculation's own seats: what is left between them is how each chooses.
        fila(`${caso} reglas+spend 16/7`, simular(carga, "reglas", { ...comun, plazas: [16, 7], spend: true }));
      }
      for (const [n, tuning] of Object.entries(variantes)) fila(`${caso} ${n}`, simular(carga, "calculo", { ...comun, plazas: [16, 7], tuning }));
    }
}
