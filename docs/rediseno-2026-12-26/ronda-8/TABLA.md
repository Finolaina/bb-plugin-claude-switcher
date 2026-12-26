# Rediseño, delta de la ronda 8: la tabla entera de una plaza

**APLAZADA, sin construir**: la ronda 8 de Codex, la última, dio 2 altos (`RESULTADO.md`).

Cambia una parte del plan aprobado (`docs/rediseno-2026-12-26/PLAN.md`), en la entrega 2: donde decía que un aviso crea, cambia o quita la fila de un turno. Sustituye al delta de la ronda 7 (6 altos y 4 medios).
Encargo de Fable, 2026-12-26 17:45, con el sí de Aitor: la tabla de transiciones entera, los once puntos colocados en ella y un code-reviewer sin contexto antes de Codex (han sido dos lecturas: 2 altos y 7 medios, luego 2 altos y 3 medios; al comprobar los arreglos, 1 alto y luego 3 medios de una misma clase, que se cerró con una marca en la fila en vez de deducirla del reloj; todos, corregidos aquí). **Se revisa solo este delta.**
La entrega 2 solo mira: no decide plazas, reparto, respuesta a bb ni culpa de un fallo. «Ocupa» se fija aquí porque la entrega 3 lo usará; en la 2 se enseña en `health` y no actúa.

## La idea, en cuatro frases

1. **Una lectura son dos preguntas al mismo hilo, en este orden: su estado en bb y su registro.** Cada fila de la tabla es una respuesta doble; por eso no hay que ordenar entre sí avisos, listas y registros.
2. **Un aviso no es una entrada de la tabla: solo pide una lectura.** Perdido, repetido o cruzado, cambia cuándo se mira, nunca qué se apunta.
3. **La reserva la pone y la quita el plugin**, porque la decidió él.
4. **Hay un solo reloj por turno**: desde cuándo falta una prueba de que corre donde se cuenta. A los 10 min, deja de ocupar. Solo lo para o lo estrena un hecho leído, nunca un aviso.

La tabla la escribe un modelo que se ejecuta (`modelo.py`; sus pruebas, en `mutantes.py` al lado). No es el plugin: es este diseño puesto a prueba.

## De dónde sale cada respuesta

**Estado en bb.** En un barrido, `threads.list` con todas sus páginas; en una mirada suelta, `threads.get`. **Que un hilo no salga en la lista no dice nada**: se le pregunta a él con `threads.get`.

| bb lo da | Estados de bb | Qué significa |
|---|---|---|
| activo | `active` | corre un turno: puede ser uno que ya había empezado |
| parando | `stopping` | igual, y se está parando |
| arrancando | `starting` | arranca **otro** turno. Para uno que ya estaba abierto, es como «parado» |
| sin empezar | `pending` | nunca ha tenido un turno (24 hilos de 3.708, los 24 sin ningún evento). Es «parado», salvo que no hace caer la reserva a los 90 s |
| parado | `idle`, `error` | no corre nada |
| no contesta | error, forma o estado desconocidos, o 3 s | no se sabe |
| ido | `archivedAt` puesto, o 404 | el hilo ya no está |

**Registro** (`events.list`): el último `turn/started`, con su `seq`, su hora de inicio y, si lo hay, su fin con hora y modo: `completed` y `failed` son «fin»; `interrupted`, «cierre por interrupción». Un turno se cierra una sola vez (ninguno con dos cierres en 4.921 turnos cerrados con su inicio a la vista).
El registro solo crece: si una respuesta «pierde» un turno ya leído o reabre uno cerrado, vale como «no contesta». También lo es un error, una forma desconocida, 3 s sin respuesta o no haber cabido en el barrido; si la lista sí llegó, el estado en bb de ese hilo se da por sabido.

**Cuenta** (`accountAt`, como hasta ahora, también la de un turno ya cerrado):
- **Sabida**: no cambia para ese turno.
- **Aún sin saber**: el registro no la dice todavía, su lectura falló, o no está entre las cuentas encontradas en ese momento. Se vuelve a preguntar en cada lectura. Si ya se sabía y ahora falla, se conserva la sabida.
- **Ajena**: la variable está puesta fuera del plugin. La fila sigue la misma tabla y **no ocupa plaza de nadie**, como hoy.

Mientras no se sabe, se cuenta en la **supuesta**: la de la reserva, si el turno empezó tras la decisión; si no, la última leída mientras el hilo tuvo fila; si no, la del proyecto. El primer barrido va detrás de encontrar las cuentas; si eso falla, van «aún sin saber».

