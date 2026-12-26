Estado: hecho; el rediseño que salió después, aplazado sin construir
Hecho: un solo cálculo elige la cuenta de cada hilo y está encendido; ningún hilo espera a una cuenta si otra puede con su turno; un hilo parado suelta su plaza; plazas en 16 (Ultra) y 7 (Team)
Prueba: 0.3.5 instalada, `balance on` (`bb plugin list` y `bb plugin config claude-switcher`, 2026-12-26 19:39); a esa hora, 12 cuentas usables y 0 hilos esperando cuenta; vuelta atrás probada el 25-dic a las 17:03
Queda: la guardia sigue puesta hasta una noche con cero descuadres; el recuento único de plazas (entrega 2 del rediseño), aplazado; la 0.3.2, aplazada
Ideas: antes de otra vuelta al recuento, buscar una fuente que diga qué turno corre; bb solo dice que el hilo está en marcha
Detalle: `START.md` · `docs/algoritmo-2026-12-25/` · `docs/rediseno-2026-12-26/PLAN.md` · PR 14, 15 y 17 a 21 · hilo thr_f7xp6ksfbt · encargo de thr_2a857hgswg

## Contra las palabras de Aitor (2026-12-25)

- «un algoritmo o algo que decida a qué cuenta va de una manera más óptima» → hecho. Manda desde el 25-dic a las 16:57, con dos parones de la guardia: 5 min esa noche y 52 min el 26 (11:44 a 12:35).
- «gastar primero las cuentas que van a caducar más pronto» y «hay que darles caña a las que primero se reinician» → hecho en el reparto. La primera en reiniciarse, mariscal, acabó en el 77 % (26-dic 10:59); con las reglas, entre 51 y 55 % (cuenta nuestra, con supuestos: `PRIMERA-NOCHE.md`). No todo es del cálculo: 400 de los 692 turnos de esa noche iban fijados a mano.
- «que las cuentas se maxeen al máximo posible» → parcial. A las 19:39 del 26-dic, las que se reinician el 27 van por el 58 % (aitor, 18:00), el 24 % (finoafiliado, 19:00) y el 49 % (ganaresenas, 22:00). Sobra cuota porque no hay trabajo que la gaste: repartir mejor no crea trabajo, y abrirlo va en otro hilo.
- «que los hilos no se corten» → en las primeras 18 horas (25-dic 16:57 a 26-dic 11:00), 0 cortes por límite. En el simulador, entre 23 y 605 turnos cortados según la demanda, siempre menos que con las reglas (`SIMULADOR.md`).
- «No quiero que se queden hilos colgados, si no hay uno que vaya a otro» → hecho. Desde que se encendió, la guardia no ha visto a nadie esperando más de su plazo con otra cuenta libre (159 lecturas, cuenta nuestra).
- «que lo puedan soltar también dentro del switcher cuando pase ya un tiempo» → hecho: 15 min con una pregunta abierta, 45 sin eventos.
- «Podemos abrir un poco el número de hilos» → hecho: 16 y 7. Con la sesión recién empezada, una Team puede recibir al menos 3 a la vez.

## Lo que no está

- **El recuento único de plazas.** Tres rondas de código y dos del plan rehecho con altos. Aitor eligió «Último intento (Recomendada)» y la ronda 8, la última, trajo 2 altos: aparcado (PR 21, borrador). Mientras tanto, un descuadre suelto de una plaza de vez en cuando: tres en 159 lecturas, corregidos en la siguiente.
- **0.3.2** (PR 16, borrador): un hilo que cambia de cuenta puede tardar hasta unos 90 s, sin perder nada.
- **Las reglas viejas** siguen en el código, para poder volver.
- **Turnos que un proceso empieza solo**, sin pasar por el reparto: bb no pregunta al plugin.
- viaulab sin sesión en el i9 desde el 26-dic a las 16:30; en el servidor funciona. La rutina de logins pasa a las 07:50.

## Lo que he puesto yo

- [SUPUESTO] 45 min sin eventos para soltar una plaza: sin medir.
- [SUPUESTO] Un hilo activo solo se va a una cuenta que se reinicie en menos de 72 h: elegido con el simulador.
- [SUPUESTO] Un «límite» en una cuenta con cuota de sobra la cierra solo para ese hilo, cada vez más tiempo.

## Decidido por el camino

- La cuenta va por hilo y no por proyecto. Se deshace con `bb plugin config claude-switcher set balance rules`.
- `balance` tiene tres posiciones, y las reglas viejas se quedan hasta que el cálculo lleve tiempo encendido.
- Entre dos cuentas con sobrante gana la que se reinicia antes, no la que más hilos necesita (simulador).
- Un proceso matado se reintenta una vez, no más.
- Encender el 25-dic lo decidió Fable (R-4). `bb panel decision` no lo quiso apuntar (rc 3, «toca dinero»); el 26, Aitor dijo «Encender ya (Recomendada)».
- El resto, en `docs/algoritmo-2026-12-25/PLAN.md`, «Decidido por el camino».

## Revisión

- 0.3.0 y 0.3.1: 8 de 8. 0.3.3: 2 de 2. 0.3.4: 3 de 3. 0.3.5: 2 de 2, más un revisor aparte porque el juez paró la fusión. Plan del rediseño: 8 de 8.
- última ronda útil: 8 de 8, la del plan: evitó construir sobre dos fallos graves.
- Abierto y conocido: `FALLOS-CONOCIDOS.md`.

## Vuelta atrás

- Al reparto por reglas: `bb plugin config claude-switcher set balance rules`.
- A la versión anterior: `bb plugin install git:https://github.com/Finolaina/bb-plugin-claude-switcher@v0.3.4 --yes`.
