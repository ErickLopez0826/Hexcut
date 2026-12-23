# Hexcut

Editor de video para Windows, sencillo y gratuito, que puedes manejar tú o una IA.
*(A simple open source video editor for Windows that you or an AI agent can drive. The
interface is in Spanish.)*

## ⬇️ [Descargar Hexcut para Windows](https://github.com/ErickLopez0826/Hexcut/releases/latest/download/Hexcut-Setup.exe)

1. Pulsa el enlace de arriba: se baja `Hexcut-Setup.exe`, la última versión.
2. Ábrelo. Se instala solo y crea el acceso en el escritorio. Como no está firmado, Windows
   puede avisar: **Más información → Ejecutar de todas formas**.
3. Listo. Si tu equipo no tiene FFmpeg, Hexcut ofrece descargarlo (120 MB) con un botón.

No hace falta saber programar, crear cuentas ni instalar nada más.
[Guía de uso](docs/GUIA.md) · [Todas las versiones](https://github.com/ErickLopez0826/Hexcut/releases)

![El editor de Hexcut](docs/img/editor.png)

## Qué puedes hacer

**Editar**
- Línea de tiempo con varias pistas: cortar, unir, separar el audio, quitar silencios y
  cambiar la velocidad. Se puede alejar hasta ver media hora de una vez.
- 506 transiciones (se arrastran entre dos clips), filtros, efectos, color y pantalla verde.
- Textos con estilos y animaciones, y 115 efectos de sonido incluidos.
- Volumen de cada clip y **volumen general** de todo el video.
- **Animar el movimiento** de un video, imagen o texto: marcas a dónde va y cuánto tarda.
- Recortar la imagen y pasar a vertical (Reels y TikTok), cuadrado u horizontal.
- Importar tus archivos o descargarlos **desde un enlace** (YouTube y otras páginas).

**Con IA que corre en tu equipo**, sin cuotas ni subir nada
- **Subtítulos automáticos** y **traductor** de subtítulos entre español, inglés, francés,
  alemán, italiano y portugués (también desde japonés).
- **Separar voces** de la música o del ruido del juego.
- **Quitar el fondo** de imágenes.

**Con un asistente** (opcional, con **tu** cuenta de Claude o de Gemini)
- Pides los cambios escribiendo: «quita las pausas y ponle subtítulos en inglés».
- Ves qué ha tocado, lo deshaces, y decides qué pistas o clips no puede cambiar.

**Exportar** en MP4, MOV, WebM o GIF, o solo el audio en MP3, M4A o WAV.

## Requisitos

Dentro de la app, el botón **Tu equipo** (arriba) dice qué funciona en tu ordenador.

| | Mínimo | Recomendado |
|---|---|---|
| Sistema | Windows 10 u 11 de 64 bits | Windows 11 |
| Procesador | 4 hilos | 6 núcleos |
| Memoria | 8 GB | 16 GB |
| Gráfica | Cualquiera | NVIDIA con 4 GB o más |
| Disco libre | 2 GB | 8 GB (con todos los modelos) |

### Funciones con IA local

| Función | Mínimo | Para ir bien | Descarga la primera vez |
|---|---|---|---|
| Subtítulos, calidad ligera | 4 GB de memoria, 4 hilos | 6 núcleos | 200 MB |
| Subtítulos, equilibrada | 8 GB, o NVIDIA con 2 GB | NVIDIA con 2 GB | 0,6 a 1,3 GB |
| Subtítulos, máxima | 8 GB (lenta en el procesador) | NVIDIA con 4 GB | 1,1 a 1,8 GB |
| Traducir subtítulos | 4 GB | | 120 MB por idioma |
| Separar voces | 8 GB | Gráfica con 2 GB | 67 MB |
| Quitar fondo, rápido | 4 GB | | 180 MB |
| Quitar fondo, máximo | 16 GB | | 115 MB |

El asistente de IA funciona en la nube: solo necesita internet y tu cuenta.

### Cuánto tarda

Medido en un i5-12400F (6 núcleos), 32 GB y una RTX 5060 Ti de 8 GB, con muestras cortas de
audio sintético. En otro equipo será distinto.

| Subtítulos, por cada 10 min | Con la gráfica | Solo procesador | Memoria que usa |
|---|---|---|---|
| Ligera | menos de 1 min | 2 a 3 min | 0,8 GB de video · 0,5 GB |
| Equilibrada | menos de 1 min | 7 min | 1,1 GB de video · 0,9 GB |
| Máxima | 1 min | 12 min | 2,3 GB de video · 2 GB |

| Otras, por muestra | Con la gráfica | Solo procesador | Memoria que usa |
|---|---|---|---|
| Separar voces (1 min de audio) | 9 s | 36 s | 1,9 GB de video · 1,4 GB |
| Traducir 300 subtítulos | | unos 2 min | |
| Quitar fondo rápido (1 imagen) | | 2 s | 0,7 GB |
| Quitar fondo máximo (1 imagen) | | 20 s | 6,4 GB |

Entre dos idiomas que no sean inglés, traducir tarda el doble.

Sin tarjeta NVIDIA todo funciona, pero los subtítulos van por el procesador.

## Privacidad

Hexcut no tiene servidores, cuentas ni telemetría, y no guarda claves de IA. Tus videos se
quedan en tu equipo. Sale a internet solo para:

- Descargar componentes y modelos (GitHub y Hugging Face), comprobando su SHA-256.
- Descargar lo que pidas **Desde un enlace**. Usa esto solo con contenido que tengas derecho
  a usar.
- El asistente de IA, si lo conectas: lo que escribes, datos del proyecto y capturas del
  video se envían a Anthropic o Google con tu cuenta. El audio no.

## Compilar desde el código

Necesitas [Node.js](https://nodejs.org) 22.12 o posterior, Windows y FFmpeg.

```
npm ci
npm run dev      # abrir en modo desarrollo
npm test         # pruebas
npm run dist     # instalador en dist/
```

Cómo está hecho: [arquitectura](docs/ARQUITECTURA.md). Qué IA hizo cada parte:
[cómo se construyó](docs/DESARROLLO.md). Qué trae cada versión: [cambios](docs/CAMBIOS.md).
Cómo colaborar: [CONTRIBUTING](CONTRIBUTING.md).

## Licencia

[MIT](LICENSE). Incluye y descarga piezas de otras personas, con sus licencias:
[avisos de terceros](THIRD_PARTY_NOTICES.md).