Solo hilos con proveedor Claude Code, ocultos incluidos: la lista y el hilo lo traen, y se mira antes de crear la fila.
Cifras del 2026-12-26 contra bb 0.51, solo lectura; cuenta nuestra. Un hilo que no existe da 404 `thread_not_found`.

## Estados

Un hilo tiene, por separado, **como mucho una reserva y como mucho un turno**. Ocupa una plaza por cada cuenta distinta de los dos.

| | Estado | ¿Ocupa al admitir? | Reloj |
|---|---|---|---|
| **R** | reservada: decidida, su turno no se ha visto empezar | sí, en la cuenta elegida | desde la decisión: cae a los 90 s si bb da el hilo parado, y a los 10 min en todo caso |
| **L** | libre: ningún turno que contar. Sin reserva, no hay fila | no | no |
| **C** | en marcha confirmada: turno abierto, con cuenta | sí, en la leída | no |
| **C\*** | confirmada, con el turno cerrado por interrupción y el hilo otra vez activo (corte de red) | sí, en la leída | no |
| **O, O\*** | oculta: era C o C\* y ya no hay prueba | sí, en la leída | 10 min; parado mientras bb lo dé en marcha |
| **S** | sin comprobar: turno abierto, cuenta aún sin saber | sí, en la supuesta | 10 min |
| **S'** | sin comprobar: bb da algo en marcha y el registro no enseña un turno abierto | sí, en la leída o la supuesta | 10 min |
| **A** | ausente: turno abierto en el registro y bb ya no da el hilo en marcha | sí, en la leída o la supuesta | 10 min |
| **V, V'** | vencida, o que ya se vio muerta. La fila se guarda para no volver a contarla | no | gastado |

Reservada, en marcha confirmada, oculta, sin comprobar y ausente son los que pidió Fable. **L** y **V** son míos: sin ellos no se puede decir a dónde va lo que se suelta y lo que vence.

## La tabla: qué hace una lectura

Columnas: el estado antes. `↑`, el reloj empieza ahora; `·`, sigue el que había; sin marca, no hay reloj. **✕: esa respuesta no puede darse en ese estado**, porque el registro solo crece: un turno cerrado no se reabre ni cambia de cierre, y el último turno no desaparece; si llega, vale como «no contesta».
«Parado» incluye «sin empezar». «Un turno nuevo» es uno con `seq` mayor que el último leído. S' y V' valen para los dos cierres: la fila dice cuál.

### Sin reserva

