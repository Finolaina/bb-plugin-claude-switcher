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

1. Ajuste nuevo `spendUntil` (texto, por defecto ""): fecha ISO 8601 CON zona. Vacío = apagado. Un texto que no es una
   fecha con zona, o un día que no existe (30 de febrero, GASTO-015), = apagado y un aviso en el registro. Pasada la fecha, apagado sin que nadie haga nada.
2. Viaja como dato, no como booleano: `ChoiceOptions.spend = { until, room, at }`. `until`, la fecha; `room`, el
   `opusOverflowRoom` CONFIGURADO; `at`, la hora para la que se juzga. Lo pone `reserveOf()` con `at` = ahora. Donde se
   proyecta una espera (`reservedFor`, la espera de `decideSwitch`, `reserveWait`) se juzga con `at` = hora de envío:
   una espera que cruza la caducidad encuentra la Ultra ya reservada (GASTO-003). Es la hora exacta: con
   el margen y el retardo sorteado tras un fallo, sin retardo antes de un turno (GASTO-016). Abierto si `at < until`: en el
   instante de la fecha ya está cerrado.
3. `opensToSpend(cuenta, opciones)`, función nueva: con `spend` abierto, `room` < 100, un turno de Opus o Sonnet (solo
   esos dos nombres, GASTO-006) apartado de la reserva (`holdsForReserve`), una Max/Ultra con `opusRoom` >= `spend.room`.
   `spendsReservedWeekly` la deja pasar. `overflowsByRoom` NO cambia: la salida por espera larga (umbral −∞) sigue
   exigiendo `noTeamTakes` y no toca `spend.room` (GASTO-001).
4. `afterTeams`: falso para una cuenta de `opensToSpend`, y para una con Fable agotado hasta la semanal mientras el modo
   esté abierto. Compiten con las Team.
5. `rank()` con el modo abierto y un turno de Opus o Sonnet: `[tras las Team, guardada para el usuario, sesión ≥ 75 %,
   −ritmo, cuarto de sesión, fecha de corte, sesión]`. `ritmo` = puntos que se perderían ÷ horas hasta su reinicio
   semanal: primero la que antes se reinicia y más le sobra.
   - Ultra: puntos = `opusRoom`; si Fable está agotado hasta la semanal, `100 − semanal`.
   - Team: puntos = `(100 − semanal) × 0,58`: un punto de semanal de una Team vale 0,58 de una Ultra (300 $ frente a
     520 $ por ventana de Fable, y ambas gastan 51-52 puntos; medido el 2026-12-10 fuera del repo).
   - Sin reinicio conocido, ya pasado, o lectura obsoleta (`stale`): ritmo 0 (GASTO-007).
6. `spend` se reenvía en TODOS los sitios que reconstruyen opciones: `decideSwitch`, `decidePlacement`, `reserveWait`,
   `decideAhead` y `placedOn` (GASTO-005).
7. El cambio anticipado (`aheadTargets`) descarta también las cuentas con marca de límite vigente
   (`limitedUntil(nombre, modelo, proyecto)`), como la colocación (GASTO-002). La cuenta de origen se sigue evaluando.
   Cierra además TEAMRESET-001, apuntado en la 0.2.55, con el modo encendido o apagado.
   Tras compartir las sesiones (hasta 2 s) y antes de escribir, `moveAhead` repite por `stillValid` la misma decisión
   solo con ese destino: marca, plaza, umbral, ajustes y hora de ese momento (GASTO-010, GASTO-017). El cambio tras un
   fallo, el rescate del refresco y la espera adelantada miran que no haya marca ni rechazo nuevos en el destino ni haya
   acabado el modo para un turno al que afecte (`stands`, GASTO-018, GASTO-R1-002 y R1-004). Una espera no se descarta:
   perdería su hora de envío.
   Un turno de Opus o Sonnet no arranca en una cuenta con marca vigente o agotada, tampoco en una Ultra ni sin otra
   alternativa: espera (`teamOut`, GASTO-014).
   La cola donde espera un turno de Opus o Sonnet (`otherThatRuns`, medidas y Team sin leer) descarta las cuentas con
   marca (GASTO-008); la de Fable y Haiku queda como estaba.
   El rescate de un hilo en error (`decideSwitch` con `stuck`) respeta las marcas cuando el modo está abierto para ese
   turno; cerrado, juzga por las lecturas como hoy (GASTO-009).
8. Nada más cambia para Fable ni Haiku, ni en las cuentas agotadas, vetadas o sin plaza, ni en las plazas.
9. `health`: línea `gasto abierto hasta <fecha>` y campo JSON `gasto: {hasta, activo}`. Con el modo abierto, el texto de una Team
   que pierde semanal no dice «va primero»: decide el ritmo (GASTO-013). `gastaAntes` sigue siendo la regla ordinaria.
10. Orden de solo lectura `bb claude-switcher spend`: estado del modo y orden de cuentas para un turno de Opus con el
    modo apagado y encendido, con las Team que solo se conocen por su login (GASTO-019). No cambia nada; es la prueba en
    seco.

Encender: `bb plugin config claude-switcher set spendUntil 2026-12-25T12:00:00+01:00`.
Apagar: `bb plugin config claude-switcher unset spendUntil`.

