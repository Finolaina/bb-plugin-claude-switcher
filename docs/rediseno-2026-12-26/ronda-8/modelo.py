"""Modelo de la tabla de plazas (ronda 8). Escribe la tabla del plan y la prueba.
No es el plugin: es el diseño hecho ejecutable, para que una casilla que falte salte aquí. Tiempos en ms.
  modelo.py tabla      la tabla del plan
  modelo.py sinfin     ninguna repetición de respuestas deja una plaza ocupada sin motivo
  modelo.py muerto     un turno visto muerto antes de decidir no vuelve a ocupar
  modelo.py <n>        n vidas de hilos al azar"""
import random, sys
from dataclasses import dataclass, replace
from itertools import product

PLAZO, RESERVA, MARGEN = 600_000, 90_000, 1_000
LIBRE, CONFIRMADA, OCULTA, SINCOMP, AUSENTE, VENCIDA = "L", "C", "O", "S", "A", "V"
OCUPA = {CONFIRMADA, OCULTA, SINCOMP, AUSENTE}
# active · stopping · starting · pending (nunca ha empezado) · idle o error · no contesta · archivado o borrado
ACTIVO, PARANDO, ARRANCANDO, SINEMPEZAR, PARADO, FALLA, IDO = "activo", "parando", "arrancando", "sin empezar", "parado", "no contesta", "ido"
BBS = (ACTIVO, PARANDO, ARRANCANDO, SINEMPEZAR, PARADO, FALLA)
CORRE = {ACTIVO, PARANDO, ARRANCANDO}  # algo hay en marcha
SIGUE = {ACTIVO, PARANDO}  # y puede ser un turno que ya había empezado: «arrancando» es siempre otro
AJENA = "ajena"  # puesta fuera del plugin: el turno se sigue y no ocupa plaza de nadie
NUNCA = "nunca"


@dataclass(frozen=True)
class Reg:  # lo que dice el registro del último turno empezado
    seq: int
    desde: int
    cuenta: str | None = None
    fin: int | None = None
    modo: str | None = None  # acabado | interrumpido


@dataclass(frozen=True)
class Fila:
    estado: str = LIBRE
    turno: Reg | None = None      # último turno leído
    supuesta: str | None = None   # la cuenta mientras el registro no la dice
    suelto: bool = False          # la prima (S', V'): bb lo da en marcha y el registro no enseña un turno abierto
    reloj: int | None = None      # desde cuándo falta prueba de que corre donde se cuenta
    reserva: tuple[str, int] | None = None  # (cuenta, hora de la decisión)
    sinusar: int | None = None    # hora de la última decisión que cayó (90 s o 10 min) sin que se viera empezar su turno
    relevado: bool = False        # el turno se dejó de poder confirmar y DESPUÉS se decidió otro envío
    vista: int = -1               # cuándo se pidió la última lectura aplicada

    def cuenta(self):
        return (self.turno.cuenta if self.turno and not self.suelto else None) or self.supuesta

    def ocupa(self):
        s = {self.cuenta()} if self.estado in OCUPA else set()
        return (s | ({self.reserva[0]} if self.reserva else set())) - {AJENA}


def concede(f, cuenta, t):
    return replace(vence(f, t), reserva=(cuenta, t))  # dejarlo pasar otra vez es decidir otra vez: puede arrancar desde ahora


def retira(f, t):
    f = replace(vence(f, t), reserva=None)
    return Fila(vista=f.vista) if f.estado == LIBRE else replace(f, relevado=f.relevado and f.sinusar is not None and f.reloj < f.sinusar)


def vence(f, t):
    if f.reloj is not None and f.estado in OCUPA and t - f.reloj >= PLAZO:
        f = replace(f, estado=VENCIDA, suelto=f.suelto or (f.turno is not None and f.turno.fin is not None))
    if f.reserva and t - f.reserva[1] >= PLAZO:
        cuenta, desde = f.reserva
        f = replace(f, reserva=None, sinusar=desde)
        if f.estado == LIBRE:
            f = replace(f, estado=VENCIDA, suelto=True, supuesta=cuenta, reloj=desde)
    return f


