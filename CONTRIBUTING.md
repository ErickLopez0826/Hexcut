# Colaborar

Se aceptan errores, ideas y cambios.

**Un error:** abre una incidencia con lo que hiciste, lo que esperabas y lo que pasó, la
versión de Hexcut y lo que muestra la ventana **Tu equipo**. No adjuntes videos ni audios
privados.

**Un cambio:**

`main` es la aplicación oficial y `pruebas` recoge los avances: parte de `pruebas` y pide
incorporar tus cambios ahí.

1. `npm ci` y `npm run dev`.
2. Lee las reglas de código en [AGENTS.md](AGENTS.md) y la [arquitectura](docs/ARQUITECTURA.md).
3. Antes de enviarlo: `npm run typecheck`, `npm test` y `npm run build`.
4. Las pruebas de `tests/e2e/` abren la app de verdad (`node tests/e2e/smoke.mjs <carpeta>`).
   `chat.mjs` y `video-bench.mjs` gastan cuota de tu cuenta de IA.

No subas claves, correos, rutas de tu equipo ni archivos de otras personas. Lo que añadas
debe poder distribuirse bajo MIT o una licencia compatible, anotada en
[avisos de terceros](THIRD_PARTY_NOTICES.md).
