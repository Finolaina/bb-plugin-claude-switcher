#!/usr/bin/env python3
"""Mutantes de `spendUntil` (0.2.57). Cada uno rompe una línea en una copia del árbol y sus pruebas deben fallar.

Uso: python3 -I docs/gasto-con-fecha-2026-12-22/mutantes.py <carpeta-de-trabajo>
No toca el repo: copia los ficheros versionados a <carpeta-de-trabajo>/mN y enlaza node_modules. Sale 1 si alguno vive,
2 si un ancla no aparece exactamente una vez o si la copia sin mutar no está en verde.
"""
import os
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
P, S, V, H = "src/policy.ts", "src/switch.ts", "server.ts", "src/health.ts"
MUTANTES = [
    ("corte de la fecha", P, "spend.at < spend.until &&", "spend.at <= spend.until &&"),
    ("umbral 100", P, "spend.room < 100 &&", "true &&"),
    ("solo Opus y Sonnet", P, "/^(opus|sonnet)$/i.test(options.preferredModel) &&", "true &&"),
    ("Sonnet también", P, "/^(opus|sonnet)$/i", "/^(opus)$/i"),
    ("corte del hueco", P, "room >= options.spend!.room", "room > options.spend!.room"),
    ("hueco configurado, no el de la espera", P, "room >= options.spend!.room", "room >= options.opusOverflowRoom!"),
    ("la Ultra se abre", P, "  if (opensToSpend(account, options)) return false;\n", ""),
    ("Fable agotado compite", P, "(opensToSpend(account, options) ||\n        reserveSpentTillWeekly(account, options.reserveModel!))", "opensToSpend(account, options)"),
    ("peso de la Team", P, "left * TEAM_POINT_IN_ULTRA", "left"),
    ("todo lo que queda con Fable agotado", P, "? left\n        : (opusRoom", "? 0\n        : (opusRoom"),
    ("lectura obsoleta", P, "reset <= at || account.stale === true", "reset <= at"),
    ("por hora", P, "return points / ((reset - at) / 3_600_000);", "return points;"),
    ("ritmo primero", P, "-spendRate(account, options),", "spendRate(account, options),"),
    ("sesión al 75 %", P, "sessionQuarter(account) >= 3 ? 1 : 0,\n      0,", "sessionQuarter(account) > 3 ? 1 : 0,\n      0,"),
    ("sin zona", P, "(Z|[+-]\\d{2}:\\d{2})$/", "(Z|[+-]\\d{2}:\\d{2})?$/"),
    ("espera antes del turno, a la hora de envío", S, "judgedAt(options, Math.max(at, input.now) + RESET_BUFFER_MS);", "judgedAt(options, sendBy);"),
    ("espera tras un fallo, a la hora de envío", S, "judgedAt(options, sendTime(at, input));", "judgedAt(options, sendBy);"),
    ("marcas en el rescate", S, "stuck && !spendingNow(options) ? null", "stuck ? null"),
    ("cola sin marcadas", V, "measuredAccounts(model).filter((a) => free(a.name));", "measuredAccounts(model);"),
    ("cambio anticipado sin marcadas", V, "if (limitedUntil(usage.name, model, projectId) !== null) return false;", "if (sessionLostOn(usage.name, projectId) !== null) return false;"),
    ("se mira otra vez antes de escribir", V, "        stillValid: () => current.autoSwitch && decide(decision.account).kind === \"move\",\n", ""),
    ("fallo: se mira otra vez", V, "stillValid: () => (!stuck || current.autoSwitch) && (decision.kind === \"wait\" || standing()),", ""),
    ("mira la marca nueva", V, "      (limitedUntil(name, model, projectId) ?? 0) <= mark && spending() === open;", "      spending() === open;"),
    ("mira la fecha", V, " <= mark && spending() === open;", " <= mark;"),
    ("marca antes que la lectura", V, "    if (limitedUntil(name, model, projectId) !== null) return true;\n    if (usage === undefined || usage.unknown === true) return false;", "    if (usage === undefined || usage.unknown === true) return false;\n    if (limitedUntil(name, model, projectId) !== null) return true;"),
    ("Ultra marcada sin alternativa", V, "    if (limitedUntil(name, model, projectId) !== null) return true;\n    if (usage === undefined || usage.unknown === true) return false;", "    if (usage === undefined || usage.unknown === true) return false;\n    if (usage.team === true && limitedUntil(name, model, projectId) !== null) return true;"),
    ("Ultra agotada sin alternativa", V, "    if (usage === undefined || usage.unknown === true) return false;\n    const settled = settle(usage, deps.now());\n    return !(", "    if (usage === undefined || usage.unknown === true || usage.team !== true) return false;\n    const settled = settle(usage, deps.now());\n    return !("),
    ("Fable espera a la marcada", V, "(heldModel(model) ? limitedUntil(account, model, projectId) : sessionLostOn(account, projectId)) === null", "limitedUntil(account, model, projectId) === null"),
    ("cola sin Team sin leer marcadas", V, "unreadTeams: unreadTeams(model).filter(free),", "unreadTeams: unreadTeams(model),"),
    ("rescate: se mira otra vez", V, "          current.autoSwitch &&\n          standing() &&\n", "          current.autoSwitch &&\n"),
    ("rescate: cambio automático apagado", V, "          current.autoSwitch &&\n          standing() &&\n", "          standing() &&\n"),
    ("espera adelantada: se mira otra vez", V, "stillValid: () => current.autoSwitch && standing() && freeSeats(to) > 0,", "stillValid: () => current.autoSwitch && freeSeats(to) > 0,"),
    ("espera adelantada: cambio automático apagado", V, "stillValid: () => current.autoSwitch && standing() && freeSeats(to) > 0,", "stillValid: () => standing() && freeSeats(to) > 0,"),
    ("cuenta del proyecto ilegible", V, "heldOff(a.name, model, thread.projectId) || teamOut(a.name, model, thread.projectId),", "heldOff(a.name, model, thread.projectId),"),
    ("Team a medias y vieja", S, "        ...(read?.stale === true ? { stale: true } : {}),\n", ""),
    ("vista previa tras cambiar las cuentas", V, "            if (accounts.length === 0) await discover();\n            const out = spendPreview();", "            const out = spendPreview();"),
    ("umbral 100 en health", V, "now < spendDate && current.opusOverflowRoom < 100;", "now < spendDate;"),
    ("Team sin leer en la vista previa", V, "[known.filter((a) => !afterTeams(a, options)), unread, known", "[known.filter((a) => !afterTeams(a, options)), known"),
    ("grupos de la vista previa", V, "[known.filter((a) => !afterTeams(a, options)), unread, known.filter((a) => afterTeams(a, options))]", "[[...known, ...unread]]"),
    ("rechazo mientras se comparten", V, "      !refusing(name) &&\n      (limitedUntil", "      (limitedUntil"),
    ("la fecha solo cuenta para quien la usa", V, "const spending = () => spendingNow({ preferredModel: model, ...reserveOf(projectId) });", "const spending = () => spendOpen(deps.now());"),
    ("una espera no se descarta", V, "stillValid: () => (!stuck || current.autoSwitch) && (decision.kind === \"wait\" || standing()),", "stillValid: () => limitedUntil(decision.account, model, projectId) === null && spendOpen(deps.now()),"),
    ("espera adelantada: última plaza", V, "standing() && freeSeats(to) > 0,", "standing(),"),
    ("rescate: última plaza", V, "          freeSeats(decision.account) > 0 &&\n", ""),
    ("hilo en error: cambio automático apagado al escribir", V, "(!stuck || current.autoSwitch) && (decision", "(decision"),
    ("hilo en error: apagado, no se reintenta", V, "        // there), at once unless it was to wait (GASTO-R4-001).\n        if (stuck && !current.autoSwitch) return;\n", ""),
    ("una espera descartada conserva su hora", V, "\"Retrying: the project stays on its account for now\",\n          sendAt,", "\"Retrying: the project stays on its account for now\",\n          undefined,"),
    ("la plaza de quien no puede correr se suelta", V, "          releaseSeat(thread.id, `it cannot run ${model} there now`);", "          void 0;"),
    ("cambio automático apagado", V, "stillValid: () => current.autoSwitch && decide", "stillValid: () => decide"),
    ("aviso de Opus en una marcada", S, "  if (markedOut(input, input.currentAccount)) return null;\n", ""),
    ("día que no existe", P, "Number.isNaN(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day", "Number.isNaN(midnight)"),
    ("umbral del modo en el servidor", V, "spend: { until: spendDate, room: current.opusOverflowRoom, at: deps.now() }", "spend: { until: spendDate, room: -Infinity, at: deps.now() }"),
    ("cambio del ajuste en caliente", V, "    if (next.spendUntil !== current.spendUntil) spendDate = readSpendDate(next.spendUntil);\n", ""),
    ("health activo", V, "spendDate !== null && now < spendDate && current.opusOverflowRoom < 100;", "spendDate !== null && current.opusOverflowRoom < 100;"),
    ("texto de la Team con el modo abierto", H, 'report.gasto?.activo === true ? "" : ": va primero"', '": va primero"'),
]
# `spend` reenviado: decideSwitch, decidePlacement, reserveWait, placedOn y decideAhead, en ese orden en el fichero.
REENVIOS = ["decideSwitch", "decidePlacement", "reserveWait", "placedOn", "decideAhead"]


