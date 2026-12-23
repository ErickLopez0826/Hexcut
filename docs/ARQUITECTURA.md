# Arquitectura

## La regla principal

**Toda modificación del proyecto es un comando** (`src/core/commands.ts`). Los botones,
los atajos y las IA usan los mismos, así que la IA puede hacer lo mismo que una persona
y todo se puede deshacer.

```
 Interfaz (React) ─┐
 Atajos ───────────┼─> Editor.execute(comando) ─> Proyecto ─> Compositor ─> Vista previa
 IA (MCP) ─────────┘        │                                     ├──────> Exportación MP4
                            └─> Deshacer / rehacer                └──────> Capturas para la IA
```

## Carpetas

| Carpeta | Contenido |
|---|---|
| `src/core/` | Modelo (`model.ts`), comandos, historial y cálculos sobre el tiempo. Sin interfaz. |
| `src/core/catalog/` | Listas de transiciones, filtros, efectos, animaciones, fuentes y estilos de texto. |
| `src/main/` | Proceso principal: archivos, FFmpeg, biblioteca de proyectos, subtítulos, servidor MCP y chat. |
| `src/preload/` | Puente seguro entre el proceso principal y la interfaz. |
| `src/renderer/engine/` | Decodificar, componer (PixiJS), mezclar audio, reproducir y exportar. |
| `src/renderer/ui/` | Pantallas y paneles. |
| `src/renderer/app.ts` | Controlador: estado de la interfaz, guardado y cambio de proyecto. |
| `mcp/stdio.mjs` | Conecta IA externas con la app abierta. |
| `tests/` | Pruebas del núcleo y de la app real (`tests/e2e/`). |

## Cómo añadir contenido

| Quiero añadir | Dónde | Cuánto cuesta |
|---|---|---|
| Un filtro | Una línea en `catalog/filters.ts` | Ningún código nuevo |
| Un estilo de texto | Una línea en `catalog/text.ts` | Ningún código nuevo |
| Una transición | Actualizar `gl-transitions` y ejecutar `node scripts/catalog.mjs` | Ningún código nuevo |
| Una fuente | Instalar `@fontsource/<nombre>` e importarla en `renderer/fonts.ts` | Dos líneas |
| Un efecto | Entrada en `catalog/effects.ts` y su fábrica en `engine/effects.ts` | Unas pocas líneas |

Después de añadir o quitar transiciones o efectos, ejecuta `node scripts/thumbnails.mjs`: la
biblioteca muestra imágenes ya dibujadas (`renderer/assets/`) para no tener que dibujarlas
mientras se desplaza. Una prueba avisa si faltan.

## Traducción y movimiento

- El traductor corre en un proceso aparte (`main/translate-worker.ts`) con `onnxruntime-node`.
  El tokenizador es `core/unigram.ts`. Las versiones de los modelos se fijan con
  `node scripts/translators.mjs`, que genera `main/translate-manifest.json`.
- El movimiento (`core/motion.ts`) son fotogramas clave de `x`, `y`, `scale` y `rotation`:
  vista previa y exportación no necesitan nada más. Lo usan `clip.animate`, `clip.pose` y
  `clip.motionPoint`.

## Contenido de terceros

