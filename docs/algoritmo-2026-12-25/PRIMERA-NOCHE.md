# Primera noche con el cálculo encendido (25 y 26 de diciembre de 2026)

Todas las cifras son cuenta nuestra, sacadas de `bb claude-switcher health --json`, `seats --json`, `history`, el registro del plugin y el de la guardia. Los datos en crudo llevan nombres de proyectos y se quedan fuera del repo (almacén del hilo thr_f7xp6ksfbt, carpeta `cierre/`).

## Resultado

La cuenta que se reiniciaba el 26 a las 11:00 (mariscal) llegó al **77 %** (leído a las 10:59:20; a las 11:01:04 ya estaba a 0). Se perdió el 23 %. No hubo cortes por límite ni nadie esperando con otra cuenta libre.

**No todo es mérito del cálculo**: 400 de los 692 turnos de la noche iban a una cuenta fijada a mano en su proyecto, y ahí el cálculo no decide.

## Antes y después

Gasto en puntos de la semana de una Ultra (un punto de Team cuenta 0,54).

| Tramo                                      | Horas | Turnos                | Gasto | mariscal                              | Puntos/h de mariscal | Su parte del gasto | Cortes por límite |
| ------------------------------------------ | ----- | --------------------- | ----- | ------------------------------------- | -------------------- | ------------------ | ----------------- |
| Noche con reglas (24, 21:49, a 25, 08:00)  | 10,2  | 544 (hasta las 09:00) | 29,9  | 76 → 77             | 0,10                 | 3 %                | 0                 |
| Día con reglas (25, 09:00-13:47)           | 4,8   | 207                   | 58,7  | 0 → 16 (puesta a cero entre las 08:12 y las 08:17) | 3,34                 | 27 %               | 0                 |
| Sombra, mandan las reglas (13:49-16:57)    | 3,1   | 156                   | 38,0  | 16 → 25                               | 2,87                 | 24 %               | 0                 |
| Cálculo, primera tanda (16:57-21:44)       | 4,8   | 194                   | 26,0  | 26 → 35                               | 1,88                 | 35 %               | 0                 |
| Parón, reglas (21:44:03-21:49:04)          | 0,1   | 3                     | —     | —                                     | —                    | —                  | 0                 |
| Cálculo, segunda tanda (21:49 a 26, 11:00) | 13,2  | 692                   | 83,6  | 35 → 77                               | 3,2                  | 50 %               | 0                 |

Cambios de cuenta de un hilo: 6 en la primera tanda y 34 en la segunda (18 porque mariscal tenía las plazas llenas, 10 con la caché ya fría, 5 por una elección a mano y 1 porque la cuenta caducaba).

El 25 entre las 08:12 y las 08:17 casi todas las cuentas volvieron a cero antes de su fecha, así que mariscal tuvo unas 27 horas, no una semana, para gastar la suya. El reinicio anterior, todavía con reglas, fue el de siloeads el 25 a las 12:00: llegó al 56 %.

## Qué habrían hecho las reglas

No hay una proyección escrita de antes, así que esto son dos cuentas con supuestos distintos:

- **Con su reparto del día** (24-27 % del gasto a mariscal) sobre lo gastado de 16:57 a 11:00: 51-55 %.
- **Con su ritmo del día** sostenido también de noche: 77-85 %. Poco realista: la noche anterior, con reglas, mariscal subió un punto en diez horas.

La comparación directa es la de la sombra: de los mismos 128 turnos, las reglas mandaron 49 a mariscal y el cálculo habría mandado 77.

## El matiz: los proyectos fijados

|               | Turnos | A una cuenta fijada a mano | Los decidió el cálculo |
| ------------- | ------ | -------------------------- | ---------------------- |
| Primera tanda | 194    | 124                        | 70                     |
| Segunda tanda | 692    | 400                        | 292 (166 a mariscal)   |

De los 292 de la segunda tanda, 107 son de hilos cuyo proyecto no se pudo saber: se cuentan como libres y alguno puede no serlo.

Causa: `use <proyecto> default`, que la ayuda describe como «soltar», fijaba el proyecto a la cuenta por defecto, que es mariscal. Varios proyectos que se creyeron sueltos el 25 estaban fijados. Hasta las 11:00 del 26 iba a favor (era la cuenta con prisa); desde entonces va en contra. Lo arregla la 0.3.3.

## La guardia

Del 25 a las 21:49 al 26 a las 10:54, una lectura cada 10 min: un descuadre suelto (05:14, limpio en la lectura siguiente), dos lecturas fallidas (09:45 y 09:47) y ningún hilo retenido con otra cuenta usable. El parón de las 21:44 lo causó un apunte heredado de la 0.2.57; está contado en `START.md`.

## Ajustes que el cálculo no usa

`spendUntil` y `opusOverflowRoom` no los lee `src/balance.ts`. Solo cuentan si se vuelve a `rules`, y en lo que enseñan `health` («hueco Opus») y `spend`.
