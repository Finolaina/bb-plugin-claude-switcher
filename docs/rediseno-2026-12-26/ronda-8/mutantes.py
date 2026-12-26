"""Cambia una regla de la tabla cada vez; las vidas al azar o la prueba de plazas sin fin tienen que cazarla."""
import subprocess, sys
from concurrent.futures import ThreadPoolExecutor
s = open("modelo.py").read()
L, S = "600", "sinfin2"
CORTE = "# ---------------------------------------------------------------- la tabla"
M = [
 ("la ausencia no ocupa", "OCUPA = {CONFIRMADA, OCULTA, SINCOMP, AUSENTE}", "OCUPA = {CONFIRMADA, OCULTA, SINCOMP}", L),
 ("sin margen de 1 s", "90_000, 1_000\n", "90_000, -200\n", "4000"),
 ("la reserva cae a los 90 s también en marcha", "t - f.reserva[1] >= RESERVA and bb == PARADO)", "t - f.reserva[1] >= RESERVA)", L),
 ("la reserva no cae a los 90 s", "t - f.reserva[1] >= RESERVA and bb == PARADO)", "False)", L),
 ("la reserva no vence nunca", "if f.reserva and t - f.reserva[1] >= PLAZO:", "if False:", S),
 ("la reserva se gasta con el turno anterior", "f.reserva is not None and reg.desde >= f.reserva[1]", "f.reserva is not None", L),
 ("la reserva se gasta por el fin", "f.reserva is not None and reg.desde >= f.reserva[1]", "f.reserva is not None and (reg.fin or reg.desde) >= f.reserva[1]", L),
 ("la interrupción siempre acaba", 'if reg.modo == "interrumpido" and bb == ACTIVO and', "if False and", L),
 ("interrumpido y a medias, confirmado", 'if reg.modo == "interrumpido" and bb == ACTIVO and', 'if reg.modo == "interrumpido" and', S),
 ("interrumpido antes de una reserva que venció, confirmado (A1)", "superado = f.relevado or (decision is not None and reg.fin <= decision)", "superado = False", None),
 ("con una reserva viva, el corte de red no se confirma", "reg.cuenta and not superado:", "reg.cuenta and not superado and not r:", None),
 ("interrumpido y sin respuesta, libre (M3)", 'if reg.modo == "interrumpido" and contaba:', "if False:", L),
 ("la cuenta que faltaba no se completa", "return a(CONFIRMADA) if reg.cuenta else a(VENCIDA if vencido else SINCOMP, reloj)\n        if bb in", "return a(CONFIRMADA) if reg.cuenta and not (mismo and k.cuenta is None) else a(VENCIDA if vencido else SINCOMP, reloj)\n        if bb in", L),
 ("sin cuenta no vence (A2)", "a(VENCIDA if vencido else SINCOMP, reloj)\n        if bb in", "a(SINCOMP, t)\n        if bb in", S),
 ("lo vencido vuelve a contar si bb no contesta (M1)", "if mismo and era in (AUSENTE, VENCIDA):", "if mismo and era == AUSENTE:", None),
 ("un turno viejo se queda la plaza de la reserva (M4)", "            if otro:\n", "            if False:\n", None),
 ("el reloj se renueva en ausente", "return a(AUSENTE if contaba else VENCIDA, reloj)", "return a(AUSENTE if contaba else VENCIDA, t)", L),
 ("el reloj se renueva si no contesta nadie", "    corriendo = f.reloj if f.reloj is not None else t", "    corriendo = t", S),
 ("bb parado no cuenta", "        if bb in (PARADO, SINEMPEZAR, ARRANCANDO):\n            return a(AUSENTE", "        if False:\n            return a(AUSENTE", L),
 ("nada vence", "t - f.reloj >= PLAZO:", "False:", S),
 ("lo que arranca confirma el turno viejo (A2)", 'SIGUE = {ACTIVO, PARANDO}', 'SIGUE = {ACTIVO, PARANDO, ARRANCANDO}', None),
 ("la reserva que vence no deja su hora (A2)", "reserva=None, sinusar=desde)", "reserva=None)", None),
 ("la reserva que cae a los 90 s no deja su hora", "sinusar=f.sinusar if propio else f.reserva[1])", "sinusar=f.sinusar)", None),
 ("se olvida que el turno se vio muerto", "relevado = f.relevado or (", "relevado = (", None),
 ("se hereda del turno anterior que se vio muerto", "relevado=relevado and (mismo or not leido))", "relevado=relevado)", None),
 ("al retirar, la marca se queda", "relevado=f.relevado and f.sinusar is not None and f.reloj < f.sinusar)", "relevado=f.relevado)", None),
 ("lo que se vio muerto estrena plazo", "        sigue = sigue or (f.relevado and f.reloj is not None)", "        sigue = sigue", None),
 ("la marca de muerto dura aunque vuelva la prueba", "relevado=f.relevado and reloj is not None)", "relevado=f.relevado)", None),
 ("lo que se vio muerto pierde el reloj con el registro caído", "        if f.relevado and (cerrado or f.estado in (AUSENTE, VENCIDA)):", "        if f.relevado and f.estado in (AUSENTE, VENCIDA):", None),
 ("una interrupción nueva hereda un reloj gastado", "(mismo or reg.desde <= f.reloj) else t\n                return a(OCULTA", "True else t\n                return a(OCULTA", None),
 ("no mira si se vio muerto antes de decidir", "f.reloj is not None and f.reloj < decision", "True", None),
 ("la lectura vieja se aplica", "    if t <= f.vista:", "    if False:", L),
]
SECUENCIAS = '''
def secuencias():
    """Las del code-reviewer que las vidas al azar no fabrican."""
    interrumpido = Reg(1, 1, "A", 50_000, "interrumpido")
    f = concede(Fila(), "B", 100_000)
    for t in range(101_000, 5_000_000, 100_000):
        f = vence(aplica(f, t, ACTIVO, interrumpido), t)
    assert not f.ocupa(), "A1"
    muerto = Reg(1, 1, "A")
    f = aplica(aplica(Fila(), 20_000, ACTIVO, muerto), 300_000, PARADO, muerto)
    f = aplica(f, 1_000_000, PARADO, muerto)
    assert not aplica(f, 1_200_000, FALLA, muerto).ocupa(), "M1"
    f = concede(f, "B", 2_000_000)
    for t in (2_000_500, 2_090_000, 2_119_000):
        f = aplica(f, t, ARRANCANDO, muerto)
        assert f.ocupa() == {"B"}, "M4"
    f = aplica(Fila(), 1_000, ACTIVO, Reg(1, 1, "A"))
    f = aplica(aplica(f, 20_000, FALLA, replace(interrumpido, fin=10_000)), 50_000, FALLA, replace(interrumpido, fin=10_000))
    assert f.ocupa() == {"A"}, "M2, M3"
    f = concede(aplica(Fila(), 1_000, ACTIVO, Reg(1, 1, "A")), "B", 1_000_000)
    for t in (1_010_000, 1_290_000, 1_590_000, 1_611_000):
        f = vence(aplica(f, t, ACTIVO, FALLA), t)
        assert f.ocupa(), "M4, registro caído"
    for bb in (ACTIVO, ARRANCANDO):  # máquina apagada y un envío que no llega a arrancar
        for visto in (300_000, 1_000_000):
            f = aplica(aplica(Fila(), 2_000, ACTIVO, muerto), 300_000, PARADO, muerto)
            f = concede(aplica(f, visto, PARADO, muerto) if visto > 300_000 else f, "B", visto + 1_000)
            for t in range(visto + 2_000, 9_000_000, 290_000):
                f = vence(aplica(f, t, bb, muerto), t)
                assert "B" in f.ocupa() or t > visto + PLAZO, "A2, la reserva"
            assert not f.ocupa(), "A2"
    f = concede(aplica(Fila(), 1_000, ACTIVO, muerto), "B", 60_000)  # nunca se vio parado
    for t in range(100_000, 1_600_000, 300_000):
        f = aplica(f, t, ARRANCANDO, muerto)
    assert not f.ocupa(), "A2, arrancando"
    f = concede(aplica(Fila(), 1_000, ACTIVO, muerto), "B", 60_000)
    f = aplica(aplica(f, 100_000, ACTIVO, FALLA), 700_000, ACTIVO, interrumpido)
    assert not vence(f, 1_400_000).ocupa(), "A2, interrumpido"
    f = aplica(aplica(Fila(), 2_000, ACTIVO, muerto), 60_000, ARRANCANDO, interrumpido)
    for t in range(360_000, 3_000_000, 300_000):
        f = aplica(f, t, ARRANCANDO, interrumpido)
    assert not f.ocupa(), "A1"
    f = aplica(aplica(Fila(), 2_000, ACTIVO, interrumpido), 900_000, ACTIVO, Reg(2, 200_000, "B", 800_000, "acabado"))
    assert f.ocupa() == {"B"} and f.reloj == 900_000, "A1, turno nuevo"
    f = concede(replace(aplica(aplica(Fila(), 2_000, ACTIVO, muerto), 300_000, PARADO, muerto)), "B", 950_000)
    f = aplica(aplica(f, 951_000, PARADO, muerto), 1_000_000, FALLA, Reg(2, 960_000, "B", 990_000, "interrumpido"))
    assert vence(f, 1_001_000).ocupa() == {"B"}, "reloj gastado"
    vivo = Reg(1, 900, "B")
    casos = {
        "arrancando": [(2_500, ARRANCANDO, vivo), (7_500, ACTIVO, vivo), (603_000, ACTIVO, vivo), (5_000_000, ACTIVO, vivo)],
        "una lectura arrancando": [(2_500, ACTIVO, vivo), (1_000_000, ARRANCANDO, vivo), (1_005_000, ACTIVO, vivo), (2_000_000, ACTIVO, vivo)],
        "caída de 11 min": [(2_500, ACTIVO, vivo), (900_000, FALLA, FALLA), (1_600_000, FALLA, FALLA), (1_700_000, ACTIVO, vivo)],
        "corte sin ver el parado": [(2_500, ACTIVO, vivo)] + [(x, ACTIVO, FALLA) for x in (700_000, 1_000_000)] + [(1_300_000, ARRANCANDO, replace(vivo, fin=1_200_000, modo="interrumpido")), (1_350_000, ACTIVO, replace(vivo, fin=1_200_000, modo="interrumpido"))],
    }
    for nombre, lecturas in casos.items():  # decisión apuntada después del inicio
        f = concede(Fila(), "B", 1_000)
        for t, bb, reg in lecturas:
            f = vence(aplica(f, t, bb, reg), t)
        assert f.ocupa() == {"B"}, "decisión tardía: " + nombre
    cortado = replace(vivo, fin=200_000, modo="interrumpido")
    f = concede(aplica(Fila(), 950, ACTIVO, vivo), "B", 1_000)  # corte de red con la decisión tardía aún viva
    for t in range(220_000, 3_000_000, 100_000):
        f = aplica(f, t, ACTIVO, cortado)
        assert f.estado == CONFIRMADA and f.ocupa() == {"B"}, "corte con reserva"
    visto = aplica(aplica(Fila(), 2_000, ACTIVO, muerto), 300_000, PARADO, muerto)
    f, dicho = concede(visto, "B", 400_000), replace(muerto, fin=401_000, modo="interrumpido")
    for t in (408_000, 413_000, 1_001_000, 5_000_000):  # la misma respuesta varias veces
        f = vence(aplica(f, t, ACTIVO, dicho), t)
        assert f.ocupa() == ({"B"} if t < 1_000_000 else set()), "visto muerto"
    f = concede(aplica(visto, 1_000_000, PARADO, muerto), "B", 2_000_000)
    for t in (2_090_000, 2_130_000, 9_000_000):  # la reserva cae a los 90 s y el envío arranca tarde
        f = aplica(f, t, PARADO if t == 2_090_000 else ACTIVO, muerto)
        assert not f.ocupa(), "arranca tarde"
    for parado, desde in ((None, 1_100_000), (490_000, 520_000)):  # bb lo cierra cuando la reserva ya cayó
        f = aplica(concede(visto, "B", 400_000), 480_000, ACTIVO, muerto)
        f = aplica(f, 490_000, PARADO, muerto) if parado else aplica(f, 1_010_000, ACTIVO, muerto)
        for t in (desde + 10_000, desde + 15_000, 2_000_000, 9_000_000):
            f = vence(aplica(f, t, ACTIVO, replace(muerto, fin=desde, modo="interrumpido")), t)
            assert f.estado != CONFIRMADA and (parado or not f.ocupa()), "cerrado tarde"
        assert not f.ocupa(), "cerrado tarde"
    f = aplica(concede(visto, "B", 400_000), 403_000, FALLA, dicho)
    f = aplica(aplica(f, 408_000, ACTIVO, FALLA), 430_000, ACTIVO, dicho)
    assert f.ocupa() == {"B"}, "registro caído y visto muerto"
    f = concede(aplica(aplica(Fila(), 1_000, ACTIVO, muerto), 2_000, FALLA, FALLA), "A", 3_000)  # solo no se veía: vuelve la prueba
    for t, bb, reg in ((4_000, ACTIVO, FALLA), (5_000, PARADO, muerto), (6_000, ACTIVO, muerto)):
        f = aplica(f, t, bb, reg)
    assert f.estado == CONFIRMADA, "vuelve la prueba"
    propio = Reg(1, 900, "B")  # se retira una concesión y la anterior, que cayó, es de antes del reloj
    f = aplica(concede(aplica(Fila(sinusar=1_000, turno=propio, estado=CONFIRMADA), 900_000, PARADO, FALLA), "A", 905_000), 905_500, PARADO, FALLA)
    assert f.relevado and aplica(retira(f, 907_000), 930_000, ACTIVO, propio).estado == CONFIRMADA, "retirada"
    f, corto = concede(visto, "B", 400_000), Reg(2, 350_000, "B", 410_000, "interrumpido")
    for t in (411_200, 420_000):  # otro turno, vivo, del que no se vio nada
        f = aplica(f, t, PARADO if t == 411_200 else ACTIVO, corto)
    assert f.estado == CONFIRMADA, "el turno nuevo no hereda"
    f = concede(aplica(Fila(), 1_000, ACTIVO, muerto), "B", 60_000)  # el envío interrumpe el turno que había
    f = aplica(f, 62_000, ACTIVO, replace(muerto, fin=60_100, modo="interrumpido"))
    assert f.ocupa() == {"A", "B"}, "relevo"
    assert aplica(f, 67_000, ACTIVO, Reg(2, 66_000, "B")).ocupa() == {"B"}, "relevo, leído"
    f = concede(Fila(), "A", 0)
    f = aplica(aplica(f, 10, ACTIVO, Reg(1, 5, "A")), 500, ACTIVO, Reg(2, 400, "B"))
    assert aplica(f, 1_000, ACTIVO, Reg(3, 900)).cuenta() == "B", "L3"
    assert not aplica(Fila(), 10, ACTIVO, Reg(1, 5, AJENA)).ocupa(), "M6"
secuencias()
'''


