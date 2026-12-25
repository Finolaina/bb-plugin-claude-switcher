# Lo que dice el simulador

`scripts/simulador/simular.ts` repite dos semanas de turnos reales (hora, modelo, duración y gasto de cada uno, sin
nombres) con dos políticas: la de la 0.2.57, con sus funciones de verdad (`src/switch.ts`, `src/policy.ts`), sin y con
`spendUntil` encendido, y el cálculo (`src/balance.ts`). 2026-12-25; todas las cifras son cuenta nuestra.

«Mitad» = lo que pesa el uso con la promoción de Navidad (gasta la mitad); «normal» = sin ella, desde el 6 de enero.
×1, ×1,5 y ×2 = cuántas veces la demanda de hoy.

| Peso y demanda | Política | Puntos perdidos | Turnos cortados | Traslados con caché caliente | Horas de espera |
|---|---|---|---|---|---|
| mitad ×1 | reglas | 628 | 133 | 2.312 | 22,8 |
|  | reglas + `spendUntil` | 653 | 25 | 492 | 0,5 |
|  | reglas + `spendUntil`, plazas 16/7 | 688 | 52 | 434 | 0 |
|  | **cálculo** (plazas 16/7) | **523** | **23** | **510** | **0** |
| mitad ×1,5 | reglas | 365 | 1.201 | 3.494 | 6.626 |
|  | reglas + `spendUntil` | 358 | 704 | 2.027 | 2.045 |
|  | reglas + `spendUntil`, plazas 16/7 | 332 | 402 | 1.619 | 754 |
|  | **cálculo** (plazas 16/7) | **143** | **34** | **480** | **0** |
| mitad ×2 | reglas | 274 | 2.267 | 2.610 | 58.631 |
|  | reglas + `spendUntil` | 239 | 2.983 | 1.969 | 40.936 |
|  | reglas + `spendUntil`, plazas 16/7 | 252 | 3.469 | 2.366 | 36.039 |
|  | **cálculo** (plazas 16/7) | **66** | **280** | **995** | **10.141** |
| normal ×1 | reglas | 292 | 1.501 | 1.791 | 15.176 |
|  | reglas + `spendUntil` | 254 | 1.713 | 1.426 | 8.546 |
|  | reglas + `spendUntil`, plazas 16/7 | 267 | 1.809 | 1.579 | 8.873 |
|  | **cálculo** (plazas 16/7) | **148** | **200** | **470** | **2.343** |
| normal ×1,5 | reglas | 238 | 3.231 | 1.863 | 81.634 |
|  | reglas + `spendUntil` | 224 | 3.795 | 1.674 | 71.099 |
|  | reglas + `spendUntil`, plazas 16/7 | 223 | 2.749 | 1.299 | 67.428 |
|  | **cálculo** (plazas 16/7) | **27** | **593** | **440** | **41.635** |
| normal ×2 | reglas | 197 | 5.026 | 1.742 | 156.929 |
|  | reglas + `spendUntil` | 176 | 4.495 | 1.668 | 145.438 |
|  | reglas + `spendUntil`, plazas 16/7 | 144 | 4.585 | 1.774 | 150.113 |
|  | **cálculo** (plazas 16/7) | **24** | **586** | **389** | **125.819** |

Puntos perdidos: semanal que se reinicia sin gastar, en puntos de una Ultra (uno de Team vale 0,54). Horas de espera:
suma de todos los hilos; con la demanda por encima de lo que dan las cuentas, ninguna política la quita.

- El cálculo pierde menos y corta menos en los seis casos, también contra las reglas con sus mismas plazas (16 y 7):
  la mejora no viene solo de abrir plazas. En «mitad ×1» hace más traslados que `spendUntil`: 18 más, y 76 más con las
  mismas plazas.
- Con la demanda de hoy sobra cuota haga lo que haga el reparto: en «mitad ×1» se pierden 523 puntos porque no hay
  trabajo que gastarlos. Repartir mejor no crea trabajo.

## Elegido con el simulador

- Orden entre las que tienen sobrante: «reinicio más cercano» frente a «la que más hilos necesita». Perdido con la
  segunda: 539 (mitad ×1), 158 (×1,5), 83 (×2), 162 (normal ×1), 21 (×1,5). Iguales o peores salvo en el último: se
  queda el reinicio más cercano, que además es lo que pidió Aitor.
- `soonMs` 6 h y `leaveHorizonH` 0,5 h frente a 12 h y 2 h: los mismos cortes, menos de la mitad de traslados con la caché
  caliente.

## Lo que no ve

Los turnos son los que hubo: no ve los que se habrían lanzado de haber más sitio. Las lecturas de uso llegan cada 5 min,
como en producción, pero sin fallos de red. No simula sesiones perdidas ni procesos matados.