| El registro dice | bb lo da | **L** | **C** | **C\*** | **O** sin reloj | **O** | **O\*** | **S** | **S'** | **S'** sin turno | **A** | **A** sin cuenta | **V** | **V** sin cuenta | **V'** | **V'** sin turno | **V'** de una reserva |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| el mismo turno, abierto; cuenta sabida (ahora o de antes) | activo, parando | ✕ | C | ✕ | C | C | ✕ | C | ✕ | ✕ | C | C | C | C | ✕ | ✕ | ✕ |
| el mismo turno, abierto; cuenta sabida (ahora o de antes) | arrancando, parado | ✕ | A↑ | ✕ | A↑ | A· | ✕ | A· | ✕ | ✕ | A· | A· | V· | V· | ✕ | ✕ | ✕ |
| el mismo turno, abierto; cuenta sabida (ahora o de antes) | no contesta | ✕ | C | ✕ | C | C | ✕ | C | ✕ | ✕ | A· | A· | V· | V· | ✕ | ✕ | ✕ |
| el mismo turno, abierto; cuenta aún sin saber | activo, parando | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | S· | ✕ | ✕ | ✕ | S· | ✕ | V· | ✕ | ✕ | ✕ |
| el mismo turno, abierto; cuenta aún sin saber | arrancando, parado | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | A· | ✕ | ✕ | ✕ | A· | ✕ | V· | ✕ | ✕ | ✕ |
| el mismo turno, abierto; cuenta aún sin saber | no contesta | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | S· | ✕ | ✕ | ✕ | A· | ✕ | V· | ✕ | ✕ | ✕ |
| el mismo turno: fin | activo, parando, arrancando | ✕ | S'↑ | ✕ | S'↑ | S'↑ | ✕ | S'↑ | S'· | ✕ | S'↑ | S'↑ | S'↑ | S'↑ | V'· | ✕ | V'· |
| el mismo turno: fin | parado | ✕ | L | ✕ | L | L | ✕ | L | L | ✕ | L | L | L | L | L | ✕ | L |
| el mismo turno: fin | no contesta | ✕ | L | ✕ | L | L | ✕ | L | S'· | ✕ | L | L | L | L | V'· | ✕ | V'· |
| el mismo turno: cierre por interrupción | activo | ✕ | C\* | C\* | C\* | C\* | C\* | C\* | C\* | ✕ | C\* | C\* | C\* | C\* | C\* | ✕ | V'· |
| el mismo turno: cierre por interrupción | parando, arrancando | ✕ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'· | ✕ | S'↑ | S'↑ | S'↑ | S'↑ | V'· | ✕ | V'· |
| el mismo turno: cierre por interrupción | parado | ✕ | L | L | L | L | L | L | L | ✕ | L | L | L | L | L | ✕ | L |
| el mismo turno: cierre por interrupción | no contesta | ✕ | O\*↑ | O\*↑ | O\*↑ | O\*· | O\*· | O\*· | S'· | ✕ | O\*· | O\*· | L | L | V'· | ✕ | V'· |
| un turno nuevo, abierto, con cuenta | activo, parando, no contesta | C | C | C | C | C | C | C | C | C | C | C | C | C | C | C | C |
| un turno nuevo, abierto, con cuenta | arrancando, parado | V↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | V↑ | V↑ | V↑ | V↑ | V↑ |
| un turno nuevo, abierto, sin cuenta | activo, parando, no contesta | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ |
| un turno nuevo, abierto, sin cuenta | arrancando, parado | V↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | V↑ | V↑ | V↑ | V↑ | V↑ |
| un turno nuevo, ya cerrado: fin | activo, parando, arrancando | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ |
| un turno nuevo, ya cerrado: fin | parado, no contesta | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L |
| un turno nuevo, ya cerrado: interrupción | activo | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* |
| un turno nuevo, ya cerrado: interrupción | parando, arrancando | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ |
| un turno nuevo, ya cerrado: interrupción | parado | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L |
| un turno nuevo, ya cerrado: interrupción | no contesta | L | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | L | L | L | L | L |
| el mismo turno, con fin hace 1 s o menos | activo, parando, arrancando, parado | ✕ | L | ✕ | L | L | ✕ | L | L | ✕ | L | L | L | L | L | ✕ | L |
| el mismo turno, con fin hace 1 s o menos | no contesta | ✕ | L | ✕ | L | L | ✕ | L | S'· | ✕ | L | L | L | L | V'· | ✕ | V'· |
| un turno nuevo, con fin hace 1 s o menos | lo que sea | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L |
| el mismo turno, interrumpido hace 1 s o menos | activo, parando, arrancando, parado | ✕ | L | L | L | L | L | L | L | ✕ | L | L | L | L | L | ✕ | L |
| el mismo turno, interrumpido hace 1 s o menos | no contesta | ✕ | O\*↑ | O\*↑ | O\*↑ | O\*· | O\*· | O\*· | S'· | ✕ | O\*· | O\*· | L | L | V'· | ✕ | V'· |
| un turno nuevo, interrumpido hace 1 s o menos | activo, parando, arrancando, parado | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L |
| un turno nuevo, interrumpido hace 1 s o menos | no contesta | L | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | L | L | L | L | L |
| ningún turno, nunca | activo, parando, arrancando | S'↑ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | S'· | ✕ | ✕ | ✕ | ✕ | ✕ | V'· | ✕ |
| ningún turno, nunca | parado | L | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | L | ✕ | ✕ | ✕ | ✕ | ✕ | L | ✕ |
| ningún turno, nunca | no contesta | L | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | S'· | ✕ | ✕ | ✕ | ✕ | ✕ | V'· | ✕ |
| no contesta | activo, parando | S'↑ | O | O\* | O | O | O\* | S· | S'· | S'· | O | S· | O | V· | V'· | V'· | V'· |
| no contesta | arrancando | S'↑ | A↑ | S'↑ | A↑ | A· | S'↑ | A· | S'· | S'· | A· | A· | V· | V· | V'· | V'· | V'· |
| no contesta | parado | L | A↑ | L | A↑ | A· | L | A· | L | L | A· | A· | V· | V· | L | L | L |
| no contesta | no contesta | L | O↑ | O\*↑ | O↑ | O· | O\*· | S· | S'· | S'· | A· | A· | V· | V· | V'· | V'· | V'· |

### Con una reserva sin usar