def aplica(f, t, bb, reg, proyecto="P"):
    """Una lectura del hilo, pedida en `t`: primero su estado en bb y después su registro."""
    if t <= f.vista:
        return f
    f = replace(vence(f, t), vista=t)
    if bb == IDO:
        return Fila(vista=t)
    k = f.turno
    # el registro solo crece: si «pierde» un turno que ya enseñó o reabre uno cerrado, esa respuesta no vale
    if k and (reg == NUNCA or (isinstance(reg, Reg) and (reg.seq < k.seq or (reg.seq == k.seq and k.fin is not None and reg.fin is None)))):
        reg = FALLA
    leido = isinstance(reg, Reg)
    mismo = leido and k is not None and reg.seq == k.seq
    # --- la reserva
    propio = leido and not mismo and f.reserva is not None and reg.desde >= f.reserva[1]
    supuesta = f.reserva[0] if propio else ((k.cuenta if k else None) or f.supuesta or proyecto)
    if propio or (f.reserva and t - f.reserva[1] >= RESERVA and bb == PARADO):
        f = replace(f, reserva=None, sinusar=f.sinusar if propio else f.reserva[1])
    r = f.reserva is not None
    # se dejó de poder confirmar y DESPUÉS se decidió otro envío: lo que bb dé en marcha es ese envío, no este turno
    decision = f.reserva[1] if r else f.sinusar
    relevado = f.relevado or (decision is not None and f.reloj is not None and f.reloj < decision)
    f = replace(f, relevado=relevado and (mismo or not leido))  # es de ese turno, y dura lo que la fila
    # --- el turno
    corre, contaba = bb in CORRE, f.estado in OCUPA or propio
    if leido and mismo and k.cuenta:
        reg = replace(reg, cuenta=k.cuenta)

    def a(estado, reloj=None, suelto=False):
        if estado == LIBRE:
            return replace(f, estado=LIBRE, reloj=None, suelto=False) if r else Fila(vista=t)
        return replace(f, estado=estado, reloj=reloj, suelto=suelto, relevado=f.relevado and reloj is not None)  # sin reloj, volvió a haber prueba

    corriendo = f.reloj if f.reloj is not None else t

    def suelta(sigue, cuenta):
        sigue = sigue or (f.relevado and f.reloj is not None)  # ya se vio muerto: no estrena plazo
        g = a(VENCIDA if sigue and f.estado == VENCIDA else SINCOMP, f.reloj if sigue else t, True)
        return replace(g, supuesta=cuenta or supuesta)

    if leido and reg.fin is None:
        # un turno que ya había empezado cuando el reloj echó a andar no estrena plazo
        sigue = f.reloj is not None and (mismo or reg.desde <= f.reloj)
        reloj = f.reloj if sigue else t
        era = f.estado
        otro = mismo and era in (AUSENTE, VENCIDA) and f.relevado
        f = replace(f, turno=reg, supuesta=supuesta)
        vencido = sigue and era == VENCIDA
        if bb in SIGUE or reg.desde >= t or (bb == ARRANCANDO and reg.desde >= t - MARGEN):
            if otro:
                return a(era, reloj)
            return a(CONFIRMADA) if reg.cuenta else a(VENCIDA if vencido else SINCOMP, reloj)
        if bb in (PARADO, SINEMPEZAR, ARRANCANDO):
            return a(AUSENTE if contaba else VENCIDA, reloj)
        if mismo and era in (AUSENTE, VENCIDA):
            return a(era, reloj)
        return a(CONFIRMADA) if reg.cuenta else a(VENCIDA if vencido else SINCOMP, reloj)
    if leido:
        era, suelto = f.estado, f.suelto
        sigue = suelto and (mismo or (k is None and reg.desde <= f.reloj))
        f = replace(f, turno=reg, supuesta=supuesta)
        # se cerró, o se dejó de poder confirmar, antes de la última decisión: lo que corre es ese envío y no este turno
        superado = f.relevado or (decision is not None and reg.fin <= decision)
        if corre and t > reg.fin + MARGEN:
            if reg.modo == "interrumpido" and bb == ACTIVO and reg.cuenta and not superado:
                return a(CONFIRMADA)
            if not r:
                return suelta(sigue, reg.cuenta)
        if bb == FALLA:
            if sigue:
                return a(era, f.reloj, True)
            if reg.modo == "interrumpido" and contaba:
                reloj = f.reloj if f.reloj is not None and (mismo or reg.desde <= f.reloj) else t
                return a(OCULTA, reloj) if reg.cuenta else a(SINCOMP, reloj, True)
        return a(LIBRE)
    if reg == NUNCA:
        if corre and not r:
            return suelta(f.suelto, None)
        return f if bb == FALLA and f.suelto else a(LIBRE)
    # --- el registro no contesta
    cerrado = k is not None and k.fin is not None
    sabida = k is not None and k.cuenta is not None and not f.suelto
    if corre and (f.estado == LIBRE or f.suelto or (cerrado and bb == ARRANCANDO)):
        return a(LIBRE) if r else suelta(f.suelto, k.cuenta if k else None)
    if bb in SIGUE:
        if f.estado == VENCIDA and (r or not sabida):
            return f
        if f.relevado and (cerrado or f.estado in (AUSENTE, VENCIDA)):
            return f  # igual que arriba: lo que corre es el envío
        return a(OCULTA) if sabida else a(SINCOMP, f.reloj)  # oculta sin reloj: bb lo da en marcha
    if bb in (PARADO, SINEMPEZAR, ARRANCANDO):
        if f.estado in (LIBRE, VENCIDA) and not f.suelto:
            return f if f.estado == VENCIDA or r else a(LIBRE)
        return a(LIBRE) if f.suelto or cerrado else a(AUSENTE, corriendo)
    return a(OCULTA, corriendo) if f.estado in (CONFIRMADA, OCULTA) else f


