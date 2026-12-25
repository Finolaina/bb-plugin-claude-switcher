# Fallos conocidos

Una línea por fallo medio o leve que no se ha arreglado; se quita al arreglarlo.

- 2026-12-25 · `health.esperas` puede dar a un mensaje nuevo la antigüedad de otro del mismo hilo cancelado antes · `src/atascos.ts` (`longWaits`) · un mensaje de 1 min sale con 20 · revisión r3 de Codex Astra, R3-017 (hilo thr_f7xp6ksfbt). No se toca `waitSince` porque también lo usan las reglas.
- 2026-12-25 · Con `balance` en `on`, un hilo oculto que se movió de cuenta no trae su conversación al volver a `rules` · `server.ts` (`contributeEnv`, hilo sin colocar) · solo donde las cuentas no comparten `projects/` (hoy, el Mini) · hilo thr_f7xp6ksfbt.
- 2026-12-25 · Un hilo fuera de los 500 más recientes que se guardan, tras volver a `rules`, puede no encontrar su conversación · `server.ts` (`writePlaced`, `bringBack`) · solo donde las cuentas no comparten `projects/` (hoy, el Mini) · verificación de Codex Astra, R4-003 (hilo thr_f7xp6ksfbt).
- 2026-12-25 · Si bb no contesta a la lectura del proyecto justo después de poner a mano una variable de fuera, un «Send now» puede correr una vez más en la cuenta que tenía el hilo · `server.ts` (`contributeEnv`, `lastHomes`) · se corrige en la siguiente lectura · verificación de Codex Astra, R4-010 (hilo thr_f7xp6ksfbt).
- 2026-12-25 · Con `balance` en `on`, una cuenta sin sesión en una máquina queda cerrada para todos los hilos del proyecto si tiene entornos allí, también para los de otra máquina · `server.ts` (`limitedUntil`, `sessionLostOn`) · el hilo va a otra cuenta, o espera hasta 6 h si era la única · es el criterio de las reglas de la 0.2.57 · verificación de Codex Astra, R6-004 (hilo thr_f7xp6ksfbt).
- 2026-12-25 · Con `balance` en `shadow`, dos mensajes en cola del mismo hilo comparten fila en la comparación · `server.ts` (`noteShadow`, `shadowed`) · la fila puede llevar el modelo del primero · solo afecta al informe de la sombra · verificación de Codex Astra, R7-005 (hilo thr_f7xp6ksfbt).