| El registro dice | bb lo da | **R** sola | **R**, turno ya leído | **R**, turno visto muerto | **C** | **C\*** | **O** sin reloj | **O** | **O\*** | **S** | **S'** | **S'** sin turno | **A** | **A** sin cuenta | **V** | **V** sin cuenta | **V'** | **V'** sin turno | **V'** de una reserva |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| el mismo turno, abierto; cuenta sabida (ahora o de antes) | activo, parando, no contesta | ✕ | ✕ | ✕ | C +R | ✕ | C +R | C +R | ✕ | C +R | ✕ | ✕ | A· +R | A· +R | V· +R | V· +R | ✕ | ✕ | ✕ |
| el mismo turno, abierto; cuenta sabida (ahora o de antes) | arrancando, parado | ✕ | ✕ | ✕ | A↑ +R | ✕ | A↑ +R | A· +R | ✕ | A· +R | ✕ | ✕ | A· +R | A· +R | V· +R | V· +R | ✕ | ✕ | ✕ |
| el mismo turno, abierto; cuenta aún sin saber | activo, parando, no contesta | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | S· +R | ✕ | ✕ | ✕ | A· +R | ✕ | V· +R | ✕ | ✕ | ✕ |
| el mismo turno, abierto; cuenta aún sin saber | arrancando, parado | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | A· +R | ✕ | ✕ | ✕ | A· +R | ✕ | V· +R | ✕ | ✕ | ✕ |
| el mismo turno: fin | activo, parando, arrancando, parado | ✕ | R | R | R | ✕ | R | R | ✕ | R | R | ✕ | R | R | R | R | R | ✕ | R |
| el mismo turno: fin | no contesta | ✕ | R | R | R | ✕ | R | R | ✕ | R | S'· +R | ✕ | R | R | R | R | V'· +R | ✕ | V'· +R |
| el mismo turno: cierre por interrupción | activo, parando, arrancando, parado | ✕ | R | R | R | R | R | R | R | R | R | ✕ | R | R | R | R | R | ✕ | R |
| el mismo turno: cierre por interrupción | no contesta | ✕ | R | R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*· +R | O\*· +R | O\*· +R | S'· +R | ✕ | O\*· +R | O\*· +R | R | R | V'· +R | ✕ | V'· +R |
| un turno nuevo, abierto, con cuenta (empezó antes de la decisión) | activo, parando, no contesta | C +R | C +R | C +R | C +R | C +R | C +R | C +R | C +R | C +R | C +R | C +R | C +R | C +R | C +R | C +R | C +R | C +R | C +R |
| un turno nuevo, abierto, con cuenta (empezó antes de la decisión) | arrancando, parado | V↑ +R | V↑ +R | V↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | V↑ +R | V↑ +R | V↑ +R | V↑ +R | V↑ +R |
| un turno nuevo, abierto, sin cuenta (empezó antes de la decisión) | activo, parando, no contesta | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R | S↑ +R |
| un turno nuevo, abierto, sin cuenta (empezó antes de la decisión) | arrancando, parado | V↑ +R | V↑ +R | V↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | A↑ +R | V↑ +R | V↑ +R | V↑ +R | V↑ +R | V↑ +R |
| un turno nuevo, ya cerrado: fin (empezó antes de la decisión) | lo que sea | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R |
| un turno nuevo, ya cerrado: interrupción (empezó antes de la decisión) | activo, parando, arrancando, parado | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R |
| un turno nuevo, ya cerrado: interrupción (empezó antes de la decisión) | no contesta | R | R | R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | R | R | R | R | R |
| el mismo turno, con fin hace 1 s o menos | activo, parando, arrancando, parado | ✕ | R | R | R | ✕ | R | R | ✕ | R | R | ✕ | R | R | R | R | R | ✕ | R |
| el mismo turno, con fin hace 1 s o menos | no contesta | ✕ | R | R | R | ✕ | R | R | ✕ | R | S'· +R | ✕ | R | R | R | R | V'· +R | ✕ | V'· +R |
| un turno nuevo, con fin hace 1 s o menos (empezó antes de la decisión) | lo que sea | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R |
| el mismo turno, interrumpido hace 1 s o menos | activo, parando, arrancando, parado | ✕ | R | R | R | R | R | R | R | R | R | ✕ | R | R | R | R | R | ✕ | R |
| el mismo turno, interrumpido hace 1 s o menos | no contesta | ✕ | R | R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*· +R | O\*· +R | O\*· +R | S'· +R | ✕ | O\*· +R | O\*· +R | R | R | V'· +R | ✕ | V'· +R |
| un turno nuevo, interrumpido hace 1 s o menos (empezó antes de la decisión) | activo, parando, arrancando, parado | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R |
| un turno nuevo, interrumpido hace 1 s o menos (empezó antes de la decisión) | no contesta | R | R | R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | R | R | R | R | R |
| el mismo turno, interrumpido después de la decisión | activo | ✕ | C\* +R | R | C\* +R | C\* +R | C\* +R | R | R | R | R | ✕ | R | R | R | R | R | ✕ | R |
| el mismo turno, interrumpido después de la decisión | parando, arrancando, parado | ✕ | R | R | R | R | R | R | R | R | R | ✕ | R | R | R | R | R | ✕ | R |
| el mismo turno, interrumpido después de la decisión | no contesta | ✕ | R | R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*· +R | O\*· +R | O\*· +R | S'· +R | ✕ | O\*· +R | O\*· +R | R | R | V'· +R | ✕ | V'· +R |
| un turno nuevo, interrumpido después de la decisión (empezó antes de la decisión) | activo | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R | C\* +R |
| un turno nuevo, interrumpido después de la decisión (empezó antes de la decisión) | parando, arrancando, parado | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R | R |
| un turno nuevo, interrumpido después de la decisión (empezó antes de la decisión) | no contesta | R | R | R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | O\*↑ +R | R | R | R | R | R |
| ningún turno, nunca | activo, parando, arrancando, parado | R | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | R | ✕ | ✕ | ✕ | ✕ | ✕ | R | ✕ |
| ningún turno, nunca | no contesta | R | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | ✕ | S'· +R | ✕ | ✕ | ✕ | ✕ | ✕ | V'· +R | ✕ |
| no contesta | activo, parando | R | R | R | O +R | O\* +R | O +R | O +R | O\*· +R | S· +R | R | R | A· +R | A· +R | V· +R | V· +R | R | R | R |
| no contesta | arrancando, parado | R | R | R | A↑ +R | R | A↑ +R | A· +R | R | A· +R | R | R | A· +R | A· +R | V· +R | V· +R | R | R | R |
| no contesta | no contesta | R | R | R | O↑ +R | O\*↑ +R | O↑ +R | O· +R | O\*· +R | S· +R | S'· +R | S'· +R | A· +R | A· +R | V· +R | V· +R | V'· +R | V'· +R | V'· +R |
| un turno nuevo, abierto, con cuenta (empezó tras la decisión) | activo, parando, no contesta | C | C | C | C | C | C | C | C | C | C | C | C | C | C | C | C | C | C |
| un turno nuevo, abierto, con cuenta (empezó tras la decisión) | arrancando, parado | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ |
| un turno nuevo, abierto, sin cuenta (empezó tras la decisión) | activo, parando, no contesta | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ | S↑ |
| un turno nuevo, abierto, sin cuenta (empezó tras la decisión) | arrancando, parado | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ | A↑ |
| un turno nuevo, ya cerrado: fin (empezó tras la decisión) | activo, parando, arrancando | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ |
| un turno nuevo, ya cerrado: fin (empezó tras la decisión) | parado, no contesta | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L |
| un turno nuevo, ya cerrado: interrupción (empezó tras la decisión) | activo | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* | C\* |
| un turno nuevo, ya cerrado: interrupción (empezó tras la decisión) | parando, arrancando | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ | S'↑ |
| un turno nuevo, ya cerrado: interrupción (empezó tras la decisión) | parado | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L |
| un turno nuevo, ya cerrado: interrupción (empezó tras la decisión) | no contesta | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ |
| un turno nuevo, con fin hace 1 s o menos (empezó tras la decisión) | lo que sea | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L |
| un turno nuevo, interrumpido hace 1 s o menos (empezó tras la decisión) | activo, parando, arrancando, parado | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L | L |
| un turno nuevo, interrumpido hace 1 s o menos (empezó tras la decisión) | no contesta | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ | O\*↑ |


