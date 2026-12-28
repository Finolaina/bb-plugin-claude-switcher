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
|  | **cálculo** (plazas 16/7) | **512** | **23** | **513** | **0** |
| mitad ×1,5 | reglas | 365 | 1.201 | 3.494 | 6.626 |
|  | reglas + `spendUntil` | 358 | 704 | 2.027 | 2.045 |
|  | reglas + `spendUntil`, plazas 16/7 | 332 | 402 | 1.619 | 754 |
|  | **cálculo** (plazas 16/7) | **136** | **54** | **505** | **0** |
| mitad ×2 | reglas | 274 | 2.267 | 2.610 | 58.631 |
|  | reglas + `spendUntil` | 239 | 2.983 | 1.969 | 40.936 |
|  | reglas + `spendUntil`, plazas 16/7 | 252 | 3.469 | 2.366 | 36.039 |
|  | **cálculo** (plazas 16/7) | **67** | **254** | **1.002** | **9.445** |
| normal ×1 | reglas | 292 | 1.501 | 1.791 | 15.176 |
|  | reglas + `spendUntil` | 254 | 1.713 | 1.426 | 8.546 |
|  | reglas + `spendUntil`, plazas 16/7 | 267 | 1.809 | 1.579 | 8.873 |
|  | **cálculo** (plazas 16/7) | **147** | **199** | **532** | **2.348** |
| normal ×1,5 | reglas | 238 | 3.231 | 1.863 | 81.634 |
|  | reglas + `spendUntil` | 224 | 3.795 | 1.674 | 71.099 |
|  | reglas + `spendUntil`, plazas 16/7 | 223 | 2.749 | 1.299 | 67.428 |
|  | **cálculo** (plazas 16/7) | **23** | **605** | **487** | **42.087** |
| normal ×2 | reglas | 197 | 5.026 | 1.742 | 156.929 |
|  | reglas + `spendUntil` | 176 | 4.495 | 1.668 | 145.438 |
|  | reglas + `spendUntil`, plazas 16/7 | 144 | 4.585 | 1.774 | 150.113 |
|  | **cálculo** (plazas 16/7) | **24** | **589** | **373** | **126.412** |

Puntos perdidos: semanal que se reinicia sin gastar, en puntos de una Ultra (uno de Team vale 0,54). Horas de espera:
suma de todos los hilos; con la demanda por encima de lo que dan las cuentas, ninguna política la quita.

- El cálculo pierde menos y corta menos en los seis casos, también contra las reglas con sus mismas plazas (16 y 7):
  la mejora no viene solo de abrir plazas. En «mitad ×1» hace más traslados que `spendUntil`: 21 más, y 79 más con las
  mismas plazas.
- Con la demanda de hoy sobra cuota haga lo que haga el reparto: en «mitad ×1» se pierden 512 puntos porque no hay
  trabajo que gastarlos. Repartir mejor no crea trabajo.

## Elegido con el simulador

- Orden entre las que tienen sobrante: «reinicio más cercano» frente a «la que más hilos necesita». Perdido con la
  segunda: 539 (mitad ×1), 158 (×1,5), 83 (×2), 162 (normal ×1), 21 (×1,5). Iguales o peores salvo en el último: se
  queda el reinicio más cercano, que además es lo que pidió Aitor.
- `soonMs` 6 h y `leaveHorizonH` 0,5 h frente a 12 h y 2 h: los mismos cortes, menos de la mitad de traslados con la caché
  caliente.
- Estas comparaciones se midieron antes de corregir cómo lee el simulador el ritmo de la sesión (0.3.1): entonces el
  cálculo elegido perdía 523, 143, 66, 148, 27 y 24. La tabla de arriba ya lleva la corrección.

## Salir en caliente (0.3.4, 2026-12-26)

