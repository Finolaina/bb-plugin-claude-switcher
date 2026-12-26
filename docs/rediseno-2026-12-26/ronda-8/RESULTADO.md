# Resultado de la ronda 8 (2026-12-26, 19:36): aplazada

La entrega 2 (0.3.6) no se construye sobre esta tabla ni hay ronda 9: era la condición acordada (Fable, 2026-12-26 17:45, con el sí de Aitor por botón, «Último intento (Recomendada)»). Sigue instalada la 0.3.5.

Codex, gpt-6.3-astra, sobre el delta con sha256 `bf8b9329b0eba3d722c2bd41bcf2121a388b362906edecc56f5cf238e86dd0c8`. Veredicto: **REVISE**.

He encontrado dos defectos altos y cuatro medios en el delta. Hay secuencias que permiten volver a contar indefinidamente un turno muerto, perder una reserva posterior y renovar un plazo ya agotado. El modelo ejecutable también discrepa de varias reglas escritas. La entrega 2 solo observa, pero estos defectos afectan al recuento que se pretende validar antes de la entrega 3.

Repetidos en `modelo.py` y ciertos: R8-001, 002, 003, 004 y 006 (cuenta nuestra). R8-005 no se ha comprobado.

## R8-001 · alto

Un turno confirmado en A queda abierto porque se apaga su máquina. bb lo da idle y, transcurridos diez minutos, la fila queda en V. Sin reserva, otro arranque pasa por starting y después active sin llegar a apuntar su inicio. La primera lectura conserva V, pero la segunda devuelve C para el turno muerto porque relevado solo se establece al existir una decisión. Las sucesivas lecturas idénticas mantienen A ocupada indefinidamente. El techo 8 exige que nunca se hubiera visto parado y el 12 contempla precisamente el arranque sin reserva con un turno muerto sin cerrar.

**Arreglo propuesto:** Conservar la evidencia de que el turno vencido se vio parado y de que starting corresponde a otro arranque. Impedir que el active posterior confirme por sí solo aquel turno mientras siga el mismo seq. Añadir la secuencia completa sin concesión al modelo y a las pruebas de la clase.

## R8-002 · alto

Un barrido obtiene archivedAt para un hilo y queda pendiente de aplicar el lote. El hilo se desarchiva y el despacho concede una nueva reserva antes de que termine el barrido. Si la mirada de desarchivado todavía no se ha aplicado, concede conserva vista y la respuesta antigua IDO devuelve Fila(vista=t), eliminando también la reserva nueva. El filtro de antigüedad solo ordena lecturas. El despacho y admitWaiting pueden conceder plazas mientras se espera al lote, como muestran server.ts:1721-1737,2141-2152,7574-7583.

**Arreglo propuesto:** Proteger la concesión posterior frente a resultados pedidos antes de ella mediante su marca de generación o una comprobación equivalente. Aplicar la baja únicamente a los datos anteriores que pueda invalidar y pedir otra lectura cuando haya una concesión posterior. Cubrir el cruce archivar, desarchivar, conceder y aplicar el lote antiguo.

## R8-003 · medio

La nota 167 exige conservar el reloj también para un turno nuevo ya cerrado que había comenzado antes de arrancar ese reloj. El modelo calcula sigue solamente si la fila anterior era suelta y, para otro seq, si además k es None. Por ejemplo, se conoce el turno 1, el 2 empieza y termina sin aviso, fallan ambas fuentes y el turno 1 pasa de O a V. Al recuperarse las fuentes con bb activo y el turno 2 completado antes del primer fallo, suelta recibe false y crea S' con diez minutos nuevos. La fila estaba vencida y la regla escrita exige V'.

**Arreglo propuesto:** Aplicar la comparación entre reg.desde y el reloj anterior también al procesar cierres de otro seq con una fila previa conocida. Conservar el vencimiento cuando corresponda y generar casos de tabla con el inicio anterior, igual y posterior al reloj.

## R8-004 · medio

La cuenta supuesta de una reserva se transmite a turnos posteriores aunque nunca se haya leído como cuenta real. Si el turno 1 se confirmó en A, una reserva en B la consume el turno 2 sin cuenta conocida y empieza el turno 3 sin despacho ni cuenta, k.cuenta es nula y f.supuesta sigue siendo B. El turno 3 se carga a B, pese a que la última cuenta leída durante la vida de la fila fue A. Si no había ninguna cuenta leída, también se desplaza indebidamente la del proyecto.

**Arreglo propuesto:** Distinguir la última cuenta efectivamente leída de la suposición asociada al turno actual. Al cambiar de seq sin una reserva aplicable, usar la última leída o la del proyecto. Añadir una secuencia con dos turnos consecutivos sin cuenta y una reserva que solo corresponde al primero.

## R8-005 · medio

La definición de ido únicamente reconoce archivedAt o un 404. El repositorio contempla borrado lógico y distingue deletedAt de archivedAt en ThreadResponse. server.test.ts:10142-10149 incluye una respuesta de threads.get con deletedAt y estado error. Ante esa respuesta, la tabla propuesta trataría el hilo como parado y podría conservar una reserva hasta los 90 segundos o un turno abierto durante diez minutos, en lugar de eliminar ambos al comprobar el borrado.

**Arreglo propuesto:** Clasificar también deletedAt no nulo como ido, antes de interpretar el estado del hilo, tanto en la lista como en threads.get. Cubrir un borrado lógico con archivedAt nulo y una reserva viva.

## R8-006 · medio

La tabla exige tratar como «no contesta» un cierre que cambia para el mismo turno. El modelo únicamente rechaza regresiones de seq, la desaparición del turno y su reapertura. Si ya se había leído un completed y una respuesta posterior del mismo seq dice interrupted con bb activo, el modelo acepta el cambio y puede convertir S' en C* sin reloj. La prueba sinfin evita deliberadamente estas combinaciones en modelo.py:303-305, por lo que no verifica esta frontera.

**Arreglo propuesto:** Rechazar como lectura de registro fallida un cambio del modo o de la hora de un cierre ya conocido para el mismo seq. Añadir pruebas explícitas de respuestas contradictorias y comprobar que conservan las garantías de la fila anterior.

## Si se retoma

- [SUPUESTO] R8-001 y casi todo lo que encontró el code-reviewer salen de lo mismo: bb dice que un hilo está en marcha, no qué turno corre, y la tabla lo deduce. Antes de otra vuelta a la tabla, buscar una fuente que lo diga.
- El lector del registro sí ha aguantado: 428 comparaciones con los procesos reales en 12 pasadas (26-dic, de 17:30 a 19:21), todas iguales; fuera quedan los hilos cuyo proceso no se veía (de 2 a 4 por pasada). Cuenta nuestra.
- Quedan sin hacer en esta rama: los arreglos de la ronda 3 de código (`source`, `value` y `providerThreadId` según el SDK, lecturas que se cortan de verdad, refresco que no se retrasa) y el límite de tiempo de dos pruebas del CI (`OPUS-0236-R3-001` y «a read that never answers…»), que pasan de 5 s.
- Tercer camino visto en team4 el 26-dic: un proceso que sigue solo y empieza un turno sin despacho. Es la columna L × «un turno nuevo, abierto, con cuenta».
