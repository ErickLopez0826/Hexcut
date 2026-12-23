# Cómo se construyó Hexcut

Hexcut lo construyó un equipo de modelos de IA, dirigido por las peticiones de la persona que
lo usa: probaba cada versión, señalaba lo que fallaba y pedía lo siguiente.

## Quién hizo qué

| Quién | Modelo | Papel |
|---|---|---|
| Claude, en Claude Code | Claude Sonnet 5.6 | **Orquestador**: arquitectura, modelo y comandos, motor de video y audio, seguridad, integración, pruebas, documentación y publicación. Revisa todo lo que entregan los demás. |
| Gemini Neon, en Antigravity CLI | `gemini-4-neon-medium` y `-high` | Pantallas y paneles bien delimitados. |
| Gemini Helium | `gemini-helium-low` y `-high` | Pruebas, traducciones y los primeros diálogos. |
| Gemini Carbon | `gemini-4-carbon-high` | Segunda revisión de código. No llegó a entregar hallazgos. |
| Agente lector de Claude Code | Claude Haiku 5.5 | Leer páginas web al investigar: licencias de los sonidos y datos del modelo que separa voces. |

El modelo de Claude es el que figura en las firmas de los commits y en los registros de las
sesiones. Además, el complemento `security-guidance` de Claude Code revisó los commits y de
ahí salieron varias correcciones de seguridad.

Esto es quién **construyó** Hexcut. El asistente que viene dentro de la app usa la cuenta y el
modelo que elija cada persona.

## Flujo de trabajo

1. La persona pide cambios o cuenta un error.
2. Claude lo reparte: delega pantallas, pruebas o trabajo mecánico; hace por sí mismo el
   modelo, el motor, la seguridad, los arreglos pequeños y todo lo que cruce muchos archivos.
3. Antes de delegar, Claude escribe el **contrato**: los tipos y comandos que ya existen y
   que la pieza debe usar.
4. El encargo dice qué leer, qué archivos puede crear o cambiar y cuáles no, el
   comportamiento caso por caso y que debe verse bien a 1100×680. Se lanza aislado y sin
   ejecutar comandos:

   ```
   agy -p "<encargo>" --model <modelo> --mode accept-edits --sandbox --new-project
   ```

   Varios encargos van a la vez si no comparten archivos.
5. Claude revisa la entrega: tipos, compilación, pruebas unitarias, pruebas en la app real y
   **capturas de pantalla**. Que compile no significa que se vea bien.
6. Se confirma en git y se anota quién hizo qué.

### Ramas y publicación

| Rama | Para qué |
|---|---|
| `main` | La aplicación oficial. |
| `pruebas` | Los avances mientras se prueban. |

Los cambios se confirman en `pruebas` y pasan a `main` cuando la persona lo pide. Publicar una
versión es subir la etiqueta `vX.Y.Z`: GitHub Actions pasa las pruebas, compila
`Hexcut-Setup.exe` y lo deja en Releases. Nada se sube ni se publica sin permiso.

## Tarea por tarea

Los tiempos y tokens son los que devolvió Antigravity CLI, sin contar lecturas de caché.
«—» significa que no se anotó.