Notas de lectura:
- **Pasados los 90 s, la tabla con reserva es la misma con una sola diferencia**: si bb da el hilo `idle` o `error`, la reserva cae. El modelo lo comprueba casilla a casilla al escribir la tabla.
- **Un turno que ya no se podía confirmar no resucita porque arranque otra cosa.** Si su reloj empezó **antes** de decidir un envío, la fila lo apunta (**visto muerto**) y lo que bb dé en marcha es ese envío: A y V siguen como estaban y no estrena plazo por ninguna puerta, con la reserva viva y también cuando cae sin usarse, a los 90 s o a los 10 min. Con un cierre por interrupción, igual: no pasa a C\* si se cerró, o si su reloj empezó, antes de esa decisión. La marca es de ese turno: se va al leer uno nuevo, al irse la fila, al retirar la concesión que la puso o si vuelve a haber prueba de que corre (O que pasa a C). **Si la decisión fue antes, vuelve a C o a C\* como siempre.** En la tabla con reserva, A, V y V' son del primer caso.
- **Con una reserva viva**, «en marcha» sin turno abierto es de ella: por eso ahí S' se suelta. Solo si el último turno se interrumpió **después** de decidir no se sabe si es un corte de red o el envío que lo releva: se cuentan los dos (C\* +R) hasta leer el turno siguiente.
- **R, tres columnas.** Con una reserva, la fila guarda el último turno leído aunque ya no cuente, para que repetir la misma respuesta no dé otra casilla. Al retirar la concesión, si no hay turno que contar, se va la fila.
- Cerrado hace 1 s o menos y bb en marcha es el estado viejo, no otro turno: bb cambia el estado entre 1 y 82 ms **después** de apuntar el fin (72 hilos). Se suelta y se vuelve a mirar a los 5 s. A partir de 1 s es otro turno que arranca, porque bb da el hilo en marcha hasta 6,6 s **antes** de apuntar el inicio (41 hilos): S'.
- «Parado» solo pesa contra un turno que empezó antes de preguntar. Si empezó después, la casilla es la de «activo». Con «arrancando» vale igual hasta 1 s antes de preguntar [SUPUESTO; medido: `active` llega como mucho 6 ms después de apuntar el inicio].
- Un turno nuevo que ya había empezado cuando el reloj echó a andar no estrena plazo, esté abierto o cerrado: `·` en vez de `↑`, y V o V' si ya estaba gastado.
- «Cierre por interrupción» con la cuenta sin saber: S' donde pone C\* u O\*; con una reserva viva y bb «activo», R.
- **V' de una reserva**: la decisión venció sin que se viera empezar su turno.