# ---------------------------------------------------------------- la tabla
T = 10_000_000
INI = T - 800_000


def columnas():
    ab, nada = Reg(5, INI, "A"), Reg(5, INI)
    inte, fin = replace(ab, fin=INI + 9, modo="interrumpido"), replace(ab, fin=INI + 9, modo="acabado")
    x, d = dict(supuesta="A", vista=T - 1), T - 200_000
    return {
        "**L**": Fila(vista=T - 1), "**C**": Fila(CONFIRMADA, ab, **x), "**C\\***": Fila(CONFIRMADA, inte, **x),
        "**O** sin reloj": Fila(OCULTA, ab, **x),
        "**O**": Fila(OCULTA, ab, reloj=d, **x), "**O\\***": Fila(OCULTA, inte, reloj=d, **x),
        "**S**": Fila(SINCOMP, nada, reloj=d, **x), "**S'**": Fila(SINCOMP, fin, suelto=True, reloj=d, **x),
        "**S'** sin turno": Fila(SINCOMP, suelto=True, reloj=d, **x),
        "**A**": Fila(AUSENTE, ab, reloj=d, **x), "**A** sin cuenta": Fila(AUSENTE, nada, reloj=d, **x),
        "**V**": Fila(VENCIDA, ab, reloj=T - PLAZO, **x), "**V** sin cuenta": Fila(VENCIDA, nada, reloj=T - PLAZO, **x),
        "**V'**": Fila(VENCIDA, fin, suelto=True, reloj=T - PLAZO, **x),
        "**V'** sin turno": Fila(VENCIDA, suelto=True, reloj=T - PLAZO, **x),
        "**V'** de una reserva": Fila(VENCIDA, fin, suelto=True, reloj=T - PLAZO, sinusar=T - PLAZO, **x),
    }


def con_turno_leido():
    """Con una reserva, el turno ya leído y soltado se conserva: hace falta para saber qué es lo que corre."""
    x = dict(turno=Reg(5, INI, "A", INI + 9, "acabado"), supuesta="A", vista=T - 1)
    return {"**R**, turno ya leído": Fila(**x), "**R**, turno visto muerto": Fila(relevado=True, **x)}


def respuestas(f, desde):
    """(nombre, fila, respuesta). None: no cabe tras una fila que ya leyó ese turno. `desde`: cuándo empezó el turno nuevo."""
    k = f.turno
    abierto, cerrado = k is not None and k.fin is None, k is not None and k.fin is not None
    n, doble = Reg(9, desde), f.suelto or f.estado == LIBRE  # S', V' y R valen para los dos cierres
    yield "el mismo turno, abierto; cuenta sabida (ahora o de antes)", f, replace(k, cuenta="A") if abierto else None
    yield "el mismo turno, abierto; cuenta aún sin saber", f, k if abierto and k.cuenta is None else None
    for modo, nombre in (("acabado", "fin"), ("interrumpido", "cierre por interrupción")):
        g = replace(f, turno=replace(k, modo=modo)) if cerrado and doble else f
        cabe = abierto or (cerrado and g.turno.modo == modo)
        yield f"el mismo turno: {nombre}", g, replace(g.turno, cuenta="A", fin=g.turno.fin or INI + 9, modo=modo) if cabe else None
    yield "un turno nuevo, abierto, con cuenta", f, replace(n, cuenta="B")
    yield "un turno nuevo, abierto, sin cuenta", f, n
    yield "un turno nuevo, ya cerrado: fin", f, replace(n, cuenta="B", fin=desde + 9, modo="acabado")
    yield "un turno nuevo, ya cerrado: interrupción", f, replace(n, cuenta="B", fin=desde + 9, modo="interrumpido")
    for modo, nombre in (("acabado", "con fin"), ("interrumpido", "interrumpido")):
        g = replace(f, turno=replace(k, modo=modo if doble else k.modo, fin=T - 50)) if cerrado else f
        cabe = abierto or (cerrado and g.turno.modo == modo)
        yield f"el mismo turno, {nombre} hace 1 s o menos", g, replace(g.turno, cuenta="A", fin=T - 50, modo=modo) if cabe else None
        yield f"un turno nuevo, {nombre} hace 1 s o menos", f, replace(n, cuenta="B", fin=T - 50, modo=modo)
    if f.reserva:  # las demás filas de cierre son de antes de decidir
        d, modo = f.reserva[1] + 9, "interrumpido"
        g = replace(f, turno=replace(k, fin=d, modo=modo if doble else k.modo)) if cerrado else f
        cabe = abierto or (cerrado and g.turno.modo == modo)
        if desde < f.reserva[1]:
            yield "el mismo turno, interrumpido después de la decisión", g, replace(g.turno, cuenta="A", fin=d, modo=modo) if cabe else None
            yield "un turno nuevo, interrumpido después de la decisión", f, replace(n, cuenta="B", fin=d, modo=modo)
    yield "ningún turno, nunca", f, NUNCA if k is None else None
    yield "no contesta", f, FALLA


