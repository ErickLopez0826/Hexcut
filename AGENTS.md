# Hexcut: guía para agentes

Editor de video de escritorio (Electron + React + TypeScript + PixiJS), sencillo,
minimalista y operable tanto por personas como por IA.

## Estructura
- `src/core/` — modelo, comandos e historial. TypeScript puro. **Toda** modificación del proyecto es un comando.
- `src/main/` — proceso principal de Electron (archivos, FFmpeg, MCP, sesiones de IA).
- `src/preload/` — puente seguro entre ambos.
- `src/renderer/` — interfaz (`ui/`) y motor de video (`engine/`).
- `src/shared/` — tipos compartidos entre procesos.
- `tests/` — pruebas con Vitest y, en `tests/e2e/`, contra la app real.

## Reglas
- TypeScript estricto. Los imports relativos llevan extensión (`./model.ts`).
- Textos visibles para el usuario en español; identificadores en inglés; comentarios en español.
- No añadas dependencias sin motivo, y revisa su licencia.
- Si trabajas por encargo, toca solo los archivos que indique y reporta lo demás sin arreglarlo.

Arquitectura: `docs/ARQUITECTURA.md`.
