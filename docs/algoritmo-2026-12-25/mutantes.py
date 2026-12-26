#!/usr/bin/env python3
"""Mutantes del cálculo único (0.3.0). Cada uno rompe una línea en una copia del árbol y sus pruebas deben fallar.

Uso: python3 -I docs/algoritmo-2026-12-25/mutantes.py <carpeta-de-trabajo>
SOLO="nombre|nombre" pasa solo esos. No toca el repo: copia los ficheros versionados a <carpeta-de-trabajo>/mN y enlaza node_modules. Sale 1 si alguno vive,
2 si un ancla no aparece exactamente una vez o si la copia sin mutar no está en verde.
"""
import os
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
B, V, A, W, U = "src/balance.ts", "server.ts", "src/atascos.ts", "src/seats.ts", "src/ui.ts"
MUTANTES = [
    ("sobra antes que justa", B, "TIERS[a.tier] - TIERS[b.tier] ||", "0 ||"),
    ("primero el reinicio más cercano", B, '(a.tier === "spare" ? a.hours - b.hours : 0) ||', '(a.tier === "spare" ? b.hours - a.hours : 0) ||'),
    ("horas en el gasto", B, "- kept) / (rate * hours);", "- kept) / rate;"),
    ("lo que Fable puede gastar", B, "- usage.weekly.usedPercent - kept)", "- usage.weekly.usedPercent)"),
    ("tope de la reserva por horas", B, "(rates.reserved * hours) / carriers,", "Infinity,"),
    ("ventana propia del modelo", B, "if (byOwn < needed) {", "if (false) {"),
    ("los hilos que ya hay", B, "needed >= threads + 1", "needed >= 1"),
    ("sesión a punto de cortar", B, "return end >= 100;", "return false;"),
    ("la sesión cuenta sus hilos", B, "Math.max(sessionPace, perThread * threads) + perThread", "sessionPace + perThread"),
    ("la sesión cuenta lo medido", B, "Math.max(sessionPace, perThread * threads)", "(perThread * threads)"),
    ("semana casi agotada", B, ">= t.spentAt && needed < threads + 1", ">= 101 && needed < threads + 1"),
    ("caché caliente se queda", B, "now - place.lastTurnAt >= t.cacheMs)", "true)"),
    ("descanso tras moverse", B, "now - place.movedAt < t.restMs) return stay;", "false) return stay;"),
    ("caduca pronto", B, "s.hours * HOUR <= t.soonMs;", "true;"),
    ("con sobrante no sale", B, 'if (here.tier !== "spare" && !here.unread) {', "if (!here.unread) {"),
    ("sin leer no suelta sus hilos", B, '"spare" && !here.unread) {', '"spare") {'),
    ("sale hacia una con sobrante", B, '(s) => s.tier === "spare" && !s.session', "(s) => !s.session"),
    ("no sale hacia una con sesión", B, '"spare" && !s.session && s.hours', '"spare" && s.hours'),
    ("solo si se reinicia antes", B, "s.hours < here.hours && ", ""),
    ("y en menos de tres días", B, " && s.hours * HOUR < t.soonerMs,", ","),
    ("plan sin saber, con sesión", B, "usage.team === true || usage.session.absent !== true", "usage.team === true"),
    ("proceso heredado, en cada refresco", V, "        await countTurns();\n", ""),
    ("y en el que se pide a mano", V, "      await refreshAll();\n      await countTurns();\n", "      await refreshAll();\n"),
    ("el proceso más nuevo, no otro", V, 'started[started.findIndex((r) => r.type === "thread/identity") - 1]', 'started.find((r, i) => r.type === "provider.env-resolved" && started[i + 1]?.type === "thread/identity")'),
    ("solo con el turno empezado", V, 'if (turn?.type !== "turn/started") return undefined;', ""),
    ("bb da 100 eventos como mucho", V, 'limit: "100" }', 'limit: "200" }'),
    ("proceso sin variable, la cuenta por defecto", V, "if (own === undefined) return current.defaultAccountName;", "if (own === undefined) return undefined;"),
    ("el mismo turno", V, "seats.turnOf(threadId) === turn &&", ""),
    ("su arranque ya leído", V, "            !starting.has(threadId) &&\n", ""),
    ("no lo que colocó un reparto", V, "            (told === undefined || (told.asked === true && told.seen !== true))\n", "            true\n"),
    ("lo visto no lo pisa una respuesta tardía", V, "      if (!seen()) given.set(", "      given.set("),
    ("ni la guarda en otra cuenta", V, "      if (seen()) return;\n", ""),
    ("y se guarda aunque no hubiera nada", V, "        runningSeats.set(threadId, key);\n        storeRunning();\n        // Standing", "        if (runningSeats.has(threadId)) runningSeats.set(threadId, key);\n        storeRunning();\n        // Standing"),
    ("lo dicho a mitad de turno se contrasta", V, "(told === undefined || (told.asked === true && told.seen !== true))", "told === undefined"),
    ("un oculto sigue a su proyecto", V, "        if (notTheUsersThread(thread) === null) {\n          placedThreads.set(threadId, { account,", "        if (true) {\n          placedThreads.set(threadId, { account,"),
    ("con la hora de su turno", V, "projectId, lastTurnAt: at, movedAt: null }", "projectId, lastTurnAt: null, movedAt: null }"),
    ("visto en su proceso, no vuelve al proyecto", V, "home.bare || seen()) {", "home.bare) {"),
    ("parado, sigue parado", W, "    seat.account = account;\n    this.changed();\n    return from;", "    this.confirm(threadId, account, Date.now());\n    return from;"),
    ("sale si le van a cortar", B, "if (here.cutting && best.tier", "if (false && best.tier"),
    ("fijado a mano", B, "|| place.pinned === true) return stay;", ") return stay;"),
    ("sin leer, la última", B, 'if (unknown === true && free > 0) {', "if (false) {"),
    ("cuándo vuelve", B, "at = Math.max(at, w.resetsAt);", "at = w.resetsAt;"),
    ("marcadas fuera del cálculo", V, "        loginLimitedUntil(name, model) !== null ||\n        // In", "        // In"),
    ("su plaza no le quita sitio", V, "(balancing() ? Math.max(free, 0) : free) + 1 : free,", "(balancing() ? Math.max(free, 0) : free) : free,"),
    ("la elección a mano", V, "if (pin !== undefined && able.some(", "if (false && able.some("),
    ("el tic no mueve", V, "if (tick && moved) return hold(", "if (false) return hold("),
    ("la cuenta por defecto espera a que no haya variable", V, "name === current.defaultAccountName && home?.bare !== true", "name === '' && home?.bare !== true"),
    ("reinicio regalado", V, "    limitedAt.delete(name);\n    bb.log.info(\n      `account ${name}: its limit's mark lifted", "    bb.log.info(\n      `account ${name}: its limit's mark lifted"),
    ("una lectura atrasada no es un reinicio", V, "if (reset === undefined || weekDrop <= 0) {", "if (reset === undefined) {"),
    ("consejo de Opus en la espera", V, "const hint = opus === null", "const hint = true"),
    ("parado con pregunta", V, "(ms >= limit && asking?.has(threadId) === true) || ms", "ms"),
    ("parado sin eventos", V, "asking?.has(threadId) === true) || ms >= SILENT_MS;", "asking?.has(threadId) === true);"),
    ("en sombra no se da cuenta", V, 'if (current.balance === "shadow") noteShadow(ctx, decision);', ""),
    ("retry: sin contar la que falló", V, "last?.requestId === requestId ? last.account : ", ""),
    ("la plaza aparcada no cuenta", W, 's.state === "parked" || (s.state === "running" && now - s.at >= ms)', 's.state === "parked"'),
    ("diez minutos de espera", A, "if (minutos * 60_000 < STUCK_WAIT_MS) return [];", ""),
    ("cabecera del hilo", U, "    own ??\n", ""),
    # Los hallazgos de la revisión (r1).
    ("fuera mientras se preparaba", V, "if (tries < 3 && (able", "if (false && (able"),
    ("el ajuste cambia a mitad", V, "    if (epoch !== balanceEpoch) return hold(deps.now() + SEAT_RECHECK_MS, \"ha cambiado el ajuste del reparto\");\n    // From", "    // From"),
    ("la conversación de una cuenta olvidada", V, "if (moved || guessed || unshared", "if (moved || unshared"),
    ("los intentos no cuentan", V, "balancing() ? { ...event, attemptNumber: 1 } : event", "event"),
    ("mientras se juzga un límite", V, "    if (failing !== null) failingTurns.add(failing);", ""),
    ("rescate con variable de fuera", V, """    if ((await projectAccount(projectId)).external) {
      bb.log.info(
        `thread ${event.threadId}: no switch (${ENV_VAR} on project""", """    if (false) {
      bb.log.info(
        `thread ${event.threadId}: no switch (${ENV_VAR} on project"""),
    ("cero minutos devuelve las plazas", V, "seats.unpark(threadId, now);\n      return;", "void threadId;\n      return;"),
    ("el turno es el mismo", V, "ms === null || seats.turnOf(threadId) !== turn", "ms === null"),
    ("el modelo del turno que falló", V, "          (await loggedTurn(threadId, { requestId, attemptNumber: 1 })).model ??\n", ""),
    ("cuándo vuelve la que falló", V, "any !== null && any.at > deps.now() ? any : (", "("),
    ("sin semanal no hay lectura", V, " || usage.weekly.missing === true || usage.weekly.absent === true) return;", ") return;"),
    ("la edad del mensaje", A, "Math.min(row.createdAt, held ?? row.createdAt)", "(held ?? row.createdAt)"),
    ("solo hilos de Claude", V, "long.filter((e) => claude.has(e.hilo))", "long.filter(() => claude !== null)"),
    ("en sombra, una vez por turno", V, "if (row === undefined)\n          shadowed", "if (row !== null)\n          shadowed"),
    ("proceso matado, en cualquier modo", V, "if (text !== null && isProcessKilled(text)", "if (balancing() && text !== null && isProcessKilled(text)"),
    # Los de la segunda ronda (r2).
    ("la cuenta donde corrió ese intento", V, "balancedFailure(event, projectId, placedOn ?? started ?? null,", "balancedFailure(event, projectId, placedThreads.get(event.threadId)?.account ?? null,"),
    ("la conversación que no se pudo llevar", V, 'if (typeof shared === "object" && shared.value) unshared', 'if (typeof shared === "object") unshared'),
    ("no se dan por traídas si falla", V, "        if (result.errors.length > 0) whole = false;\n", ""),
    ("una sola lectura para los que fallan juntos", V, "if (!isRefusal(event) && measuredFrom < failedAt)", "if (!isRefusal(event))"),
    ("sin saber si pregunta, como estaba", V, "if (asking === null && ms >= limit && ms < SILENT_MS) continue;", ""),
    ("en sombra, dónde corrió al final", V, "else if (ruled !== null) ranInShadow(db, row, ruled);", ""),
    ("retry sabe que la de por defecto está cerrada", V, "const out = (name: string) => same(name) || closed(name);", "const out = same;"),
    # Los de la tercera ronda (r3): nadie repone variables y el límite con cuota de sobra es de cada hilo.
    ("cuenta por hilo", V, "    return envOf(name);\n  });", "    return [];\n  });"),
    ("el que ya salió conserva su cuenta", V, "(over ? undefined : kept?.account) ??", "undefined ??"),
    ("la puesta fuera gana al hilo", V, "if (home?.external === true) {\n      // Also", "if (false) {\n      // Also"),
    ("la variable que llega manda", V, "      runsOn(home.account);\n      return envOf(home.account);", "      return envOf(home.account);"),
    ("y se cuenta allí", V, "      dispatchEpoch.delete(threadId);\n      const at = deps.now();\n      if (account === null)", "      const at = deps.now();\n      if (account === null)"),
    ("el oculto sale de donde no puede", V, "if (to === null || to === at) return there();", "if (to !== undefined) return there();"),
    ("el oculto se queda si puede", V, "lastTurnAt: null, movedAt: null, pinned: true };\n      const to", "lastTurnAt: null, movedAt: null };\n      const to"),
    ("no se quita la que tapa a otra", V, "removable: name !== null && !inherited,", "removable: name !== null,"),
    ("se mira otra vez antes de quitar", V, 'if (typeof again !== "object" || !again.value.removable || !balancing()) return;', ""),
    ("un tic no quita variables", V, "home?.removable === true && !tick &&", "home?.removable === true &&"),
    ("al apagar, lo de cada hilo se guarda", V, "for (const [id, placed] of from) to.set(id, placed);", ""),
    ("la conversación vuelve", V, "if (leftOn.has(thread.id) && ctx.attempt", "if (false && ctx.attempt"),
    ("y no se da por vuelta si falla", V, "accountOrDefault(to), to, left.account)))\n      return false;", "accountOrDefault(to), to, left.account)))\n      return true;"),
    ("no se escribe sobre lo no leído", V, "(placedRead ? writePlaced() : Promise.resolve())", "writePlaced()"),
    ("tope de lo guardado", V, "for (const [id] of latest.slice(PLACED_KEPT / 2)) map.delete(id);", ""),
    ("pasado el reinicio, sin lectura, entra la última", V, "if (back === null || back > now) return [];", "if (read !== null) return [];"),
    ("la cerrada para ese hilo", V, "        restsTill(threadId, name) > now ||\n", ""),
    ("cada vez más despacio", V, "ROOMY_REST_MS * 2 ** own.met", "ROOMY_REST_MS"),
    ("un mensaje nuevo empieza de cero", V, '=== "retry"))\n      roomyLimits.delete(thread.id);', '=== "retry"))\n      void 0;'),
    ("el reinicio que dice su ventana vale", V, "!(reset !== null && reset > now && resetOfAccount(read, reset, now, observedAt)) &&", ""),
    ("con cuota de sobra", V, "w.usedPercent < ROOMY_PERCENT);", "w.usedPercent < 101);"),
    ("retry espera al juicio", V, "[...failingTurns].some((f) => f.threadId === threadId)", "false"),
    ("sin informe de bb también se mueve", V, 'balancing() && declined === "no-rate-limit-state";', "false;"),
    ("solo se adelanta lo que espera cuota", V, 'if ((await loggedFailure(threadId, turn))?.errorInfo?.category !== "rate-limit") return;', ""),
    ("espera con variable de fuera", V, "      if ((await projectAccount(projectId)).external) return;\n", ""),
    ("se retiene una vez", V, "unshared.get(thread.id) !== false && waited", "waited"),
    ("parado antes de la recarga", V, " || (!parkedSinceLoad && underWayAtLoad.has(threadId))", ""),
    ("espera de las dos", "src/historial.ts", "r.held === 0 && r.chosen === null", "r.rules !== null && r.chosen === null"),
    # Los de la verificación (r4).
    ("la variable se dice, no se supone", V, "      runsOn(home.account);\n      return envOf(home.account);", "      runsOn(home.account);\n      return [];"),
    ("el oculto, también", V, "        stays(account ?? at);\n        return envOf(account);", "        stays(account ?? at);\n        return [];"),
    ("el que soltaron las reglas, en su plaza", V, "(seat !== undefined && balancing() ? seatName(seat) : undefined);", "undefined;"),
    ("la de por defecto recibe las conversaciones", V, "shareProjectSessions(projectId, accountOrDefault(to), to, read.value.account),", "Promise.resolve(true),"),
    # Los de la segunda verificación (r5).
    ("el reintento de bb no es un mensaje", V, 'ctx.initiator !== "system" && ', ""),
    ("el reintento en cola tampoco", V, ' && !ctx.queuedMessages.some((m) => m.payload.kind === "retry"))', ")"),
    ("la plaza de las reglas se apunta", V, "    if (balancing() && !given.has(threadId)) stays(name);\n    return envOf(name);", "    return envOf(name);"),
    ("el que se queda en su proyecto se apunta", V, "        stays(account ?? at);\n", ""),
    ("lo preguntado sin turno se decide otra vez", V, "(kept?.asked === true || (balancing()", "(false || (balancing()"),
    ("el oculto ocupa plaza", V, "&& !(balancing() && given.has(thread.id)))", ")"),
    ("y tras recargar", V, "claude.filter((t) => balancing() || notTheUsersThread(t) === null)", "claude.filter((t) => notTheUsersThread(t) === null)"),
    ("sin enlazar todo, la variable espera", V, '(typeof shared !== "object" || !shared.value) && tries < SEAT_READ_WAITS', "false"),
    ("pero no para siempre", V, "!shared.value) && tries < SEAT_READ_WAITS", "!shared.value)"),
    ("las plazas de la sombra son las de encendido", V, "+ seatCapacity(key, false).capacity - seatCapacity(key).capacity;", ";"),
    ("la fila de sombra del cancelado se suelta", V, " && !shadowed.has(threadId)) return;", ") return;"),
    ("la sesión reiniciada con la semana", V, '["session", usage.session.usedPercent] as [string, number]', '["session", 100] as [string, number]'),
    ("la sesión sola no basta", V, '(w !== "session" || weekDrop >= RESET_DROP / 4 || usage.weekly.usedPercent === 0)', "true"),
    # Los de la tercera verificación (r6).
    ("al encender se cuentan los ocultos", V, "          unseated.set(id, projectId);\n        }", "        }"),
    ("y se cuentan ya", V, "        void countUnseated();\n      }\n    }", "      }\n    }"),
    ("Send now también trae la conversación", V, "      if (leftOn.has(threadId))\n        await within(", "      if (false)\n        await within("),
    ("el nunca colocado queda colocado", V, "if (balancing() && sent !== undefined && !placedThreads.has(thread.id)", "if (false && sent !== undefined && !placedThreads.has(thread.id)"),
    ("la semana a cero basta", V, " || usage.weekly.usedPercent === 0)", ")"),
    ("lo cancelado en sombra no cuenta", V, "(db) => dropShadow(db, row));", "() => void row);"),
    ("matado tras un límite, una vez", V, "if (event.attemptNumber > 1 && killed.has(event.threadId) &&", "if (event.attemptNumber > 1 ||"),
    ("y solo una", V, "killed.get(event.threadId) === chain) return;", "false) return;"),
    ("cada cadena la suya", V, " && killed.get(event.threadId) === chain) return;", ") return;"),
    # Los de la cuarta verificación (r7).
    ("el oculto, donde arrancó", V, "if (account !== undefined && !given.has(id)) given.set(", "if (false && account !== undefined) given.set("),
    ("detrás de uno que arranca no se borra", V, " && !TURN_UNDER_WAY.has(ctx.thread.status)) given.delete", ") given.delete"),
    ("Send now sale de donde no puede", V, "const before = name === undefined && balancing() ? placedThreads.get(threadId)?.account : undefined;", "const before = name === undefined && balancing() ? placedThreads.get(threadId)?.account : undefined;\n    name ??= before;"),
    ("y si puede se queda", V, "const at = before ?? home.account", "const at = home.account"),
    ("programado a mano, no es espera", "src/atascos.ts", '!(row.payload?.kind !== "retry" && (row.sendAt ?? 0) > now)', "true"),
    ("borrar tiene plazo", V, "        bb.sdk.projects.deleteMachineEnvironmentVariable({ projectId, name: ENV_VAR }),\n        DISPATCH_LIMIT_MS,", "        bb.sdk.projects.deleteMachineEnvironmentVariable({ projectId, name: ENV_VAR }),\n        1e9,"),
    ("leer antes de borrar tiene plazo", V, "const read = await within(projectAccount(projectId), DISPATCH_LIMIT_MS, what);\n      if (typeof read !==", "const read = await within(projectAccount(projectId), 1e9, what);\n      if (typeof read !=="),
    ("falla donde se le dijo que corriera", V, "? (given.get(event.threadId)?.account ?? placedThreads", "? (placedThreads"),
    ("la lectura es de esa cuenta y de después", V, "      observedAt >= failedAt &&\n", ""),
    ("sin leer, lo último que se supo", V, "read.value : (lastHomes.get(projectId) ?? null);", "read.value : null;"),
    ("la semana que acaba a su hora no levanta nada", V, "if (marked.weekEnds !== null && now >= marked.weekEnds) most.clear();", ""),
    ("la sombra cierra lo que cerraría", V, "home?.removable === true ? false : closedTo(home)(name),", "home === null && name === '',"),
    ("vuelve cuando acaba su descanso", V, "        restsTill(threadId, name),\n      );", "      );"),
    ("variable de fuera quita el sitio de antes (R8-001)", V, "if (name !== undefined || before !== undefined) runsOn(null);", "if (name !== undefined) runsOn(null);"),
    ("el oculto se guarda (R8-002)", V, "hiddenOn.set(thread.id, account);\n            void storeHidden();", "hiddenOn.set(thread.id, account);"),
    ("el oculto se recupera (R8-002)", V, "Object.entries(stored.data)) hiddenOn.set(id, account);", "Object.entries(stored.data)) void id, account;"),
    ("el oculto acabado se olvida (R8-002)", V, "for (const id of hiddenOn.keys()) if (!turnsUnderWay.has(id)) forgetHidden(id);", ""),
    ("el oculto cuenta al recargar encendido (R8-002)", V, "startedBefore.get(t.id) ?? hiddenOn.get(t.id)", "startedBefore.get(t.id)"),
    ("sin plaza se decide otra vez (R8-003)", V, "(balancing() && seats.seatOf(threadId) === null));", "false);"),
    ("el descanso sigue al login (R8-005)", V, "till.set(a.accountUuid, Math.max(rest, till.get(a.accountUuid) ?? 0));", ""),
]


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
        ["node_modules/.bin/vitest", "run", "src/balance.test.ts", "src/seats.test.ts", "src/atascos.test.ts", "src/ui.test.ts"],
        cwd=d, capture_output=True, text=True, timeout=120)
    if r.returncode != 0:
        return "muerto", r.stdout
    r = subprocess.run(["node_modules/.bin/vitest", "run", "server.test.ts", "-t", "one calculation per thread", "--testTimeout=30000", "--bail=1"], cwd=d, capture_output=True, text=True, timeout=400)
    return ("muerto" if r.returncode != 0 else "VIVO"), r.stdout


def main():
    base = os.path.abspath(sys.argv[1])
    casos = [("sin mutar", None, None)]
    solo = os.environ.get("SOLO", "").split("|")
    for nombre, fichero, a, b in MUTANTES:
        if solo != [""] and nombre not in solo:
            continue
        with open(os.path.join(REPO, fichero), encoding="utf-8") as fh:
            s = fh.read()
        if s.count(a) != 1:
            print(f"ANCLA «{nombre}»: {s.count(a)} veces en {fichero}")
            return 2
        casos.append((nombre, fichero, s.replace(a, b)))
    def uno(x):
        n, (nombre, fichero, texto) = x
        d = copia(base, n)
        if fichero is not None:
            with open(os.path.join(d, fichero), "w", encoding="utf-8") as fh:
                fh.write(texto)
        return nombre, pruebas(d)[0]

    with ThreadPoolExecutor(int(os.environ.get("HILOS", "6"))) as p:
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
