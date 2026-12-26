Estado: hecho
Hecho: un hilo en marcha deja una cuenta que se renueva tarde y va a la que se renueva antes, si le sobra cuota y tiene sitio; los 16 proyectos fijados a mano que existían están sueltos; el cálculo vuelve a mandar desde las 12:35 del 2026-12-26
Prueba: PR 18 (`dd12ad0`) en `main`, etiqueta `v0.3.4`, instalada a las 12:42 con los ajustes iguales; de los 23 turnos empezados entre las 12:42 y las 12:59, 17 en finoafiliado y 3 en ganaresenas, 0 en siloeads, 0 cortes y 0 esperas; guardia limpia a las 12:44, 12:54 y 13:04
Queda: nada
Ideas: que un hilo que se despierta solo dentro de su proceso también pase por el reparto; hoy bb no pregunta al plugin en ese caso
Detalle: `START.md` · `docs/algoritmo-2026-12-25/SIMULADOR.md` · PR 18 y 19 · hilo thr_f7xp6ksfbt · encargo de thr_emb8nsmwtw

## Contra las palabras de Aitor (2026-12-26)

- «que las primeras cuentas en gastar sean las próximas» [en renovarse] → hecho, en la 0.3.4. Orden real a las 13:05 (`bb claude-switcher spend`): finoafiliado (27-dic 19:00), ganaresenas (27-dic 22:00), joytorm (28-dic 09:00) y después las Team. La primera en renovarse es aitor (27-dic 18:00): ya tiene 5 hilos y le hacen falta 5,1 para agotarse, así que los nuevos van a la siguiente.
- «veo que siloe ads está gastando y se renueva el viernes próximo» → causa: siete hilos de dos proyectos fijados a mano a siloeads el 25-dic a las 10:48 y las 11:09 (registro del plugin, «picked by hand»); un proyecto fijado gana al cálculo. Quién los fijó, sin averiguar. Además, un hilo que no paraba una hora no salía de su cuenta: eso es lo que cambia la 0.3.4. El primero salió de siloeads a las 12:43: «finoafiliado va a perder cuota y se reinicia antes que siloeads».
- «Soltar los 19» (botón) → 16 sueltos por thr_emb8nsmwtw, comprobado en el almacén. Los otros tres son proyectos ya borrados en bb, sin hilos y sin efecto; sueltos a las 13:52 con la 0.3.5. `list` ya no enseña ninguno fijado.

## Lo que no está

- Los turnos largos que ya corrían en siloeads y mariscal acaban donde están: mover un turno a medias lo cortaría. A las 13:05 quedaban 2 en siloeads y 9 en mariscal (16 al instalar).
- Tres de los 23 turnos fueron a mariscal: procesos ya abiertos que siguen solos, sin pasar por el reparto.
- «<cuenta> → mariscal · Picked by hand» al soltar no era el fallo viejo: solo el texto. Lo corrige la 0.3.5.
- La orden de soltar que tardó más de 2 min: sin causa probada, con el servidor a una carga de 60. En `FALLOS-CONOCIDOS.md`.

## Después del primer cierre

- 0.3.5 fusionada (PR 19, `91ec7e7`), etiqueta `v0.3.5` e instalada a las 13:51 con los ajustes iguales: `list` enseña los proyectos fijados. El juez automático paró la fusión hasta que Aitor dijo «Sí, fusiona e instala» (botón, 2026-12-26).

## Lo que he puesto yo

- [SUPUESTO] El plazo: solo se mueve hacia cuentas que se renuevan en menos de 72 h. Elegido con el simulador, 13 demandas (cuenta nuestra): entre un 6 y un 16 % menos de cuota perdida sin que suban los turnos cortados.
- [SUPUESTO] Una revisión de más sobre lo que pide la marcha en la 0.3.5: el revisor independiente comprobó el arreglo del último grave (PASS).

última ronda útil: 3 de 3 (0.3.4) · 2 de 2 (0.3.5)
