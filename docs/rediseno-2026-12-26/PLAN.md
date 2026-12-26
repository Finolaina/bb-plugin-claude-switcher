# Plan: una sola fuente para saber en qué cuenta corre cada turno

**Estado, 2026-12-26 19:36:** la entrega 2 está aplazada, sin construir ni instalar. Por qué, en `ronda-8/RESULTADO.md`.

Decidido por Fable el 2026-12-26 a las 12:00 (hilo thr_2a857hgswg), con seis condiciones, después de la 0.3.4. Marcha fina,
tope 8 rondas. Este plan se revisa antes de construir. Las cifras son cuenta nuestra.

## Problema

La cuenta de un turno en marcha se reconstruye desde cinco sitios que pueden contradecirse: `given`, `placedThreads`,
`hiddenOn`, `running-seats` y la cuenta del proyecto. De ahí salen L-044, reabierto en las rondas 5, 6, 7 y 8, las dos vueltas a
`rules` de la guardia (25-dic 21:44 y 26-dic 11:44) y los siete hallazgos de la segunda ronda de la 0.3.4.

## Idea

**El apunte por turno ya existe y lo escribe bb.** Al arrancar un proceso guarda en el registro del hilo una identidad
(`thread/identity`) y su entorno (`provider.env-resolved`), con la cuenta; `turn/started` y `turn/completed` abren y cierran cada
turno. Comprobado el 2026-12-26: la cuenta que sale de ahí coincide con la del proceso vivo en 32 de 32 hilos (antes, 46 de 46),
con cualquier `balance` y sobreviva o no el plugin a una recarga. En 1.470 arranques, un proceso nunca se apunta después del
`turn/started` de su turno.

Así que el plugin no guarda otro apunte: lo lee. Guardar una copia propia es lo que ha fallado cuatro veces.

## Diseño

Un módulo nuevo, `src/corre.ts`, con una tabla en memoria `hilo → { turno, cuenta, estado, desde }`. Es la única que dice en qué
cuenta corre un turno. `Seats` sigue llevando la ocupación y la toma de ahí; las reservas que da la cola (`admitNext`), las
plazas de fuera de bb (`reserve`) y el agrupar por cuenta real (`seatKey`) no cambian, y despacho, `reserve`, `health` y `seats`
siguen mirando la misma ocupación.

| Estado | Cuándo | Ocupa plaza | Se quita |
|---|---|---|---|
| `reservado` | el despacho deja pasar el turno | sí, en la cuenta elegida | al arrancar, o a los 90 s como hoy (`SEAT_TTL_MS`) |
| `visto` | el registro dice en qué cuenta arrancó su proceso | sí, en esa | con el fin de ese turno |
| `sin comprobar` | en marcha y el registro no se ha podido leer o no lo dice | sí, en la reservada o en la del proyecto | al leerse, o a los 10 min de reloj desde la primera lectura fallida [SUPUESTO]: entonces pasa a `sin plaza` |
| `sin plaza` | caducó sin comprobarse y el turno sigue abierto, que se sepa | no | al leerse pasa a `visto`, con la antigüedad de su turno: ocupa plaza si trabaja y sigue parado si lo estaba; o con el fin de ese turno |

Parado (15 min con una pregunta o 45 sin eventos) no es un estado de la tabla: es de la plaza, como hoy.

### Leer el registro

- Se lee **el arranque de un turno concreto, esté abierto o cerrado**: el del `turn/started` pedido (por defecto, el último), la
  última identidad anterior a él y el primer entorno que sigue a esa identidad y va antes de la identidad siguiente, con su mismo
  `providerThreadId`. Ese entorno puede ir antes o después del `turn/started`: los dos órdenes existen. Los entornos que vengan
  detrás son consultas intermedias y no cuentan. Si falta el entorno, no se sabe todavía y se vuelve a leer en el refresco siguiente.
- Dos lecturas: el último límite de turno (un evento) y la página de identidad y entorno. No se corta por la secuencia del
  `turn/started`. Si la identidad más nueva de la página es posterior a él, hay otro proceso: vale la anterior. Si entre medias
  llega otro aviso del hilo, el resultado se tira.
- bb da 100 eventos como mucho. Si la identidad no sale en esa página, se piden hasta dos páginas más hacia atrás; después, no se
  sabe.
- **Una lectura fallida no degrada lo ya visto**: mientras sea el mismo turno se conserva la cuenta. `Sin comprobar` solo existe
  para un turno que nunca se ha visto, y su plazo no se renueva.