## La tabla: lo que no es una lectura

| Entrada | La reserva | El turno |
|---|---|---|
| Se concede una plaza: al despachar, al salir de la cola (`admitAll`) o en «Send now» | R nueva, con su cuenta y su hora, en el mismo paso; sustituye a la que hubiera. **Dejar pasar el mensaje otra vez es decidir otra vez**: puede arrancar desde ese momento | igual |
| El plugin retira su concesión: el envío vuelve a esperar, o su cuenta ya no sirve | cae | igual |
| El plugin pasa la reserva a otra cuenta porque es la que de verdad contesta | R en esa cuenta, **con la hora que tenía**: el envío es el mismo | igual |
| El envío va a correr con una variable puesta fuera | cae | igual; al leerlo, su cuenta es ajena. Hasta entonces, S en la del proyecto |
| El login de una cuenta se conoce (`rekey`) | igual: se guarda el nombre de la cuenta y se agrupa al contar | igual |
| Se aparca o se reanuda un hilo parado (`parkStill`: 15 min con una pregunta, 45 sin eventos) | igual | igual. Aparcar es de la plaza, no del turno, como dice el plan: C sigue siendo C y la plaza aparcada no ocupa. Se compara su cuenta igual que la de los demás |
| Plazas de fuera de bb (`reserve`) | no pasan por aquí: no tienen hilo | – |
| Pasan 90 s desde la decisión | se pide una lectura; decide la tabla | igual |
| Cae sin que se viera empezar su turno (90 s con el hilo parado, o 10 min) | la fila, si queda, guarda la hora de esa decisión | lo que diga la tabla o la línea siguiente |
| Pasan 10 min desde la decisión | cae | en L pasa a V' de una reserva, con el reloj de la decisión; en los demás, igual |
| Pasan 10 min del reloj | igual | O, S y A pasan a V; O\* y S', a V' |
| `ido` (archivado o borrado) | cae | L |
| Lectura pedida antes que la última aplicada | igual | igual |
| Cualquier aviso: empieza, acaba, falla, mensaje cancelado, archivado, desarchivado, borrado | igual; pide una lectura | igual; pide una lectura |
| Se recarga el plugin | se pierde | se pierde; un barrido al momento lo vuelve a leer desde L |

- Los plazos de 10 min no son un temporizador: se calculan al mirar la fila y al contar. El de 90 s sí programa una lectura; si se perdiera, la hace el barrido.
- «Mensaje cancelado» no quita la reserva porque eso solo lo sabe un aviso: cae a los 90 s. Ese es el coste de la frontera.
- Tras una recarga, hasta que acaba el primer barrido `health` dice «primera pasada pendiente» y no se compara nada. En la entrega 3 tampoco se admitirá a nadie hasta entonces, con 10 min como tope si bb no contesta.

## Cuándo se lee

