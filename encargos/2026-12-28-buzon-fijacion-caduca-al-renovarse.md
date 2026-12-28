# Buzón del switcher: una fijación a mano caduca sola cuando se renueva su cuenta

Estado: abierto, en cola (sin construir esta semana: thr_2a857hgswg con la mesa, 2026-12-28). Es una mejora, no un fallo: nada está roto.

Procedencia: encargo de thr_2a857hgswg (2026-12-28), no palabras de Aitor. Lo escribe thr_f7xp6ksfbt. Horas de Madrid. Los proyectos van como A, B, C… porque este repo es público; sus nombres están en el informe enviado a thr_2a857hgswg ese día.

## Qué problema hay

Un proyecto se fija a una cuenta para gastarla antes de que se renueve. Al renovarse, la fijación sigue puesta y el proyecto pasa a gastar la cuenta que menos prisa tiene, por delante del cálculo.

- **`joytorm`, 28-dic, de 09:00 (se renueva) a 13:39.** Gastó 19 puntos de su semana (lectura del proveedor). De ellos, unos 10 eran de proyectos fijados a mano (cuenta nuestra, repartiendo los 19 según el coste de lista de cada turno): A 6,1; B 2,0; C 2,0.
- **`finoafiliado`, 27-dic.** Llegó al 100 % hacia las 18:45 y se renovó a las 19:00. Entre las 18:45 y las 18:59 se movieron a otras cuentas ocho hilos de A y B, fijados a ella; a las 19:10 y 19:11 volvieron dos, ya con la semana recién empezada: «es la elegida a mano para el proyecto» (registro del plugin). La fijación aguantó la renovación.
- **Una regla general de «al renovarse, mover los hilos» no lo arregla:** en el simulador se queda entre −2 % y +1 % de la cuota perdida hoy (cuenta nuestra) y está descartada (thr_2a857hgswg con la mesa, 2026-12-28).

Mientras no exista, se sueltan a mano. Fijaciones el 28-dic a las 13:54, según thr_2a857hgswg: cinco proyectos (A a E), todos a `viaulab`; la orden programada `auto_1knt5hj6u0i` las suelta el 30-dic a la 01:10, tras renovarse esa cuenta.

## Qué tiene que existir

1. Al renovarse la semana de una cuenta, las fijaciones a ella hechas antes de esa renovación se sueltan solas, como con `use <proyecto> default`. Una hecha después sigue hasta la renovación siguiente.
2. El registro dice qué se ha soltado y por qué, y `list` enseña cuándo caduca cada una.
3. [SUPUESTO] La fijación guarda la hora de renovación de su cuenta al hacerse y caduca cuando esa hora pasa. Sin lectura de la cuenta no se suelta nada.
4. Un turno en marcha no se corta: el cambio entra con el siguiente, como hoy.

**Por decidir antes de construir:**

- Cambia una regla de Aitor: una elección a mano se mantiene hasta que la cuenta se agota de verdad (2026-11-05, citada en `server.ts:2600-2604` y `server.ts:5098-5100`). Lo aclara quien encargue, con Fable.
- Si hace falta poder fijar «para siempre», o basta con volver a fijar.
- Qué pasa con las que no tienen fecha, de antes de la 0.3.5 (`since` nulo, `server.ts:598`).

## Código que tocaría

Líneas de `main` en 8e13989.

- `server.ts:584`, `pinnedAtSchema`: lo que se guarda de cada fijación (hoy, cuenta y hora).
- `server.ts:3980-3987`, `pickAccount`: donde se fija y se suelta.
- `server.ts:2632-2653`, `pinnedSince` y `storePins`: leer la fecha y guardar.
- `server.ts:7218-7224`, `choose`: donde la fijación gana al cálculo con `balance on`.
- `server.ts:4791`, `5100`, `6415`, `8838` y `9565`: otras lecturas de la fijación, varias de las reglas antiguas. Por eso conviene soltarla en un solo sitio y no comprobar la caducidad en cada una.
- `server.ts:3855-3865` y `server.ts:598-599`: lo que enseña `list`.
- `src/balance.ts:314` no cambia: un fijado se queda mientras lo esté.

## Cómo se comprueba

Pruebas con reloj simulado, escritas antes:

1. Proyecto fijado a una cuenta que se renueva: el turno siguiente va adonde diga el cálculo y la fijación ya no sale en `list`.
2. Fijado después de la renovación: se queda.
3. Cuenta sin lectura: no se suelta.
4. Recargar el plugin entre la fijación y la renovación no la hace eterna.
5. Un turno en marcha durante la renovación acaba en su cuenta.

Y `npm test` en verde. En real: fijar un proyecto a una cuenta que se renueve ese día y ver en el registro que se suelta.

## Qué queda fuera

Mover hilos sin fijar al renovarse una cuenta, cambiar la fórmula o sus constantes, y tocar la guardia o los topes de plazas.

Antes hay que atender `2026-12-28-buzon-main-en-rojo-dist-sin-construir.md`: con `main` en rojo, ningún PR sale en verde.