| Qué | Licencia |
|---|---|
| Transiciones: [gl-transitions](https://github.com/gl-transitions/gl-transitions) | MIT y BSD |
| Efectos: [pixi-filters](https://github.com/pixijs/filters) | MIT |
| Fuentes: [Fontsource](https://fontsource.org) | OFL |
| Subtítulos: [whisper.cpp](https://github.com/ggml-org/whisper.cpp) con los modelos de [Whisper](https://github.com/openai/whisper) | MIT |
| Separar voces: modelo `UVR-MDX-NET-Voc_FT` de [Ultimate Vocal Remover](https://github.com/Anjok07/ultimatevocalremovergui) (arquitectura MDX-Net de KUIELab), descargado de [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases/tag/source-separation-models) | El código de UVR es MIT; **la licencia de los pesos no está declarada**. Revisarlo antes de distribuir Hexcut |
| Detección de voz: [Silero VAD](https://github.com/snakers4/silero-vad) | MIT |
| Traducción: [Opus-MT](https://github.com/Helsinki-NLP/Opus-MT) en ONNX ([Xenova](https://huggingface.co/Xenova)) | Apache-2.0 (inglés→alemán, CC-BY-4.0) |
| Sonidos: [EvolveCut packs](https://github.com/EvolveCut/evolvecut-packs) (Kenney, rubberduck y el autor del paquete) | CC0 |
| Quitar fondo, rápido: [ISNet](https://github.com/xuebinqin/DIS), distribuido por [rembg](https://github.com/danielgatis/rembg) | Apache-2.0 |
| Quitar fondo, máximo: [BiRefNet lite](https://github.com/ZhengPeng7/BiRefNet) ([ONNX](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX)) | MIT |
| Descargas: [yt-dlp](https://github.com/yt-dlp/yt-dlp), la última publicación, con su SHA-256; usa el Node de Electron para el JavaScript de YouTube | Unlicense (el ejecutable reúne piezas con otras licencias) |
| FFmpeg (solo si el equipo no lo tiene): [compilación de gyan.dev](https://github.com/GyanD/codexffmpeg), la última publicación, con su SHA-256 | GPL |
| Ejecutar esos modelos: [ONNX Runtime](https://github.com/microsoft/onnxruntime) | MIT |

Los sonidos van dentro del instalador (`resources/sounds`; se regeneran con
`node scripts/sounds.mjs`, que fija la versión del paquete y comprueba las sumas). Los
modelos se descargan al usarlos por primera vez, desde una versión fija y comprobando su
SHA-256.

## Quitar el fondo

`main/cutout.ts` prepara la imagen con FFmpeg y `main/cutout-worker.ts` calcula la máscara
en un proceso aparte, que se cierra al terminar para devolver la memoria. El resultado es
un recurso nuevo (`asset.cutoutOf` apunta al original) y el clip cambia de recurso con
`clip.update`, así que se deshace como cualquier cambio.

## Modelos del chat

Los de Claude están escritos en `shared/models.ts` (el CLI no permite consultarlos: hay que
actualizarlos a mano cuando salgan otros). Los de Gemini se leen de `agy models`. La marca
El modelo que viene elegido en cada IA sale de `tests/e2e/video-bench.mjs`.

## Seguridad

- La interfaz no tiene acceso a Node; solo a las funciones del puente.
- Solo se leen archivos de discos locales: una ruta de red filtraría credenciales de Windows.
- El servidor MCP escucha solo en el propio equipo y exige una contraseña aleatoria.
- La app nunca deja exportar encima de un video original.
- Eliminar un proyecto lo envía a la papelera de Windows.

## Permisos y huella de la IA

`src/core/guard.ts`. El editor compara el proyecto antes y después de cada cambio hecho con
`source: 'ai'` (también al deshacer y rehacer): si toca algo protegido, no se aplica. Así una
herramienta nueva queda cubierta sin hacer nada, siempre que cambie el proyecto mediante
comandos y pase su origen. `protect.set` es interno: no se publica por MCP. La marca (`ai` en
clips, pistas y medios) se calcula en el mismo paso y se retira cuando una persona cambia eso.

## Lo que se descarga de internet

`src/main/webmedia.ts`. Es contenido de fuera: un "video" puede ser una lista que apunte a la
red o a otros archivos. Por eso yt-dlp solo descarga (se le oculta FFmpeg a propósito) y unir o
convertir lo hace Hexcut con `LOCAL_ONLY`, igual que al importar. No quitar `--ffmpeg-location`.

## Cuentas de IA

`src/main/accounts.ts`. La app no guarda credenciales: usa la sesión de `claude` o `agy` del
equipo y en `userData/ai.json` solo anota cuáles se han aceptado. Sin eso, `chat:send` se
niega. Claude permite comprobar la sesión (`auth status`); Antigravity no, así que ahí se
confía en la persona y el error aparece en el chat si no la hay.

## Volumen

`project.settings.volume` es el volumen general: el mezclador (`engine/audio.ts`) lo aplica a
la suma de todos los clips, así que vale igual para la vista previa y la exportación. Por
encima de 1, `softLimit` redondea los picos.

El valor del clip es volumen percibido; `loudnessGain` (`evaluate.ts`) lo pasa a amplitud:
10 dB por cada mitad o doble. No volver a multiplicar la muestra por el valor directo.

## Equipos distintos

`src/shared/requirements.ts` decide qué modelo de subtítulos toca y qué se avisa en la ventana
**Tu equipo**; `src/main/system.ts` mira la memoria, los hilos y la gráfica. Si cambias un
modelo, vuelve a medir y actualiza las cifras ahí y en el README. `HEXCUT_FAKE_SYSTEM` (el
JSON de `SystemInfo`) simula otro equipo en las pruebas.

whisper.cpp no abre rutas con caracteres fuera del alfabeto inglés: se ejecuta dentro de su
carpeta y solo recibe rutas relativas. Si la gráfica falla, se repite en el procesador.

## Abrir y crear proyectos

El guardado automático escribe en la entrada de la biblioteca del proyecto abierto. Por eso
abrir un archivo o empezar uno nuevo (la persona o la IA) siempre usa una entrada nueva, y
`loadProject` suelta el id en cuanto reemplaza el contenido. Hacer `project.load` o
`project.new` sobre el id anterior lo sobrescribiría, saltándose las protecciones.