Un hilo activo se quedaba en una cuenta sin sobrante aunque otra fuera a perder su cuota en un día. Suma de ocho demandas
con el peso «mitad» (×0,7 a ×1,5) y cinco con el «normal» (×0,6 a ×1), dos semanas cada una; cuenta nuestra.

| Peso | Criterio | Puntos perdidos | Turnos cortados | Traslados con caché caliente | Horas de espera |
|---|---|---|---|---|---|
| mitad | no sale (0.3.3) | 4.265 | 251 | 3.336 | 0 |
|  | a la mejor, Team incluida | 3.925 | 221 | 6.533 | 0 |
|  | solo a una Ultra, en menos de 48 h | 4.032 | 218 | 4.396 | 0 |
|  | **solo a una Ultra, en menos de 72 h** | **4.002** | **190** | **4.950** | **0** |
|  | solo a una Ultra, en menos de 96 h | 4.000 | 174 | 5.175 | 0 |
|  | 72 h, con 3 h de descanso tras moverse | 3.998 | 255 | 4.687 | 0 |
|  | 72 h, con 6 h de descanso | 4.028 | 217 | 4.445 | 0 |
|  | 72 h, con 12 h de descanso | 4.076 | 228 | 4.412 | 0 |
| normal | no sale (0.3.3) | 1.618 | 335 | 1.428 | 2.348 |
|  | a la mejor, Team incluida | 1.313 | 364 | 2.805 | 1.470 |
|  | solo a una Ultra, en menos de 48 h | 1.415 | 309 | 1.756 | 1.659 |
|  | **solo a una Ultra, en menos de 72 h** | **1.355** | **270** | **2.016** | **1.398** |
|  | solo a una Ultra, en menos de 96 h | 1.353 | 340 | 2.249 | 1.276 |
|  | 72 h, con 3 h de descanso tras moverse | 1.383 | 287 | 1.926 | 1.511 |
|  | 72 h, con 6 h de descanso | 1.369 | 341 | 1.881 | 1.483 |
|  | 72 h, con 12 h de descanso | 1.409 | 309 | 1.859 | 1.553 |

- Lo firme es la cuota perdida: un 6 % menos con el peso «mitad» y un 16 % menos con el «normal», y baja en todas las
  variantes de la tabla.
- Los cortes no se cuentan como mejora. En la variante elegida bajan (190 frente a 251, y 270 frente a 335), pero entre
  variantes casi iguales van de 174 a 255 con «mitad» y de 270 a 364 con «normal», y alguna pasa de los de antes.
  No se ha medido cuánto de eso es azar.
- Con la Team incluida se pierde algo menos, con más cortes en el peso «normal» y el doble de traslados. Por eso se deja
  fuera la cuenta con sesión de 5 h; a ella siguen llegando los hilos nuevos, los fríos y los que salen por otro motivo.
- 72 h es una elección, no un óptimo: 48 h también mejora la cuota en los dos pesos, y con 96 h el resultado es parecido.
- Un descanso más largo tras moverse (3, 6 y 12 h en vez de 1 h) quita entre un 4 y un 11 % de los traslados, no mejora la
  cuota de forma clara (con «mitad» y 3 h, 4 puntos de 4.002) y da más cortes que la elegida en todos los casos: no se añadió.
- El precio: un 41-48 % más de traslados con la caché caliente, que vuelven a leer la conversación entera en la cuenta
  que iba a perder la cuota.
- Los proyectos fijados a mano no están en la simulación: ganan al cálculo.

## Las Team antes (2026-12-26, no se añade)

Pregunta de Fable (hilo thr_2a857hgswg, 13:12): con sobrante en tres Team, ningún turno iba a ellas. El orden entre las que tienen
sobrante es la fecha de reinicio, y delante había cuatro Ultra. Pero una Team solo da unos 10,5 puntos de semanal por sesión de 5 h:
gastar 99 pide unas 47 h, así que su «último momento» llega antes que su reinicio. Se probó ordenar por esa holgura. Suma de 26
demandas (17 con el peso «mitad», ×0,7 a ×1,5, y 9 con el «normal», ×0,6 a ×1); cuenta nuestra.