def letra(g):
    if g.estado == LIBRE:
        return "R" if g.reserva else "L"
    s = g.estado + ("'" if g.suelto else "\\*" if g.turno and g.turno.fin is not None else "")
    s += "" if g.reloj is None else "↑" if g.reloj == T else "·"
    return s + (" +R" if g.reserva else "")


def tabla():
    cols, out = columnas(), []
    for con_reserva in (False, True):
        out += ["### Con una reserva sin usar" if con_reserva else "### Sin reserva", "",
                "| El registro dice | bb lo da | " + " | ".join(cols) + " |", "|" + "---|" * (len(cols) + 2)]
        if con_reserva:
            cols = {"**R** sola": cols["**L**"], **con_turno_leido(), **{c: f for c, f in cols.items() if c != "**L**"}}
            out[-2:] = ["| El registro dice | bb lo da | " + " | ".join(cols) + " |", "|" + "---|" * (len(cols) + 2)]
        turnos = [("", T - 150_000)] + ([(" (empezó tras la decisión)", T - 50_000)] if con_reserva else [])
        for sufijo, desde in turnos:
            filas = {}
            for c, f in cols.items():
                f = replace(f, reserva=("R", T - 60_000)) if con_reserva else f
                for nombre, g, reg in respuestas(f, desde):
                    nuevo = nombre.startswith("un turno nuevo")
                    if sufijo and not nuevo:
                        continue
                    nombre += sufijo or (" (empezó antes de la decisión)" if con_reserva and nuevo else "")
                    for bb in BBS:
                        h = None if reg is None else aplica(g, T, bb, reg)
                        filas.setdefault(nombre, {}).setdefault(bb, []).append("✕" if h is None else letra(h))
                        # pasados 90 s, la única diferencia es que la reserva cae con el hilo parado
                        if con_reserva and h is not None:
                            z = aplica(replace(g, reserva=("R", T - 95_000)), T, bb, reg)
                            assert letra(z) == letra(replace(h, reserva=None) if bb == PARADO else h), (c, nombre, bb, letra(z), letra(h))
            for nombre, v in filas.items():
                assert v[SINEMPEZAR] == v[PARADO], nombre
                juntas = {}
                for bb in (ACTIVO, PARANDO, ARRANCANDO, PARADO, FALLA):
                    juntas.setdefault(tuple(v[bb]), []).append(bb)
                if all(set(x) == {"✕"} for x in juntas):
                    continue
                for fila, quienes in juntas.items():
                    out.append(f"| {nombre} | {'lo que sea' if len(juntas) == 1 else ', '.join(quienes)} | " + " | ".join(fila) + " |")
        out.append("")
    return "\n".join(out)


# ---------------------------------------------------------------- nada ocupa sin fin
def entradas():
    for bb in BBS:
        for n in ("a", "s", "f", "i", "a2", "s2", "f2", "i2", NUNCA, FALLA):
            yield bb, n


def hace(n):
    if n in (NUNCA, FALLA):
        return n
    d = 2_000 if n.endswith("2") else 1_000
    r = Reg(d, d, "A")
    return {"a": r, "s": replace(r, cuenta=None), "f": replace(r, fin=d + 9, modo="acabado"), "i": replace(r, fin=d + 9, modo="interrumpido")}[n[0]]


ORDEN = {NUNCA: 0, "s": 1, "a": 2, "f": 3, "i": 3, "s2": 4, "a2": 5, "f2": 6, "i2": 6}  # el registro solo crece