- **Mirada**: 0,5 s después del primer aviso de un hilo [SUPUESTO]; los que lleguen entre tanto van en la misma. Por hilo, una en curso y una pendiente: 20 avisos son una lectura, o dos. Si sale O, S, S' o A, o L con bb en marcha, se repite a los 5 y a los 30 s [SUPUESTO]; después, el barrido.
- **Barrido**: cada 5 min **de reloj propio, de inicio a inicio**, sin esperar al refresco del consumo ni a ninguna otra tarea; nunca dos a la vez. Lee la lista, y el registro de lo que bb da en marcha y de toda fila guardada, también las V.
- 8 hilos a la vez, 3 s por hilo y 10 s por barrido, con `signal` para cortar de verdad. **Los que se quedan sin tiempo van los primeros en el siguiente**, se cuentan en `health` y para la tabla son «no contesta».
- Las lecturas de un barrido se aplican juntas. La hora en que se pidió la última aplicada se guarda por hilo aunque la fila se vaya, hasta el barrido siguiente.

## Cuánto dura lo que se cuenta de más o de menos

| Qué pasa | Hasta cuándo |
|---|---|
| Acaba un turno y llega su aviso | 0,5 s más la lectura (3 s como mucho) |
| Acaba y no llega ningún aviso | el barrido siguiente: 5 min y 10 s, **si caben todos**; si no, uno más por cada tanda que no cupo |
| Acaba y el registro no contesta | 10 min desde la primera lectura sin prueba; antes, si contesta |
| La máquina se apaga entera | hasta que bb lo da parado y se lee (5 min y 10 s), más 10 min |
| Un envío no llega a arrancar | 90 s y una lectura con el hilo parado; 10 min si bb lo da en marcha, sin empezar o no contesta |
| Dos plazas del mismo hilo (el turno anterior sin leer y la reserva nueva) | hasta leer el anterior |
| Empieza un turno sin pasar por el reparto | sin contar hasta su aviso o el barrido |

**Techos escritos.**
1. Máquina apagada y bb sin decir qué hilos corren, pero con el registro contestando: un turno que no se vio parado sigue contado hasta que bb conteste, porque el registro lo da abierto.
2. Mientras dura un corte de red, bb da el turno por cerrado y el hilo por parado: no se cuenta hasta que vuelve.
3. Un turno que empieza con el registro caído estrena su propio plazo al leerse.
4. Registro caído y bb dándolo en marcha: se cuenta en la última cuenta leída, que puede no ser la del turno nuevo. Dura lo que dure la caída.
5. Un turno que empieza solo entre la decisión y el arranque gasta la reserva; el del envío se cuenta al leerlo.
6. Una recarga entre la decisión y el arranque pierde la reserva: el turno se cuenta al arrancar.
7. Tras una recarga, o si la fila ya se soltó, se olvida qué se vio muerto y qué decisiones vencieron: un turno muerto puede ocupar una vez, 10 min; y uno interrumpido, mientras bb dé el hilo `active`.
8. **Si el registro lo da abierto, bb lo da activo y nunca se vio parado, se cuenta**, aunque el proceso haya muerto: no hay otra fuente que lo desmienta. Dura hasta que bb lo dé parado. Lo mismo, si el turno se interrumpió después de la última decisión y bb da el hilo `active` sin apuntar otro.
9. Un envío que el plugin deja pasar una y otra vez (otro plugin lo retiene) mantiene su reserva mientras lo siga dejando pasar: cada vez puede arrancar. Hoy pasa lo mismo: `Seats` la caduca a los 90 s y la vuelve a dar al preguntar.
10. bb que alterna «parado» y «en marcha» sin apuntar ningún turno: cada arranque es un hecho nuevo y ocupa hasta 10 min (con el último turno interrumpido, lo que dice el 7).
11. Una decisión apuntada después del `turn/started` de su propio turno («Send now») no se gasta con él y dura lo suyo (90 s o 10 min). No ocupa de más: es la misma cuenta que el turno. Solo si el turno acaba antes, la plaza sigue hasta los 90 s. Si se cruzara con la decisión del envío siguiente, manda la última apuntada hasta leer su turno.
12. Sin reserva y con un turno muerto sin cerrar, lo que arranca no se cuenta hasta que se apunta su inicio.
13. Un turno interrumpido y reanudado (C\*) al que se le decide otro envío mientras corre deja de contarse en la lectura siguiente: queda la reserva, y luego nada hasta leer el turno nuevo. Igual, uno sin cuenta sabida que sufre el corte en sus primeros segundos con la decisión apuntada tarde, o que tarda más de 10 min en tener cuenta. Cuenta de menos, nunca de más.

## Los once puntos, cada uno en su casilla