- **En cada refresco, también en el que se pide a mano, se lee el último límite de turno de todos los hilos de la tabla**, vistos o
  no: así un aviso de fin perdido se quita en el refresco siguiente. La segunda lectura solo se pide si el turno es otro o aún no se
  ha visto. Son unas 40 lecturas de un evento con 40 turnos, más las de los nuevos. No hay rotación.
- **Caducar quita la plaza, no el seguimiento.** Un turno `sin plaza` sigue en la tabla y se lee en cada refresco: si el registro vuelve
  en el minuto 11, se cuenta donde corre, sin estrenar antigüedad: la condición de parado se mira antes de volver a contarlo, también en
  el refresco a mano, y si lleva 20 minutos en una pregunta no ocupa plaza hasta que se reanude; si su fin se perdió, se cierra también para el proyecto (`turnsUnderWay`). `health` los
  enseña aparte, con los `sin comprobar`.
- **Las correcciones de una pasada se aplican juntas.** Primero se leen todas; después, en un solo paso sin esperas, se descartan las
  de turnos que ya no son los mismos, se cambian todas las cuentas y se liberan las plazas; y solo entonces se deja pasar a la cola.
  Así dos hilos cruzados entre dos cuentas llenas no abren un hueco que no existe.

### Contestar a bb (`contributeEnv`)

En este orden: (1) variable puesta fuera del plugin: no se contesta y se suelta la reserva; (2) el hilo tiene un turno en marcha,
parado o no: se contesta su cuenta de la tabla y no se decide ni se reserva nada; (3) tiene reserva: esa cuenta, y si era la de por
defecto y el proyecto tiene ahora variable, la reserva pasa a donde va a correr; (4) nada («Send now»): se decide y se reserva en el
mismo paso.

En (4) el envío no se puede parar, así que siempre hay plaza: si todas las cuentas están llenas, corre donde estaba (o donde está su
proyecto) y ocupa plaza por encima del tope, como dice hoy el README; no se encola nada. La reserva se guarda con su propia marca. Si
después no se puede llevar la conversación al destino, la misma marca pasa sin esperas a la cuenta que de verdad se contesta, o se
suelta si no se contesta ninguna. Una reserva posterior del mismo hilo lleva otra marca y no se toca.

### A quién se culpa de un fallo

La cuenta se toma de la tabla antes de soltar la plaza, con su estado. Solo `visto` o `reservado` marcan límite, sesión o rechazo
de una cuenta. Con `sin comprobar` o `sin plaza`, o si el turno ya no está en la tabla, se lee en ese momento **el arranque del turno que falló**, por su
`turnId` y la petición que lo abrió, aunque bb ya lo haya cerrado; nunca «el último abierto», que puede ser ya el reintento. Un
rechazo antes de que haya turno es de la reserva de esa petición. Si sigue sin saberse, no se marca a nadie y el turno se reintenta
como hoy. Vale igual para los rescates y los reintentos.

**El fallo se apunta como pendiente antes de la primera espera**, por su petición y aunque aún no se sepa la cuenta: mientras se lee y
se juzga, la consulta de `provider-retry` contesta `blocked`. Al acabar se quita solo la marca de esa petición.

### Cuándo se borra

- **Por prueba, nunca por ausencia**: un `turn/completed` de ese turno (bb lo pone también como `failed` o `interrupted`), el aviso
  de fin o el hilo borrado. Que un hilo falte en una lista no borra nada.
- **Proceso muerto**: si bb se entera, cierra el turno y se borra ahí. Si no se entera, el plugin no tiene cómo verlo desde dentro,
  porque el proceso está en otra máquina. Primer paso de la entrega 2: matar a mano el proceso de un hilo de prueba en el NUC y en el
  i9 y mirar qué apunta bb. **Si no apunta nada, se vuelve a Fable antes de seguir**, porque su primera condición pide borrarlo. La
  opción que propongo entonces: 45 min sin eventos cierran el turno del todo, también para el proyecto, con independencia de
  `parkedMinutes`.

### Qué se va

`hiddenOn`, `running-seats`, `underWayAtLoad`, `unseated`, `countUnseated`, `seatStarted` y el campo `seen`. `placedThreads` se queda
solo para elegir la siguiente cuenta de un hilo. Con `rules` y `shadow` se cuenta igual; cambia quién decide, no dónde corre.

## Las dos dudas de Fable del 25-dic