def con_motivo(bb, n):
    """Lo único que sostiene una plaza sin plazo; lo demás caduca."""
    return ((bb in SIGUE and n[0] == "a") or (bb == ACTIVO and n[0] == "i")  # el registro y bb lo dan en marcha
            or (bb in SIGUE and n == FALLA)   # techo 4
            or (bb == FALLA and n[0] == "a"))  # techo 1


def sinfin(primera, largo=3):
    """Tras `primera`, `largo` respuestas cualesquiera que se repiten durante 50 min con el registro quieto (o sin contestar)."""
    malas, n = [], 0
    for fijo in ORDEN:
        if primera[1] != FALLA and ORDEN[fijo] < ORDEN[primera[1]] or (primera[1] in "fi" and fijo in "fi" and fijo != primera[1]) or (primera[1] in ("f2", "i2") and fijo != primera[1]):
            continue
        for ciclo in product([(b, r) for b in BBS for r in (fijo, FALLA)], repeat=largo):
            # bb lo da parado y luego otra vez en marcha sin turno abierto: cada arranque es un hecho nuevo, con su plazo
            arranca = any(b in (PARADO, SINEMPEZAR) for b, _ in ciclo) and any(b in CORRE and (r == FALLA or r == NUNCA or r[0] in "fi") for b, r in ciclo)
            motivo = any(con_motivo(*p) for p in ciclo)
            for reserva in (None, 0, 1):
                f, t = Fila(), 100_000
                n += 1
                for i in range(15):
                    if i == reserva:
                        f = concede(f, "B", t - 100)
                    bb, r = primera if i == 0 else ciclo[i % largo]
                    antes = vence(f, t)
                    f = aplica(f, t, bb, hace(r))
                    if antes.reloj and f.reloj and antes.estado in OCUPA and f.estado in OCUPA and antes.turno == f.turno and antes.suelto == f.suelto and antes.reloj != f.reloj:
                        malas.append((primera, fijo, reserva, ciclo, "el reloj se mueve"))
                    t += 200_000
                f = vence(f, t)
                if f.ocupa() and not motivo and not (f.suelto and arranca):
                    malas.append((primera, fijo, reserva, ciclo, f"ocupa {letra(f)}"))
    return malas, n


def vistomuerto(primera, largo=4):
    """Un turno se ve muerto, se decide un envío que no llega a apuntar inicio, y llegan `largo` + 1 respuestas cualesquiera
    (la última, repetida). Mientras quede la fila, ese turno no vuelve a ocupar pasado su plazo."""
    abierto, malas, n = Reg(1, 1, "A"), [], 0
    regs = {"a": abierto, "f": replace(abierto, fin=401_000, modo="acabado"), "i": replace(abierto, fin=401_000, modo="interrumpido"), FALLA: FALLA}
    todas = list(product(BBS, regs))
    for cuerpo in product(todas, repeat=largo - 1):
        serie, cierre = (primera, *cuerpo), {r for _, r in (primera, *cuerpo)} & {"f", "i"}
        if len(cierre) > 1 or cierre and any(r == "a" for _, r in serie[next(i for i, x in enumerate(serie) if x[1] in cierre):]):
            continue  # el registro solo crece
        for ritmo in ((8_000, 40_000, 90_000, 300_000), (300_000,) * 4, (40_000, 60_000, 700_000, 5_000)):
            f, t, n = concede(aplica(aplica(Fila(), 2_000, ACTIVO, abierto), 300_000, PARADO, abierto), "B", 400_000), 402_000, n + 1
            for i in range(largo + 3):
                bb, r = serie[min(i, largo - 1)]
                t += ritmo[i] if i < largo else 5_000 if i == largo else 1_000_000
                f = vence(aplica(f, t, bb, regs[r]), t)
                if f.turno is None:
                    break  # la fila se soltó: techo 7
                if "A" in f.ocupa() and t > 300_000 + PLAZO:
                    malas.append((serie, ritmo, f"{t}: {letra(f)}"))
                    break
    return malas, n