| Punto | Dónde cae |
|---|---|
| R7-001, la reserva se perdía | Entrada «Se concede una plaza», en el mismo paso, también desde la cola. Solo cae por las filas de la columna «La reserva» o por un turno empezado tras la decisión |
| R7-002, faltaba el inicio de lo acabado | Con reserva, «un turno nuevo, ya cerrado (empezó tras la decisión)»: L, S' o C\*, sin reserva; «empezó antes»: sigue R, con C\* si se interrumpió después de decidir |
| R7-003, la cuenta que falta | Columna S × «el mismo turno, abierto; cuenta sabida»: C, o A si bb no lo da en marcha. Mientras falte, S o A con su reloj, y luego V |
| R7-004, bb en marcha y registro acabado | Las filas de cierre × «activo, parando, arrancando»: S'; las de «hace 1 s o menos»: L |
| R7-005, el aviso que retrasaba la caducidad | Columna A × «el mismo turno, abierto» y «parado»: A con su reloj. El aviso no es entrada |
| R7-006, caen los dos a la vez | Columna C × «no contesta» y «no contesta»: O, y el reloj empieza |
| R7-007, los que no caben | Fila «no contesta», y van los primeros en la siguiente |
| R7-008, el barrido esperaba a otros | No es una casilla: es cada cuánto se mira. Reloj propio |
| R7-009, otros proveedores | No es una casilla: es a quién se mira. No tienen fila |
| R7-010, archivar y desarchivar | Entrada `ido`: L. Desarchivar es un aviso: pide una lectura desde L |
| Corte de red | «Cierre por interrupción», del mismo turno o de uno nuevo, × «activo»: C\*; × «no contesta»: O\* si ya ocupaba |

**El tercer camino de team4** (un proceso que sigue solo y empieza un turno sin despacho) es la columna L × «un turno nuevo, abierto, con cuenta» y «activo»: C, en la cuenta que dice el registro.

## Cómo se ha probado la tabla

- **Vidas al azar** (`modelo.py 10000`): la verdad de un hilo durante 2 h, con envíos que no arrancan, se quedan a medias o se deciden después de su inicio, turnos sin despacho o en cuenta ajena, cuenta que tarda, cortes de red, máquina apagada (y después un envío que no arranca), bb o el registro caídos hasta 25 min, juntos o no, y avisos perdidos, repetidos, tardíos o ninguno. Comprueba que
  ocupa donde corre desde la decisión hasta el fin, que nada se suelta sin prueba ni plazo, que nada ocupa más de lo escrito, que con bb sano un barrido deja la tabla igual a la verdad, que con avisos y sin ellos sale lo mismo, que ningún reloj se mueve y que una lectura vieja no cambia nada. 10.000 vidas, 0 fallos.
- **Nada ocupa sin fin** (`modelo.py sinfin`): 1.617.408 repeticiones de hasta tres respuestas distintas durante 50 min. Solo queda ocupada una plaza con el turno en marcha según las dos fuentes, o por los techos 1, 4 y 10. 0 fallos.
- **Visto muerto** (`modelo.py muerto`): un turno visto muerto antes de decidir un envío que se atasca, y todas las series de cuatro respuestas con tres ritmos. 311.040 secuencias, 0 fallos.
- **Reglas cambiadas a propósito** (`mutantes.py`): 32, una cada vez; las 32 se cazan. Las secuencias de las lecturas del code-reviewer, dentro.
- **Lo que esto no prueba**: archivar, recargar, la cola, dos hilos a la vez, el tope de tiempo del barrido y que el código haga lo que dice la tabla.

## Qué se compara, qué se arregla y cómo se construye

- **Se compara solo lo asentado**: C y C\* sin mirada pendiente ni reserva viva, y L o V con la plaza de hoy aún contada. `health` da cuántos quedan sin comparar y desde cuándo el más viejo. Cada comparación va al registro del plugin: es la noche en paralelo. La guardia no se toca.
- **En la misma entrega**, los arreglos de la ronda 3 de código: `source`, `value` y `providerThreadId` según el SDK 0.6.15, lecturas que se cortan de verdad y refresco que no se retrasa.
- **Pruebas**: las secuencias de las tres rondas de código, primero en rojo; una por casilla, sacadas de la tabla que escribe el modelo; las vidas al azar y «sin fin» contra la clase de verdad, comparada con el modelo respuesta a respuesta; y archivar, desarchivar, recargar, 20 avisos en ráfaga, un barrido donde no caben todos y un refresco lento.
  Después, contraste con los procesos reales antes de instalar, y la noche en paralelo.
- **Fuera**: cambiar la fuente del recuento (entrega 3), las plazas de hoy, la guardia y la 0.3.2.
