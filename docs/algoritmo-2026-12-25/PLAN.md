# Un solo cálculo para elegir cuenta (0.3.0)

Encargo de Aitor (2026-12-25, hilo thr_2a857hgswg): «no sé si en vez de poner estas reglas puedes poner como un
algoritmo o algo que decida a qué cuenta va de una manera más óptima», «que los hilos no se corten […] pero que las
cuentas se maxeen al máximo posible», «hay que darles caña a las que primero se reinician», «no quiero que se queden
hilos colgados, si no hay uno que vaya a otro», «no podemos arrastrar cosas muertas durante mucho tiempo». Lo demás es de
la sesión que delega y se marca [SUPUESTO].

## La fórmula

Todo se cuenta en hilos. Para cada cuenta:

    hilos que necesita = puntos que aún puede dar / (puntos que gasta un hilo por hora × horas hasta su reinicio)

- Con menos hilos que esos, va a perder cuota: sus puntos son gratis. Entre las que están así gana la que se reinicia
  antes.
- Con tantos o más, se agota antes del reinicio: sus puntos son caros. Va detrás, primero la que menos corta está.
- Cuántos hilos mete a la vez en una Team depende de lo que le quede de sesión: con la sesión recién empezada caben al menos 3 (team4 tuvo 3 el 2026-12-26 a las 16:31, sin ningún corte). No hay un tope fijo de 2; el de verdad es `seatsTeam`.
- Una Team cuya sesión de 5 h se acabaría antes de reiniciarse, o una cuenta casi agotada que no llega a su reinicio, va
  la última: ahí el turno se corta. No se prohíbe: si no hay otra, el turno va (nadie espera con cuota en otra cuenta).
- Fable: a Opus se le descuenta lo que Fable puede gastar de verdad en esa Ultra antes del reinicio (gasto de Fable de
  todas las cuentas × horas / cuentas que lo llevan, con tope en lo que queda de su ventana). Cerca del reinicio es casi 0.
- Los puntos por hilo y hora se aprenden de las muestras (Ultra y Team aparte): el uso pesa distinto según la promoción.

Cambios sobre el diseño de partida y por qué:

- La moneda es «hilos», no «puntos por hora»: un punto de Team vale 0,54 de uno de Ultra (cuenta nuestra, 18 al 25-dic: $ de lista por punto, 37/69), y en hilos las
  dos se comparan solas.
- Entre las que tienen sobrante gana el reinicio más cercano y no «la que más puntos por hora pierde»: mientras a una le
  basten sus hilos deja de estar entre las que pierden, así que no se amontona, y lo de las lejanas se puede gastar
  después. Se comparan las dos en el simulador (abajo).
- El ritmo de una cuenta es hilos × gasto medio de un hilo de su plan, no la pendiente de sus últimas muestras: la
  pendiente tarda en ver los hilos que acaban de entrar y todos irían a la misma. La pendiente sí cuenta para la sesión
  de 5 h, donde manda la mayor de las dos.

## Mover un hilo

La cuenta es de cada hilo, no del proyecto. bb lo permite: `bb.providers.experimental_contributeEnv("claude-code", …)`
recibe `threadId` y lo que devuelve gana a la variable del proyecto (bb 0.51.0, `start-server.js:160636`,
`mergeHostAndProviderEnvironment`). Lo que contesta ahí es lo que se cuenta: si la variable del proyecto cambió entre el
despacho y el arranque, el turno se apunta donde corre de verdad.

- Caché fría (último turno hace 1 h o más) o hilo nuevo: la mejor cuenta.
- Caché caliente: se queda, salvo que su cuenta no pueda con el turno, lo vaya a cortar, o haya otra con sobrante que se
  pierde en menos de 6 h (6 h y no 12: los mismos cortes con menos de la mitad de traslados con la caché caliente,
  `SIMULADOR.md`). «Lo vaya a cortar», en caliente, es en la próxima media hora (`leaveHorizonH`). Igualar porcentajes no mueve a nadie. Tras moverse, 1 h de descanso.
- Caché caliente en una cuenta sin sobrante (desde la 0.3.4; Aitor, 2026-12-26: «que las primeras cuentas en gastar sean
  las próximas»): sale hacia la cuenta con sobrante que antes se reinicia, si es antes que la suya y en menos de 72 h
  (`soonerMs`). Cuenta como «sin sobrante» también la que tiene la sesión o la semana a punto de cortar; una sin leer,
  no. Nunca hacia una cuenta con sesión de 5 h (las Team). `SIMULADOR.md`, «Salir en caliente».
- `use` a mano (proyecto): sus hilos van ahí mientras la cuenta pueda.

## Mando

`balance`: `rules` (lo de la 0.2.57) · `shadow` (manda lo de la 0.2.57 y se apunta lo que elegiría el cálculo) · `on`.
Vuelta atrás: `bb plugin config claude-switcher set balance rules`. Encendido, no cuentan `spendUntil`,
`opusOverflowRoom`, `reserveShare`, `roomMoveGap`, `otherModelUpTo`, `seatsFollowLoad`, `switchAheadPercent`,
`switchAheadOtherPercent`, `stuckMoveMinutes`, `maximumWaitHours` ni `paceHoldsBackground` (el freno de ritmo:
`health` y el panel lo dan por apagado mientras tanto).