## Al caducar

Un proyecto con Opus en una Ultra vuelve a la regla de hoy en su siguiente turno: `current-reserved` lo lleva a una
Team con plaza, o se queda si ninguna puede y hay hueco. No se corta ningún turno en marcha.

## Techos

- Solo decide dónde va lo que se coloca o se mueve; no saca de su cuenta a un proyecto que está bien.
- `ritmo` no tiene escalones: los proyectos nuevos se amontonan en una cuenta hasta llenar plazas o bajar su ritmo.
- Un proyecto nuevo lo coloca `thread.created` con el orden de Fable, porque el modelo del hilo aún no se conoce. Si cae
  en una Ultra admitida, su primer turno de Opus se queda ahí sin comparar ritmos (GASTO-004). Se acepta: esa cuenta
  también tiene hueco de sobra, y moverlo costaría otra escritura del proyecto. El ritmo decide cuando hay que mover.
- Una lectura vale hasta dos `refreshMinutes` (`readStale`); después no abre ninguna Ultra por hueco y su ritmo es 0.
  `reserveSpentTillWeekly` sigue admitiendo una lectura obsoleta, como hoy.
- Las marcas de límite van por nombre de cuenta: dos carpetas con la misma cuenta de Claude no comparten marca
  (GASTO-011). Es anterior a este cambio y afecta por igual a todos los caminos. En producción las 12 cuentas son
  distintas, así que hoy no ocurre. Se apunta, no se arregla aquí.
- Un restablecimiento pulsado a mano en la web no levanta las marcas de límite: hay que dar `unblock <cuenta>`.

- El hueco de una Ultra al acabar una espera se mira en la hora de envío más tardía posible (30 s de retardo), y la fecha
  en la exacta (GASTO-R1-005). Con un reinicio dentro de esos 30 s la espera puede elegir una Ultra que aún no tiene
  hueco: al salir, el turno se coloca otra vez con los datos de ese momento.
- El ritmo no mira el umbral del cambio anticipado (95 en producción): una Ultra o Team con la semanal al 95-99 % y el
  reinicio en pocas horas puede ir primero, y al acabar el turno el proyecto se mueve otra vez (TEAMRESET-002 también en
  las Ultra). No es un bucle; con 5 puntos o menos hace falta un reinicio a menos de unas 8 h para que vaya primero.
- El hueco protege la semanal de Fable, no la sesión de 5 h de una Ultra que la tenga. En producción ninguna la tiene
  (`health`, 2026-12-22: «sin tope de 5 h» en las siete).
- `reservedFor` juzga la fecha a la hora de envío sin prueba que lo distinga: solo se nota si se adelanta la fecha con
  una espera ya puesta.
- La garantía de no arrancar en una cuenta marcada vale para Opus y Sonnet con otro modelo de reserva (producción: Fable).
  Con Opus de reserva, lo que se aparta es Fable, y los cambios de la cola y de `teamOut` le alcanzan a él (GASTO-R3-002).
- `spend` cuenta como ocupada una plaza reservada por un turno que no arrancó hasta que algo la caduca: puede dejar fuera
  una Ultra llena por ella unos 90 s o hasta el siguiente refresco. Solo afecta a la vista previa: un despacho real caduca
  las reservas antes de elegir (GASTO-R4-005).
- Una espera de Fable cuyo movimiento se descarta a mitad (otro movimiento, o un hermano que arranca) conserva su hora pero
  sale sin el consejo «pasa a Opus» (revisión independiente, R5-001, medium). Arreglo propuesto: la razón con consejo y
  `noteAdvice` en las dos salidas de `judge`.
- Una plaza de la cola se suelta en el acto en `teamOut`, no en las otras esperas (`heldOff`, `turn.held` sin `seatOn`):
  ahí caduca sola a los 90 s, como antes (revisión independiente, R5-002, low).

## Pruebas

- `policy`: hueco 15 entra y 14,9 no; sin `spend`, orden idéntico al de la 0.2.56; el ritmo ordena Ultra y Team; Team al
  75 % de sesión detrás y al 74 % no; lectura obsoleta; Fable y Haiku sin cambios, también con Opus de modelo preferido;
  umbral 100 cierra; corte exacto de la fecha.
- `switch`: un Opus en una Ultra con hueco se queda y sin el modo se va a la Team; una espera que cruza la caducidad no
  cuenta con la Ultra; `opusInstead` con Fable agotado sigue avisando.
- servidor: fecha futura, instante exacto y pasada; texto inválido y sin zona; espera vencida con hueco negativo y una
  Team que se libera; cambio anticipado con una Ultra marcada por un 429, y con la marca o la caducidad llegando mientras
  se comparten las sesiones; turno en espera con una Team llena y una Ultra marcada; rescate con una Ultra marcada.
- Espera tras un fallo (GASTO-012): evento real de `makeTurnFailedEvent`, sin `stuck`, comprobando cuenta y hora de
  envío a los dos lados del corte, con `noTeamTakes` falso para que solo el modo admita la Ultra.
- Mutantes en `docs/gasto-con-fecha-2026-12-22/mutantes.py`.