| Peso | Variante | Perdido | Cortes | Mov. con caché |
|---|---|---|---|---|
| mitad | **como está (0.3.5)** | **7.844** | **507** | **10.704** |
|  | holgura en las Team | 7.747 | 592 | 11.595 |
|  | holgura en todas | 7.982 | 457 | 9.925 |
|  | holgura en las Team y salir en caliente hacia una con menos de 2 hilos | 7.688 | 506 | 12.084 |
| normal | **como está (0.3.5)** | **2.396** | **441** | **3.599** |
|  | holgura en las Team | 2.355 | 440 | 3.737 |
|  | holgura en todas | 2.373 | 538 | 3.900 |
|  | holgura en las Team y salir en caliente hacia una con menos de 2 hilos | 2.307 | 479 | 4.603 |

- La mejor quita entre un 2 y un 4 % de lo perdido, con más traslados. No se ha medido cuánto es azar. Lo que cambia es dónde se
  pierde: en «mitad ×1», de 275 en Ultra y 368 en Team a 389 y 147. Sin más trabajo, lo que se gasta en una se deja de gastar en otra.
- Lo que aguanta una Team, de las muestras del plugin del 19 al 26-dic: un hilo gasta de media 5-6 puntos de sesión por hora (3,6 el
  25-dic). Con 1 hilo, 4,1 puntos por hora; con 2, 10,5 (52 en 5 h); con 3, 19,4 (97 en 5 h). Dos hilos caben; tres rozan el tope.

## Fecha primero (2026-12-28, no se construye)

Encargo de thr_2a857hgswg, por palabras de Aitor del 2026-12-28 («el switcher tiene que priorizar las cuentas que van a acabar
antes»). Decidido no construirlo, ni entero ni recortado (thr_2a857hgswg, 2026-12-28): la vara era que la primera cuenta que caduca
perdiera claramente menos sin subir los cortes más de un 5 %, y ninguna variante la cumple. Todo es cuenta nuestra, salvo lo marcado
como real.

- **Fecha primero:** un hilo nuevo o frío va a la cuenta que antes se renueva entre las que pueden sin riesgo de corte. Los calientes, como hoy.
- **Solo Ultra, tope N h:** lo mismo solo entre las Ultra, y no entra otro hilo si con él la cuenta se vaciaría en menos de N h; una Team
  sin sobrante va detrás.
- **Primera:** puntos que pierde la primera cuenta que caduca con un día o más por delante. **Perdido:** la suma, en puntos de Ultra.
- Cada demanda se repite con los hilos corridos al azar hasta ±2 h. «±» es el margen del 95 % de la diferencia con «hoy».

