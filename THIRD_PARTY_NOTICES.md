# Contenido y programas de terceros

El código de Hexcut es [MIT](LICENSE). Lo siguiente tiene su propia licencia.

## Incluido en la app

| Qué | Licencia |
|---|---|
| Transiciones: [gl-transitions](https://github.com/gl-transitions/gl-transitions) | MIT (cada transición declara su autor) |
| Efectos y motor de dibujo: [PixiJS](https://github.com/pixijs/pixijs) y [pixi-filters](https://github.com/pixijs/filters) | MIT |
| Video en el navegador: [Mediabunny](https://github.com/Vanilagy/mediabunny) | MPL-2.0 |
| Iconos: [Lucide](https://lucide.dev) | ISC |
| Fuentes: [Fontsource](https://fontsource.org) | OFL-1.1 (Luckiest Guy y Permanent Marker: Apache-2.0) |
| Sonidos: [EvolveCut packs](https://github.com/EvolveCut/evolvecut-packs) (Kenney, rubberduck y Émile) | CC0 |
| Modelos de IA: [ONNX Runtime](https://github.com/microsoft/onnxruntime) y DirectML | MIT; DirectML, licencia de Microsoft redistribuible |
| [Electron](https://github.com/electron/electron), React, Zustand, Zod, Immer, SDK de MCP | MIT (cada uno incluye su texto) |

El instalador lleva los textos completos en `resources/THIRD_PARTY_LICENSES.txt`.

## Se descarga al usarlo (no va en la app ni en el repositorio)

Cada descarga se comprueba con SHA-256.

| Qué | Para qué | Licencia |
|---|---|---|
| [FFmpeg](https://www.ffmpeg.org), compilación de [gyan.dev](https://github.com/GyanD/codexffmpeg) | Importar y convertir (solo si el equipo no lo tiene) | GPL-3.0; se ejecuta como programa aparte |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) y modelos [Whisper](https://github.com/openai/whisper) | Subtítulos | MIT |
| Bibliotecas CUDA incluidas en la compilación de whisper.cpp para NVIDIA | Subtítulos con gráfica | [EULA de NVIDIA](https://docs.nvidia.com/cuda/eula/) |
| [Silero VAD](https://github.com/snakers4/silero-vad) | Detectar voz | MIT |
| `UVR-MDX-NET-Voc_FT` de [Ultimate Vocal Remover](https://github.com/Anjok07/ultimatevocalremovergui), desde [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases/tag/source-separation-models) | Separar voces | **Los pesos no declaran licencia** (el código de UVR es MIT) |
| [ISNet](https://github.com/xuebinqin/DIS), distribuido por [rembg](https://github.com/danielgatis/rembg) | Quitar fondo (rápido) | Apache-2.0 |
| [BiRefNet lite](https://github.com/ZhengPeng7/BiRefNet) ([ONNX](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX)) | Quitar fondo (máximo) | MIT |
| Traductores [Opus-MT](https://github.com/Helsinki-NLP/Opus-MT) de la Universidad de Helsinki ([ONNX](https://huggingface.co/Xenova)) | Traducir subtítulos | Apache-2.0; inglés→alemán, CC-BY-4.0 |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Descargar desde un enlace | Unlicense (el ejecutable reúne piezas con otras licencias) |

Los asistentes Claude Code y Antigravity CLI son productos de Anthropic y Google, con sus
propias condiciones. Hexcut no está afiliado a ninguna de las dos.