def copia(base, n):
    d = os.path.join(base, f"m{n}")
    if os.path.exists(d):
        sys.exit(f"{d} ya existe: usa una carpeta vacía")
    for f in subprocess.check_output(["git", "-C", REPO, "ls-files"], text=True).splitlines():
        if f.startswith(("dist/", "docs/")):
            continue
        os.makedirs(os.path.dirname(os.path.join(d, f)), exist_ok=True)
        shutil.copy2(os.path.join(REPO, f), os.path.join(d, f))
    os.symlink(os.path.join(REPO, "node_modules"), os.path.join(d, "node_modules"))
    return d


def pruebas(d):
    r = subprocess.run(
        ["node_modules/.bin/vitest", "run", "src/gasto-con-fecha.test.ts", "src/gasto-con-fecha-switch.test.ts", "src/health.test.ts"],
        cwd=d, capture_output=True, text=True, timeout=120)
    if r.returncode != 0:
        return "muerto", r.stdout
    r = subprocess.run(["node_modules/.bin/vitest", "run", "server.test.ts", "-t", "spendUntil"], cwd=d, capture_output=True, text=True, timeout=180)
    return ("muerto" if r.returncode != 0 else "VIVO"), r.stdout


def main():
    base = os.path.abspath(sys.argv[1])
    casos = [("sin mutar", None, None)]
    for nombre, fichero, a, b in MUTANTES:
        with open(os.path.join(REPO, fichero), encoding="utf-8") as fh:
            s = fh.read()
        if s.count(a) != 1:
            print(f"ANCLA «{nombre}»: {s.count(a)} veces en {fichero}")
            return 2
        casos.append((nombre, fichero, s.replace(a, b)))
    with open(os.path.join(REPO, S), encoding="utf-8") as fh:
        s = fh.read()
    trozos = s.split("spend: input.spend,")
    if len(trozos) != len(REENVIOS) + 1:
        print(f"REENVÍOS: {len(trozos) - 1}")
        return 2
    for i, nombre in enumerate(REENVIOS):
        t = [x + ("" if k == len(trozos) - 1 else "" if k == i else "spend: input.spend,") for k, x in enumerate(trozos)]
        casos.append((f"spend no llega a {nombre}", S, "".join(t)))

    def uno(x):
        n, (nombre, fichero, texto) = x
        d = copia(base, n)
        if fichero is not None:
            with open(os.path.join(d, fichero), "w", encoding="utf-8") as fh:
                fh.write(texto)
        return nombre, pruebas(d)[0]

    with ThreadPoolExecutor(6) as p:
        res = list(p.map(uno, enumerate(casos)))
    for nombre, r in res:
        print(f"{r:7} {nombre}")
    if res[0][1] != "VIVO":
        print("la copia sin mutar no está en verde: nada de lo de arriba vale")
        return 2
    vivos = [n for n, r in res[1:] if r == "VIVO"]
    print(f"{len(res) - 1 - len(vivos)} de {len(res) - 1} muertos")
    return 1 if vivos else 0


if __name__ == "__main__":
    sys.exit(main())
