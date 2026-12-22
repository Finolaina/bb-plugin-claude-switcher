# Plan 0.2.57: gastar las Ultra también con Opus y Sonnet hasta una fecha (`spendUntil`)

Encargo de Aitor (2026-12-22): «tenemos que gastar en tres días mucho», «quiero que haya más hilos […] sobre todo en
las cuentas Ultra», «que abramos un poco los límites […] que hagas esa comprobación». La sesión que delega pide un
modo APAGADO por defecto, con fecha de caducidad y una orden para encenderlo. Encenderlo lo decide Aitor.

## Hoy (0.2.56, ajustes de producción)

- `reserveSpentTillWeekly`: Opus/Sonnet entra en una Ultra con Fable al 100 % hasta que se renueva su semanal, detrás
  de las Team.
- `overflowsByRoom` (`opusOverflowRoom` 15): entra en una Ultra con hueco ≥ 15 solo si NINGUNA Team puede
  (`noTeamTakes`), también detrás.
- Fuera de eso, un Opus en una Ultra la deja y va a una Team (`current-reserved`), y la Team se agota en su ventana de
  5 h.
- Hueco = `(100 − semanal) − reserveShare × (100 − Fable)` (`opusRoom`): lo que se puede gastar sin quitarle a Fable.

Medido en 7 días (cuenta nuestra, `history --dias 7`): como mucho 28 hilos a la vez con 102 plazas; 7 ratos con
alguien esperando. De los 100 últimos movimientos de proyecto, 39 fueron por una cuenta en su límite y 25 por la regla
«Ultra solo para Fable» (ida a una Team y vuelta). Ningún 429 de concurrencia ni 529.

## Cambio

1. Ajuste nuevo `spendUntil` (texto, por defecto ""): fecha ISO 8601 CON zona. Vacío = apagado. Pasada la fecha,
   apagado sin que nadie haga nada: se evalúa con el reloj en cada decisión (`now < until`, corte exacto: en el
   instante de la fecha ya está apagado). Un texto que no es una fecha con zona = apagado y un aviso en el registro.
   El servidor lo resuelve a un booleano `spendNow` en `reserveOf()`, que ya usan todos los caminos, y se reenvía por
   `decideSwitch`, `decidePlacement`, `reserveWait` y `decideAhead` como `opusOverflowRoom`.
2. `overflowsByRoom`: con `spendNow`, no exige `noTeamTakes`. El umbral sigue siendo `opusOverflowRoom` y el hueco
   sigue guardando lo que Fable necesita. Con `opusOverflowRoom` 100, el modo no abre nada: esa orden manda.
3. `afterTeams`: con `spendNow` es falso. Las Ultra admitidas compiten con las Team.
4. `rank()` con `spendNow` y un modelo apartado de la reserva (`holdsForReserve`): `[0, guardada para el usuario,
sesión ≥ 75 %, −ritmo, cuarto de sesión, fecha de corte, sesión]`. `ritmo` = puntos que se perderían ÷ horas hasta
   su reinicio semanal: primero la que antes se reinicia y más le sobra.
   - Ultra: puntos = `opusRoom`; si Fable está agotado hasta la semanal, `100 − semanal`.
   - Team: puntos = `(100 − semanal) × 0,58`: un punto de semanal de una Team vale 0,58 de una Ultra (300 $ frente a
     520 $ por ventana de Fable, y ambas gastan 51-52 puntos; medido el 2026-12-10 fuera del repo).
   - Sin reinicio conocido o ya pasado: ritmo 0.
5. Nada cambia para Fable ni Haiku, en las cuentas agotadas, marcadas, vetadas o sin plaza, ni en las plazas.
6. `health`: línea `gasto abierto hasta <fecha>` y campo JSON `gasto: {hasta, activo}`.
7. Orden de solo lectura `bb claude-switcher spend`: estado del modo y orden de cuentas para un turno de Opus con el
   modo apagado y encendido. No cambia nada; es la prueba en seco.

Encender: `bb plugin config claude-switcher set spendUntil 2026-12-25T12:00:00+01:00`.
Apagar: `bb plugin config claude-switcher unset spendUntil`.

## Al caducar

Un proyecto con Opus en una Ultra vuelve a la regla de hoy en su siguiente turno: `current-reserved` lo lleva a una
Team con plaza, o se queda si ninguna puede y hay hueco. No se corta ningún turno en marcha.

## Techos

- Solo decide dónde va lo que se coloca o se mueve; no saca de su cuenta a un proyecto que está bien.
- `ritmo` no tiene escalones: los proyectos nuevos se amontonan en una cuenta hasta llenar plazas o bajar su ritmo.
- Las lecturas van hasta `refreshMinutes` por detrás.
- Un restablecimiento pulsado a mano en la web no levanta las marcas de límite: hay que dar `unblock <cuenta>`.

## Pruebas

- `policy`: Ultra con hueco 15 entra y con 14,9 no; con `spendNow` falso, orden idéntico al de la 0.2.56; el ritmo
  ordena Ultra y Team; Team al 75 % de sesión detrás y al 74 % no; Fable y Haiku sin cambios; umbral 100 cierra.
- `switch`: un Opus en una Ultra con hueco se queda; sin el modo se va a la Team.
- servidor: el ajuste con la fecha en el futuro, en el instante exacto y pasada; texto inválido y fecha sin zona.
- Mutantes en `docs/gasto-con-fecha-2026-12-22/mutantes.py`.