# ---------------------------------------------------------------- vidas al azar
class Mundo:
    """La verdad de un hilo, y lo que bb diría de ella en cada instante."""

    def __init__(self, rnd, horas=2):
        self.rnd, self.fin = rnd, int(horas * 3_600_000)
        self.turnos, self.decide = [], []
        self.estado = [(0, rnd.choice([PARADO, SINEMPEZAR]))]
        self.caidas = {k: [] for k in ("bb", "reg")}
        for k in self.caidas:
            for _ in range(rnd.choice([0, 0, 1, 2])):
                a = rnd.randrange(self.fin)
                self.caidas[k].append((a, a + rnd.choice([2_000, 60_000, 400_000, 1_500_000])))
        if rnd.random() < 0.15:  # el servidor entero sin contestar
            a = rnd.randrange(self.fin)
            for k in self.caidas:
                self.caidas[k].append((a, a + rnd.choice([30_000, 500_000, 1_500_000])))
        t, seq, cuenta, self.muerta = rnd.randrange(1000, 200_000), 10, "A", None
        self.atasco = None
        while t < self.fin:
            solo = rnd.random() < 0.15 and self.turnos
            if not solo:
                cuenta = rnd.choice("AB")
                tarde = rnd.random() < 0.1  # «Send now»: la decisión se apunta después del inicio de su turno
                if not tarde:
                    self.decide.append((t, cuenta))
                if not tarde and rnd.random() < 0.06:  # el envío nunca arranca; a veces, con bb «a medias» mucho rato
                    dura = rnd.randrange(100_000, 900_000)
                    if rnd.random() < 0.4:
                        self.estado += [(t + 300, ARRANCANDO), (t + 300 + dura, PARADO)]
                    elif rnd.random() < 0.5:  # el plugin lo deja pasar varias veces
                        self.decide += [(t + d, cuenta) for d in (30_000, 60_000)]
                        self.decide.sort()
                    t += dura + 1_000
                    continue
            activo = t + rnd.randrange(200, 3_000)
            ini = activo + rnd.choice([1, 160, 6_600, 6_600, 120_000])
            env = ini + rnd.choice([-5, -5, 3, 20_000])
            fin = ini + rnd.choice([1_500, 60_000, 400_000, 1_200_000])
            seq += 5
            dec = t
            if not solo and tarde:
                dec = ini + min(rnd.choice([1, 100, 1_500]), fin - ini - 100)  # antes que la del envío siguiente
                self.decide.append((dec, cuenta))
            v = dict(seq=seq, ini=ini, env=env, fin=fin, cuenta=AJENA if solo and rnd.random() < 0.2 else cuenta, marcas=[], cortes=[], propio=not solo, dec=dec)
            self.estado += [(activo, ARRANCANDO), (ini - 1 if rnd.random() < 0.5 else activo, ACTIVO)]
            suerte = rnd.random()
            if suerte < 0.1 and fin - ini > 100_000:  # red caída: bb lo cierra y luego lo reactiva
                a = ini + rnd.randrange(2_000, fin - ini - 50_000)
                b = a + rnd.randrange(3_000, 40_000)
                v["marcas"].append((a, "interrumpido"))
                self.estado += [(a + 40, PARADO), (b, ACTIVO)]
                v["cortes"].append((a, b))
                self.estado.append((fin + rnd.randrange(1, 83), PARADO))  # medido: un turno no se cierra dos veces
            elif suerte > 0.95:  # la máquina se apaga entera
                self.muerta = ini + rnd.randrange(1, fin - ini)
                v["fin"] = self.muerta
                self.estado.append((self.muerta + 30_000, PARADO))
                self.turnos.append(v)
                if rnd.random() < 0.6:  # y un envío que no llega a arrancar, con bb dándolo en marcha sin fin
                    self.atasco = self.muerta + rnd.choice([400_000, 1_300_000, 2_000_000])
                    self.decide.append((self.atasco, "B" if cuenta == "A" else "A"))
                    self.estado.append((self.atasco + 300, rnd.choice([ARRANCANDO, ACTIVO])))
                break
            else:
                if fin - ini > 5_000 and rnd.random() < 0.2:
                    self.estado.append((fin - 2_000, PARANDO))
                v["marcas"].append((fin, rnd.choice(["acabado", "acabado", "interrumpido"])))
                self.estado.append((fin + rnd.randrange(1, 83), PARADO))  # medido: de 1 a 82 ms después
            self.turnos.append(v)
            t = fin + rnd.choice([-90, 100, 5_000, 90_000, 700_000])

    def caida(self, k, t):
        return any(a <= t < b for a, b in self.caidas[k])

    def bb(self, t):
        return FALLA if self.caida("bb", t) else [e for a, e in self.estado if a <= t][-1]

    def reg(self, t):
        if self.caida("reg", t):
            return FALLA
        v = [x for x in self.turnos if x["ini"] <= t]
        if not v:
            return NUNCA
        v = v[-1]
        m = [x for x in v["marcas"] if x[0] <= t]
        return Reg(v["seq"], v["ini"], v["cuenta"] if v["env"] <= t else None, *(m[-1] if m else (None, None)))

    def corre(self, t):
        return next((v for v in self.turnos if v["ini"] <= t < v["fin"]), None)

    def solapa(self, v, t):
        """bb ya despachó el envío siguiente y el fin de este aún no está apuntado (menos de 0,1 s): el hilo ocupa una plaza, la nueva."""
        return v is not None and any(max(v["ini"], v["dec"]) < d <= t for d, _ in self.decide)