| Caso                                                                        | Variante                          | Primera | Perdido | Cortes (Team) | Cortes, diferencia | Traslados con caché |
| --------------------------------------------------------------------------- | --------------------------------- | ------- | ------- | ------------- | ------------------ | ------------------- |
| mitad, 34 pruebas                                                           | **hoy (0.3.5)**                   | **5,9** | **464** | **30 (19)**   |                    | **643**             |
|                                                                             | fecha primero                     | 3,2     | 440     | 89 (30)       | +193 % ± 29        | 986                 |
|                                                                             | solo Ultra, tope 8 h              | 3,9     | 459     | 42 (18)       | +40 % ± 12         | 627                 |
|                                                                             | solo Ultra, tope 12 h             | 4,3     | 460     | 37 (18)       | +22 % ± 12         | 572                 |
|                                                                             | solo Ultra, tope 24 h             | 5,7     | 464     | 30 (17)       | 0 % ± 14           | 612                 |
| normal, 27 pruebas                                                          | **hoy (0.3.5)**                   | **1,9** | **266** | **51 (36)**   |                    | **396**             |
|                                                                             | fecha primero                     | 0,3     | 251     | 144 (61)      | +183 % ± 39        | 647                 |
|                                                                             | solo Ultra, tope 8 h              | 0,8     | 277     | 68 (41)       | +33 % ± 24         | 366                 |
|                                                                             | solo Ultra, tope 12 h             | 0,8     | 274     | 59 (38)       | +16 % ± 20         | 370                 |
|                                                                             | solo Ultra, tope 24 h             | 0,7     | 274     | 57 (41)       | +13 % ± 22         | 388                 |
| estado real del 28-dic a las 17:07, demanda ×2,5, con fijaciones, 3 pruebas | **hoy (0.3.5)**                   | **0**   | **2**   | **278 (169)** |                    | **590**             |
|                                                                             | fecha primero                     | 0       | 0       | 392 (267)     | +41 % ± 7          | 1.180               |
|                                                                             | solo Ultra, tope 8 h              | 0       | 1       | 348 (243)     | +25 % ± 14         | 752                 |
|                                                                             | solo Ultra, tope 12 h (2 pruebas) | 0       | 2       | 338 (234)     | +26 % ± 8          | 659                 |

En mitad y normal, los cortes de más salen sobre todo de las Ultra que llegan al 100 % con muchos hilos dentro; en el estado real, de
las Team. Desde ese estado, `viaulab` (32 h para renovarse) se gasta entera también con las reglas de hoy.

**Lo que pierde cada Team en su reinicio**, en puntos de su propia semana. «Último momento»: con sobrante, una Team cuenta desde la hora
en que ya no daría tiempo a gastarla (10,5 puntos por sesión de 5 h).

| Caso                     | Variante       | team1 | team2  | team3 | team4  | team5 |
| ------------------------ | -------------- | ----- | ------ | ----- | ------ | ----- |
| mitad                    | hoy            | 15    | 52     | 36    | 52     | 22    |
|                          | fecha primero  | 11    | 56     | 41    | 56     | 15    |
| normal                   | hoy            | 14    | 34     | 23    | 37     | 19    |
|                          | fecha primero  | 15    | 39     | 28    | 41     | 20    |
| 26 al 28-dic, demanda ×3 | **real**       | –     | **31** | –     | **44** | –     |
|                          | hoy            | –     | 34     | –     | 41     | –     |
|                          | fecha primero  | –     | 38     | –     | 42     | –     |
|                          | último momento | –     | 11     | –     | 16     | –     |

Con «último momento», las Team pierden 27 en vez de 75 y las Ultra 46 en vez de 17: en puntos de Ultra, 60 frente a 57. Fecha primero
pierde ahí 48, con el doble de cortes (22 frente a 11).

**Contraste con lo que pasó.** Arrancado en el estado real del 26-dic a las 16:49 (6 semillas; 12 para «hoy»), puntos perdidos en cada reinicio:

|              | aitor | finoafiliado | ganaresenas | joytorm | team2 | team4 |
| ------------ | ----- | ------------ | ----------- | ------- | ----- | ----- |
| simulado, ×3 | 1     | 9            | 6           | 0       | 34    | 41    |
| real         | 1     | 0            | 0           | 2       | 31    | 44    |

El ×3 se eligió porque era el que casaba. Para simular el presente hay que usar esa demanda, no ×1: del 26 al 28 se gastaron unos 11
puntos de Ultra por hora (lecturas del plugin), y a ese ritmo no sobra cuota.

Techos: los turnos que arranca el propio proceso se reparten como mensajes, y en la realidad se quedan en su cuenta; con el estado real y
×3 las pruebas agotaron el tiempo, y con ×2,5 hay pocas.

## Lo que no ve

Los turnos son los que hubo: no ve los que se habrían lanzado de haber más sitio. Las lecturas de uso llegan cada 5 min,
como en producción, pero sin fallos de red. No simula sesiones perdidas ni procesos matados.