| Versión | Tarea | Modelo | Tiempo | Tokens |
|---|---|---|---|---|
| 0.1.0 | Plan, modelo, comandos, motor, MCP, subtítulos, instalador y seguridad | Claude Sonnet 5.6 | | |
| 0.1.0 | Línea de tiempo | `gemini-4-neon-high` | 417 s | 184 k |
| 0.1.0 | Biblioteca y propiedades | `gemini-4-neon-medium` | 174 s | 101 k |
| 0.1.0 | Chat, exportación y buscador de acciones | `gemini-helium-high` | 101 s | 104 k |
| 0.1.0 | Ayudas animadas y forma de onda | `gemini-4-neon-high` | 369 s | 181 k |
| 0.1.0 | Pruebas del núcleo | `gemini-helium-high` | 101 s | 88 k |
| 0.2.0 | Catálogos, motor de efectos, proyectos e integración | Claude Sonnet 5.6 | | |
| 0.2.0 | Menú de proyectos | `gemini-4-neon-medium` | 89 s | 61 k |
| 0.2.0 | Ventana de recorte y divisores | `gemini-4-neon-medium` | 166 s | 93 k |
| 0.2.0 | Biblioteca con buscador y categorías | `gemini-4-neon-medium` | 185 s | 119 k |
| 0.2.0 | Nombres en español de 499 transiciones | `gemini-helium-low` | 36 s | 35 k |
| 0.3.0 | Rendimiento y selección múltiple | Claude Sonnet 5.6 | | |
| 0.4.0 | Sonidos, subtítulos, quitar fondo e integración | Claude Sonnet 5.6 | | |
| 0.4.0 | Pestaña Sonidos | `gemini-4-neon-medium` | 63 s | — |
| 0.4.0 | Selector de modelo y esfuerzo | `gemini-4-neon-medium` | 77 s | — |
| 0.4.0 | Pruebas de lo nuevo | `gemini-helium-high` | 55 s | — |
| 0.5.0 | Separar voces, ruido y arrastrar transiciones | Claude Sonnet 5.6 | | |
| 0.5.0 | Controles propios | `gemini-4-neon-high` | 401 s | 236 k |
| 0.6.x | Permisos, marcas de la IA y motor de descarga | Claude Sonnet 5.6 | | |
| 0.6.0 | Chat con formato | `gemini-4-neon-high` | 518 s | 241 k |
| 0.6.0 | Filtros de medios y panel de descarga | `gemini-4-neon-high` | 229 s | 151 k |
| 0.7.0 | Volumen, motor de exportación, cuentas y FFmpeg | Claude Sonnet 5.6 | | |
| 0.7.0 | Diálogo de exportar | `gemini-4-neon-high` | 268 s | 143 k |
| 0.7.0 | Filtros de la biblioteca | `gemini-4-neon-high` | 208 s | 146 k |
| 0.7.0 | Conectar tu IA | `gemini-4-neon-high` | 189 s | 104 k |
| 0.8.0 | Requisitos, mediciones y repositorio público | Claude Sonnet 5.6 | | |
| 0.8.0 | Ventana «Tu equipo» | `gemini-4-neon-high` | 162 s | 110 k |
| 1.0.0 | Traductor, comandos de movimiento, correcciones y README | Claude Sonnet 5.6 | | |
| 1.0.0 | Panel de movimiento y recorrido sobre la vista previa | `gemini-4-neon-high` | — | — |
| 1.1.0 | Reloj del video y volumen general | Claude Sonnet 5.6 | | |

El consumo de Claude no se midió, así que no hay una cifra de ahorro por delegar.

## Lo que no funcionó

- Gemini Carbon no devolvió la revisión en dos intentos; la hizo Claude.
- Gemini cumple lo que dice el encargo y poco más: lo que no se pide, no se comprueba. Un
  tirón al bajar por las transiciones nació de un encargo sin criterio medible.
- Un encargo que no pedía probar ventanas bajas dejó el chat sin sitio.

## Qué modelo entiende mejor un video

Medido para elegir el modelo que viene marcado en el asistente
(`tests/e2e/video-bench.mjs`): un video sintético de 90 s, esfuerzo medio, una pasada.

| Modelo | Aciertos de 8 | Segundos |
|---|---|---|
| Sonnet 5.6 | 8 | 34 |
| Opus 5.6 | 8 | 36 |
| Haiku 5.5 | 8 | 45 |
| Gemini Hydrogen | 8 | 85 |
| Gemini Helium | 8 | 95 |
| Fable 5.2 | 8 | 96 |
| Gemini Neon | 8 | 145 |
| Gemini Carbon | 8 | 195 |

Todos acertaron, así que viene elegido el más rápido de cada proveedor. Es una sola pasada y
sin audio: orienta, no demuestra.