def paso(m, a, f, t, bb, reg):
    """Lo que ninguna lectura puede hacer, mirando solo la fila de antes y la de después."""
    a, leido = vence(a, t), isinstance(reg, Reg)
    if a.estado in OCUPA and f.estado not in OCUPA:
        cierre = (leido and reg.fin is not None and not (reg.modo == "interrumpido" and bb == FALLA)) or (reg == NUNCA and not a.suelto)
        nada_corre = bb in (PARADO, SINEMPEZAR, ARRANCANDO) and (a.suelto or a.turno is None or a.turno.fin is not None)
        de_la_reserva = a.suelto and f.reserva and bb in CORRE
        if not cierre and not nada_corre and not de_la_reserva:
            raise AssertionError(f"{t}: suelta la plaza sin prueba ni plazo ({a.estado} → {f.estado})")
    if a.reserva and not f.reserva and not (leido and reg.desde >= a.reserva[1]):
        if t - a.reserva[1] < RESERVA or bb != PARADO:
            raise AssertionError(f"{t}: suelta la reserva sin prueba ni plazo")
    if f.reserva and bb == PARADO and t - f.reserva[1] >= RESERVA:
        raise AssertionError(f"{t}: reserva de más de 90 s con el hilo parado")
    if f.reserva and leido and reg.desde >= f.reserva[1]:
        raise AssertionError(f"{t}: su turno empezó y la reserva sigue")
    if a.reloj is not None and f.reloj is not None and a.turno and f.turno and a.turno.seq == f.turno.seq \
            and a.suelto == f.suelto and a.estado in OCUPA and f.reloj != a.reloj:
        raise AssertionError(f"{t}: el reloj se mueve")
    if bb in CORRE and m.estado and [e for x, e in m.estado if x <= t + 100][-1] == PARADO and f.estado == SINCOMP and f.suelto and not a.suelto:
        raise AssertionError(f"{t}: cuenta como nuevo un turno que acaba de acabar")


VISITADAS = set()


def vive(m, avisos, rnd):
    """Pasa una vida por la tabla. Devuelve las muestras (hora, fila) y las horas de barrido."""
    pide = set()
    if avisos:
        for v in m.turnos:
            for h in (v["ini"], v["fin"], *[x for x, _ in v["marcas"]]):
                for _ in range(rnd.choice([0, 1, 1, 3])):
                    pide.add(h + rnd.choice([20, 500, 4_000, 90_000]) + 500)
    barridos = list(range(rnd.randrange(1, 300_000), m.fin + 1_800_000, 300_000))
    ev = [(t, 1, "mira") for t in pide] + [(t, 1, "mira") for t in barridos]
    ev += [(t, 0, c) for t, c in m.decide] + [(t + RESERVA, 1, "mira") for t, _ in m.decide]
    f, out, cola, previa = Fila(), [], sorted(set(ev)), None
    while cola:
        t, _, que = cola.pop(0)
        if que in ("A", "B"):
            f = concede(f, que, t)
        else:
            antes, bb, reg = f, m.bb(t), m.reg(t + 20)
            f = aplica(f, t, bb, reg)
            VISITADAS.add((letra(vence(antes, t)).strip("↑·"), bb, reg if isinstance(reg, str) else reg.modo or "abierto"))
            paso(m, antes, f, t, bb, reg)
            if previa and aplica(f, *previa) != f:
                raise AssertionError(f"{t}: una lectura vieja cambia la fila")
            previa = (t, bb, reg)
            falta = f.estado in (OCULTA, SINCOMP, AUSENTE) or (bb in CORRE and f.estado == LIBRE and not f.reserva)
            if que == "mira" and falta:
                cola = sorted(set(cola) | {(t + 5_000, 1, "otra"), (t + 30_000, 1, "otra")})
        out.append((t, f))
    return out, barridos