## Dónde se prueba (costuras)

1. `rankAccounts` / `placeThread` (`src/balance.ts`): los casos con nombre del encargo. No ve el servidor.
2. `learnRates`: gasto por hilo desde muestras. No ve si las muestras son buenas.
3. El servidor con el arnés de bb (`message.dispatch`, `turn.failed`, el entorno que recibe el hilo): colgados y plazas.
4. `scripts/simulador`: la semana real, turno a turno, con la política de la 0.2.57 (sus funciones de verdad) y la nueva.

## Dudas

Criba hecha el 2026-12-25: ninguna para Aitor (plazas, «caducar» y qué hacer con la cuota sobrante ya las contestó en
thr_2a857hgswg). 

## Decidido por el camino

- La cuenta va por hilo (bb lo permite).
- `balance` con tres posiciones, y no borrar las reglas viejas en esta versión: hacen falta para la sombra y la vuelta
  atrás. Se quitan en una versión posterior, cuando `on` lleve un tiempo.
- Encendido, el despacho toma un camino propio y corto (`balancedDispatch`) en vez de disfrazar cada hilo de proyecto por
  las reglas de la 0.2.57: las reglas no se tocan y al apagarlo mandan las mismas reglas de antes.
- La cuenta por defecto (`~/.claude`) es «sin variable», y lo que el plugin da a un hilo no puede quitar la del proyecto.
  La primera vez que un hilo iría allí, la variable del proyecto se quita **para siempre** (`openDefault`); mientras tanto
  esa cuenta está cerrada para él y va a la siguiente. Los demás hilos no la necesitan: cada uno recibe la suya. Guardarla
  y reponerla al volver a `rules` se probó y se quitó: dos revisiones seguidas encontraron ahí la mayoría de los fallos
  graves (carreras entre quitar, reponer y elegir a mano).
- Un límite corta y el turno se reintenta **ya**, sin hora: su despacho elige cuenta o espera. Una marca por cuenta agotada, así
  que cada hilo que falla allí sale una vez.
- Sin cuenta que pueda, el mensaje espera como mucho 5 min entre preguntas y entra en cuanto una lectura enseña una
  libre. Un turno de Fable que espera dice si Opus arrancaría ya, y en qué cuenta: cambiar de modelo lo decide la persona.
- Reinicio regalado (caso 6): se reconoce porque la semana general cae sin que cambie su fecha de reinicio (medido en
  `history --dias 7`: 11 casos del 22 al 25-dic, en todos la fecha queda igual). Una ventana de un modelo que cae sola no
  lo es: puede ser una lectura atrasada.
- Proceso matado (SIGKILL/SIGTERM, caso 7): un reintento al minuto y no más, para no repetir en bucle un turno que agota
  la memoria de su máquina.
- Hilo parado: 15 min con una pregunta abierta (`parkedMinutes`), o 45 min sin ningún evento (`SILENT_MS`) [SUPUESTO: no
  medido]. Solo suelta su plaza; el hilo sigue y la recupera al moverse. Vale también con `rules`.
- Un límite de uso no gasta intentos con `on`: cada uno marca su cuenta y el siguiente va a otra; sin ninguna, espera.
  Un rechazo de la red o del servicio sigue como en la 0.2.57.
- Un «límite» en una cuenta que, leída después del fallo, tiene cuota de sobra (todas sus ventanas por debajo del 90 %) la
  cierra solo para ese hilo, no para los demás, y cada vez por más tiempo (10 min, 20, 40… hasta 6 h) [SUPUESTO]. Un
  turno cuyo límite es suyo (su modelo, su contexto) da vueltas cada vez más despacio y nunca se queda colgado; un mensaje
  nuevo empieza de cero. Dejarlo en error a la tercera se probó y se quitó: tres revisiones seguidas encontraron ahí
  carreras con `provider-retry`, con la recarga y con el mensaje siguiente.
- Vuelta a `rules`: los proyectos sin variable siguen desde la cuenta por defecto y las reglas los reparten en su siguiente
  turno (`bb claude-switcher rebalance --apply` lo hace de una vez con los parados). La conversación de cada hilo se
  enlaza en la cuenta de su proyecto justo antes de su siguiente turno (`leftOn`, `bringBack`), también tras una recarga.
- Un hilo del que ya no se sabe la cuenta (14 días parado, o fuera de los 500 más recientes que se guardan) se coloca como si viniera de la de
  su proyecto, y antes se buscan sus conversaciones en todas.
- Parar un turno a mano no lo relanza: bb 0.51.0 solo anuncia `turn.failed` de un hilo que queda en error
  (`start-server.js`, `buildTurnFailedEvent` y `requireFailedTurn`).
