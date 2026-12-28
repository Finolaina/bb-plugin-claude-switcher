# Buzón del switcher: `main` en rojo desde el parche de dependencias del 28-dic

Estado: abierto (lo deja el hilo thr_f7xp6ksfbt, 2026-12-28; no es de su encargo y por eso no lo arregla).

## Qué problema hay

El PR 24 («fix(deps): parches de seguridad, cierra 1 avisos», d7a5720, 2026-12-28 04:47), que abre `rutinas/parches-noche` del Optimizador, cambió solo `package-lock.json` y se fusionó con su `check` en rojo. Con las dependencias nuevas, `dist/app.js` sale distinto (3 líneas) y la integración continua exige que `dist/` coincida con lo que se construye. Desde entonces falla todo PR, también uno de solo documentación (PR 25, ejecución 52262224506; en `main`, 52219414242).

La versión instalada (0.3.5) sale de su etiqueta y no cambia.

## Qué tiene que existir

1. [SUPUESTO] `dist/` reconstruido con las dependencias de `main`, en una rama y con el `check` en verde. No hace falta etiqueta nueva solo por esto.
2. [SUPUESTO] En el Optimizador, que `parches-noche` no fusione con el `check` del repo en rojo, o que reconstruya `dist/` en los repos que lo guardan. Si no, volverá a pasar con el siguiente parche.

## Cómo se comprueba

La orden que lo repite, desde `origin/main` limpio:

    npm ci && env -u BB_CLI npx -y --package bb-app@0.45.0 bb plugin build && git diff --stat -- dist

Hoy da `dist/app.js | 6 +++---`; arreglado, no saca nada, y `gh run list --branch main --limit 1` sale en verde.

## Qué queda fuera

Subir otras dependencias, mover una etiqueta publicada y publicar una versión.