def comprueba(semilla):
    m, vistas = Mundo(random.Random(semilla)), {}
    sano = lambda a, b: not any(x < b and y > a for k in m.caidas for x, y in m.caidas[k])
    sin_caidas = not any(m.caidas.values())
    for avisos in (False, True):
        out, barridos = vive(m, avisos, random.Random(semilla + 1))
        i = 0

        def estado(t):
            nonlocal i
            if t < out[i][0]:
                i = 0
            while i + 1 < len(out) and out[i + 1][0] <= t:
                i += 1
            return vence(out[i][1], t) if out[i][0] <= t else Fila()

        for b in barridos:
            f, v = estado(b), m.corre(b)
            if b >= m.fin or not sano(b - 1, b + 100) or v is not m.corre(b + 20) or m.solapa(v, b):
                continue
            corte = v and any(x <= b < y + 100 for x, y in v["cortes"])
            # (d) con bb sano, un barrido deja la tabla igual a la verdad
            if v and not corte and v["env"] <= b and b - v["ini"] > 100 and (f.estado != CONFIRMADA or f.cuenta() != v["cuenta"]):
                raise AssertionError(f"{b}: corre en {v['cuenta']} y la tabla dice {letra(f)} en {f.cuenta()}")
            vistas.setdefault(b, []).append((f.estado in OCUPA, f.cuenta() if f.estado == CONFIRMADA else None))
        for t in range(0, m.fin + (1_500_000 if m.atasco else 0), 7_000):
            f, v = estado(t), m.corre(t)
            # (a) ocupa donde corre desde que se decide hasta que acaba
            if v and v["propio"] and t >= v["dec"] and not m.solapa(v, t) and not v["cortes"] and sin_caidas and v["cuenta"] not in f.ocupa():
                raise AssertionError(f"{t}: corre en {v['cuenta']} y ocupa {f.ocupa()} ({letra(f)})")
            if v and not v["propio"] and not v["cortes"] and sin_caidas and t - v["ini"] > 305_000 and not f.ocupa() and v["cuenta"] != AJENA:
                raise AssertionError(f"{t}: turno sin despacho sin ver en un barrido")
            # (c) nada ocupa más de lo escrito
            if m.atasco and t > m.atasco + PLAZO + 1_250_000 and sano(m.muerta, t) and f.ocupa():
                raise AssertionError(f"{t}: envío atascado y turno muerto: ocupa {f.ocupa()} ({letra(f)})")
            tope = 311_000 if sano(max(0, t - 311_000), t) and m.muerta is None else PLAZO + 345_000
            if tope > 311_000 and any(x < t and y > t - 2 * tope for x, y in m.caidas["reg"]):
                tope += PLAZO  # techo 3
            if m.muerta is not None and any(x < t and y > t - tope for x, y in m.caidas["bb"]):
                continue  # techo 1
            if f.ocupa() and not f.reserva and t > tope and v is None \
                    and all(e == PARADO for a, e in m.estado if t - tope < a <= t) and [e for a, e in m.estado if a <= t - tope][-1:] == [PARADO] \
                    and not any(x["ini"] < t and x["fin"] > t - tope for x in m.turnos) and not any(t - tope < d <= t for d, _ in m.decide):
                raise AssertionError(f"{t}: ocupa {f.ocupa()} ({letra(f)}) sin turno desde hace {tope}")
    # (e) con y sin avisos, lo mismo tras un barrido sano
    for b, x in vistas.items():
        if len(x) == 2 and x[0] != x[1]:
            raise AssertionError(f"{b}: con avisos {x[1]} y sin ellos {x[0]}")


def una(semilla):
    try:
        comprueba(semilla)
        return None, VISITADAS
    except AssertionError as e:
        return f"semilla {semilla} → {e}", VISITADAS


if __name__ == "__main__":
    from multiprocessing import Pool
    if sys.argv[1] == "tabla":
        print(tabla())
    elif sys.argv[1] == "muerto":
        with Pool(8) as p:
            r = p.map(vistomuerto, list(product(BBS, ("a", "f", "i", FALLA))), chunksize=1)
        malas = [x for m, _ in r for x in m]
        for x in malas[:6]:
            print(x)
        print(f"{sum(n for _, n in r)} secuencias, {len(malas)} con fallo")
    elif sys.argv[1] in ("sinfin", "sinfin2"):  # sinfin2: solo repeticiones de dos respuestas
        with Pool(8) as p:
            r = p.starmap(sinfin, [(e, 2 if sys.argv[1] == "sinfin2" else 3) for e in entradas()], chunksize=1)
        malas = [x for m, _ in r for x in m]
        for x in malas[:12]:
            print(x)
        print(f"{sum(n for _, n in r)} repeticiones, {len(malas)} con fallo")
    else:
        n, fallos, visto = int(sys.argv[1]), [], set()
        with Pool(8) as p:
            for x, v in p.imap(una, range(n), chunksize=20):
                visto |= v
                if x:
                    fallos.append(x)
        for x in fallos[:8]:
            print(x)
        print(f"{n} vidas, {len(fallos)} con fallo; {len(visto)} casillas distintas pisadas")