1. **Purga de `hiddenOn` con la lista de turnos incompleta**: desaparece. No hay `hiddenOn` ni purga por ausencia.
2. **Carrera de `over` en `contributeEnv`** (volver a decidir entre el despacho y la toma de plaza): desaparece. Con reserva no se
   vuelve a decidir; sin ella, decidir y reservar son un solo paso sin esperas en medio.

## Entregas, cada una con su revisión

1. **`list` enseña los fijados** (marcha normal, lo primero; es la 0.3.5, ya construida): cuenta, desde cuándo, y los de proyectos borrados aparte. Soltar se
   apunta como soltar. La fecha se guarda desde ahora; de lo anterior se dice que no se sabe. El 26-dic había 19 que nadie veía.
2. **El recuento nuevo, solo mirando** (fino): se calcula y se compara en cada refresco; no decide nada.
3. **El recuento nuevo, mandando** (fino): cambia la fuente y se quitan los sitios viejos.
4. **La 0.3.2 rehecha** (normal): si origen y destino resuelven a la misma carpeta de conversaciones, no se miran una a una al mover un
   hilo. La comprobación va atada a la lista de cuentas y a sus rutas: si cambia algo, falta una o no se lee, el camino de ahora.
   Si el origen no se sabe, es una estimación o hay conversaciones pendientes de recuperar, el atajo solo vale cuando **todas** las
   cuentas donde podría estar comparten carpeta. Prueba: dos con carpeta común y una tercera aparte.

## Cómo se prueba

- En rojo primero: las cuatro secuencias de L-044, las dos de la guardia, las de la 0.3.4 y las de las revisiones de este plan
  (también: fallo antes del primer refresco, rescate tras una recarga, reintento ya empezado, entorno después del inicio, aviso de fin
  perdido, envío forzado con todo lleno y con la conversación que no se pudo llevar, registro caído más de diez minutos que luego vuelve (con el turno trabajando, parado en una pregunta y con un límite
  antes del refresco siguiente), la consulta de `provider-retry` mientras se lee el arranque de un turno ya retirado, y dos
  hilos cruzados con un tercero en la cola, en los dos órdenes de respuesta), con el registro de bb simulado, que rechaza más
  de 100 eventos y respeta `beforeSeq` y el orden como el de verdad.
- **Noche en paralelo con la entrega 2.** La comparación es **por hilo y turno**, no por totales: dos hilos cambiados entre dos cuentas
  dan los mismos totales. Para cada uno, la cuenta de la tabla nueva y la de su proceso en el NUC y el i9. Lo que no se puede ver
  (Mac), las reservas y lo que arranca o acaba en esos segundos se cuentan aparte. Dentro de la noche, al menos una recarga del plugin y
  un proceso matado a mano, de un hilo de prueba propio.
- **Se pasa a la 3 solo con cero diferencias** y diciendo cuántos no se pudieron ver. La guardia aprende antes a comparar por hilo y
  avisa de los `sin comprobar`; sigue puesta hasta otra noche con cero descuadres ya con la 3.
- **Vuelta atrás**: `bb plugin install git:https://github.com/Finolaina/bb-plugin-claude-switcher@v<la anterior>`. La entrega 3 deja
  vacías `running-seats` y `hidden-turns` al arrancar, para que la versión vieja no lea cuentas de otro día. Se prueba la vuelta con un
  turno que cambia de cuenta entre medias; los fijados y las plazas de fuera se conservan.

## Cuándo se para

Un hallazgo reabierto tres veces es parar y avisar a Fable, no otro arreglo. Si la noche en paralelo enseña que el registro de bb
no dice la cuenta en algún caso repetido, la idea de este plan no vale y se vuelve a pensar.

## Riesgos

- Depende de que bb siga apuntando identidad y entorno. Si una versión deja de hacerlo, todo sale `sin comprobar`: se ve en
  `health` y la guardia avisa.
- Más lecturas al servidor, que a ratos va cargado. Se mide en la noche en paralelo.

## Revisión y primera comprobación

- Aprobado por Codex Astra el 2026-12-26 en la sexta ronda (de 8), sobre el sha256 `3fcfaf78…8aa8b03` de este texto sin esta sección. Rondas en `~/.claude/claudex-runs/switcher-rediseno/`.
- **Proceso muerto: bb se entera en las dos máquinas** (2026-12-26, 13:02 en el i9 y 13:04 en el NUC). Matado a mano (SIGKILL) el proceso de un hilo de prueba propio, bb apunta en segundos `provider/error` y `turn/completed` con `failed`, y el plugin suelta la plaza. No hace falta volver a Fable por la condición 1. Sin probar: una máquina que se apaga entera.