def suelta(codigo):
    r = subprocess.run([sys.executable, "-I", "-c", codigo.split(CORTE)[0] + SECUENCIAS], capture_output=True, text=True)
    return r.returncode, r.stderr.strip().splitlines()[-1:] or ""


def uno(caso):
    i, (n, a, b, prueba) = caso
    assert s.count(a) == 1, (n, s.count(a))
    m = s.replace(a, b)
    if prueba is None:
        rc, e = suelta(m)
        return f"{n}: {'cazado' if rc else 'NO CAZADO'} · {e}"
    open(f"mutante{i}.py", "w").write(m)
    r = subprocess.run([sys.executable, "-I", f"mutante{i}.py", prueba], capture_output=True, text=True)
    fin = (r.stdout.strip().splitlines() or [r.stderr[-150:]])[-1]
    return f"{n}: {'NO CAZADO' if ' 0 con fallo' in fin else 'cazado'} · {fin}"


print("secuencias del revisor sobre la tabla buena:", "pasan" if suelta(s)[0] == 0 else suelta(s), flush=True)
if len(sys.argv) > 1:
    M = [x for x in M if x[3] is None]  # solo las secuencias
with ThreadPoolExecutor(3) as ex:
    for x in ex.map(uno, enumerate(M)):
        print(x, flush=True)
