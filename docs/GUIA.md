# Guía de uso

## Tus proyectos

Al abrir Hexcut ves el menú: crea un video en el formato que quieras o continúa uno
anterior. Desde cada tarjeta puedes renombrar, duplicar o eliminar (va a la papelera).
El botón de cuadrícula, arriba a la izquierda, vuelve al menú.

Abrir un archivo `.hexcut` (o pedir a la IA un proyecto nuevo) crea otra tarjeta: el proyecto
que tenías abierto no se toca.

El proyecto recuerda **dónde** están tus videos, no los copia: si mueves un archivo,
el proyecto deja de encontrarlo.

## Lo básico

1. Arrastra tus videos, imágenes o música a la ventana.
2. Arrástralos (o pulsa `+`) a la línea de tiempo.
3. Corta con `S`, borra con `Supr`, deshaz con `Ctrl+Z`.
4. Exporta con el botón **Exportar**.

**Pantalla completa** (botón bajo el video o tecla `F`) para revisar el resultado.

El volumen de un clip es lo fuerte que se oye: 50 % suena a la mitad, 200 % al doble y 1 %
casi no se oye.

**Volumen general:** la barra sobre la línea de tiempo sube o baja todo el video a la vez,
sin tocar los clips; se oye así y así se exporta. Doble clic la devuelve a 100 %. Por encima
de 100 %, lo que ya sonaba muy alto se suaviza para que no chasquee.

El tiempo bajo el video se lee `minutos:segundos.décimas`.

**Ver más a la vez:** `Ctrl` + rueda sobre la línea de tiempo la aleja (hasta unos 30
minutos a la vista) y el botón **Pistas compactas** las hace más bajas. El botón de
porcentaje bajo el video (o `Ctrl` + rueda sobre él) aleja la vista previa y deja margen
alrededor para colocar cosas fuera del encuadre.

## Mover un elemento por la pantalla

1. Selecciona el video, imagen o texto y pon el cursor donde empieza el movimiento.
2. En **Propiedades → Movimiento**, elige la **Duración** y pulsa **Añadir movimiento**.
3. Arrastra el elemento en la vista previa hasta el destino.

La línea dibujada es el recorrido: arrastra sus puntos numerados para ajustarlo, cambia la
curva de cada tramo (Suave, Constante, Acelera, Frena o Salta) y encadena más movimientos
con **Añadir otro movimiento desde aquí**. Si arrastras el elemento en otro instante, se
crea un punto nuevo ahí.

## Exportar

- **Video:** MP4, MOV, WebM o GIF, con resolución, fotogramas por segundo y calidad.
- **Solo audio:** MP3, M4A o WAV.

La vista previa se reproduce con los fotogramas por segundo del proyecto. Subirlos por encima
de los de tus videos no inventa imágenes: solo suaviza textos, zooms y transiciones.

## Descargar desde un enlace

En **Medios**, pulsa **Desde un enlace**, pega la dirección de un video (YouTube y muchas otras
páginas) y pulsa **Buscar**. Elige **Video** (con su calidad) o **Audio** y **Descargar**: el
archivo aparece en Medios y se guarda en `Videos\Hexcut`.

La primera vez se baja [yt-dlp](https://github.com/yt-dlp/yt-dlp) (24 MB), que Hexcut renueva
solo, porque las páginas cambian y las versiones viejas dejan de funcionar. Los videos privados,
con restricción de edad o que piden iniciar sesión no se pueden descargar. Descarga solo lo que
tengas derecho a usar.

Encima de la lista, **Todos**, **Videos**, **Imágenes** y **Audio** filtran lo que se ve.

## Trabajar con varios clips

Arrastra con el botón izquierdo desde un hueco de la línea de tiempo: queda seleccionado
todo lo que toque el recuadro. Con `Ctrl` o `Mayús` se suma a lo que ya tenías, `Esc`
cancela y `Ctrl+A` selecciona todo.

Con varios seleccionados puedes arrastrar uno para moverlos todos, copiarlos, duplicarlos,
borrarlos o ponerles el mismo filtro, efecto o transición. Para moverte por el tiempo,
arrastra en la regla de arriba.

## Filtros, transiciones, efectos y textos

Están en las pestañas de la izquierda, con buscador, categorías y favoritos (la estrella).
Un clic los aplica al clip seleccionado.

Una **transición** también se puede arrastrar desde la biblioteca hasta la unión de dos clips:
al arrastrarla se marcan las uniones donde cabe.

- **Ver y quitar lo aplicado:** cada clip muestra sus etiquetas; la `×` las quita. En el
  panel derecho, "Aplicado a este clip" permite además ajustar la intensidad.
- **Recortar la imagen:** botón de recorte bajo la vista previa, o clic derecho en el clip.
- **Pistas:** clic derecho en su nombre (o los tres puntos) para renombrar, mover o quitar.
- **Tamaño de los paneles:** arrastra las líneas que los separan; doble clic restaura.

Pulsa `Ctrl+K` para buscar cualquier acción por su nombre. Pasa el cursor por un botón
para ver qué hace.

| Atajo | Acción |
|---|---|
| `Espacio` | Reproducir o pausar |
| `S` | Cortar en el cabezal |
| `Supr` / `Mayús+Supr` | Borrar / borrar y juntar |
| `←` `→` | Un fotograma (con `Mayús`, un segundo) |
| `M` | Marcador |
| `Ctrl+D` | Duplicar |
| `Ctrl+C` / `Ctrl+V` | Copiar y pegar un clip en el cabezal |
| `Ctrl+I` / `Ctrl+E` | Importar / exportar |
| `F` | Vista previa a pantalla completa |
| `Ctrl+S` / `Ctrl+O` | Guardar copia / abrir archivo |

El trabajo se guarda solo. `Ctrl+S` crea además un archivo `.hexcut`, útil como copia
de seguridad o para llevarlo a otro sitio.

## Efectos de sonido

La pestaña **Sonidos** trae 115 efectos para editar video (whoosh, golpes, booms, pops,
clics, avisos, ambientes y fondos), de dominio público (CC0). Escúchalos con ▶, añádelos
en el cabezal con `+` o arrástralos a la línea de tiempo. No hace falta internet.

## Separar voces de música y ruido

Selecciona un video o un audio y pulsa **Separar voces** en el panel derecho (también está en
el clic derecho del clip y en `Ctrl+K`). El clip original se silencia y aparecen dos pistas,
cada una con su volumen:

- Si la grabación ya trae las voces aparte (clips de Discord): **Voces** y **Juego**, sacadas
  tal cual de esas pistas.
- Si todo viene mezclado: **Voz** y **Fondo** (música y ruido), separados con un modelo en tu
  equipo. La primera vez descarga 67 MB. La separación no es perfecta.

## Quitar el fondo de una imagen

Selecciona la imagen y, en el panel derecho, pulsa **Quitar fondo**. Se crea una copia con
el fondo transparente; la original no se toca y **Recuperar el fondo** la devuelve.

| Calidad | Para qué | Tarda | Descarga la primera vez |
|---|---|---|---|
| Rápida | Objetos con bordes claros; puede dejar zonas a medias | Unos segundos | 179 MB |
| Máxima | Pelo y bordes finos | 10 a 30 segundos | 115 MB |

**Máxima** necesita unos 7 GB de memoria libre mientras trabaja. Todo se calcula en tu
equipo: la imagen no se envía a ningún sitio. Solo funciona con imágenes; para un video
usa **Pantalla verde**.

## Asistente de IA

La primera vez hay que **conectar tu cuenta**: la pestaña te guía para instalar Claude Code o
Antigravity (Gemini) si faltan, iniciar sesión y aceptarla. Hexcut no guarda claves: usa la
sesión de ese equipo. El botón de la persona, arriba en el chat, muestra la cuenta conectada.

En el panel derecho, pestaña **Asistente IA**, elige Claude o Gemini, el modelo y el
**esfuerzo** (cuánto piensa antes de actuar: más esfuerzo tarda y gasta más). Ya viene elegido el
modelo de mejor relación entre calidad y precio de cada IA. Después pide lo que
quieras: "quita los silencios", "ponle subtítulos", "hazlo formato Reels". Lo que haga
aparece resaltado y se deshace con `Ctrl+Z`.

Los pasos que da mientras trabaja (mirar el video, consultar el catálogo…) se juntan en una
sola línea que se puede desplegar.

### Qué hizo la IA y qué puede tocar

- Un **hexágono verde con destellos** marca los clips, pistas y medios que creó o cambió la IA;
  al pasar el cursor dice qué. Si luego cambias eso mismo a mano, la marca se quita.
- Para que **no pueda tocar** algo: botón del escudo en el chat (por pista), clic derecho en la
  pista o en el clip → **Proteger de la IA**, o el escudo del panel derecho. La IA no puede
  cambiarlo, moverlo ni borrarlo, tampoco deshaciendo. Tú sí.
- Si un cambio suyo obliga a mover algo protegido (por ejemplo, quitar silencios antes de un
  clip protegido), se rechaza entero y te lo dirá.

La conversación es una por proyecto: puedes cambiar de Claude a Gemini a mitad y la otra
recibe lo que se habló. El botón de flecha circular empieza de cero.

Lo que le pidas, y las capturas que mire de tu video, se envían al proveedor elegido.
Los subtítulos y la detección de silencios y escenas se calculan en tu equipo.

### Desde una IA externa

Con Hexcut abierto:

```
claude mcp add hexcut -- node <carpeta>\mcp\stdio.mjs
```

Con la versión instalada, sin Node:

```
claude mcp add hexcut --env ELECTRON_RUN_AS_NODE=1 -- "%LOCALAPPDATA%\Programs\hexcut\Hexcut.exe" "%LOCALAPPDATA%\Programs\hexcut\resources\mcp\stdio.mjs"
```

## Subtítulos automáticos

Pestaña **Texto** → **Subtítulos automáticos**. Solo se transcriben los momentos en que
hay voz, y si la grabación trae la voz en una pista aparte (como los clips de Discord) se
usa esa. Activa **Incluir voces del juego** para subtitular también a los personajes y al
narrador: su voz se aísla antes de escucharla, pero se entiende peor que la de una persona y
puede haber errores. Si el idioma sale mal, elígelo en **Idioma del video** y repítelo: los nuevos
subtítulos sustituyen a los anteriores.

En **Calidad**, **Automática** elige según tu equipo; también puedes forzar Ligera,
Equilibrada o Máxima. La primera vez se descarga el motor (`whisper.cpp`) y el modelo a
`%APPDATA%\Hexcut\whisper`: desde 200 MB (ligera, en el procesador) hasta 1,8 GB (máxima,
con NVIDIA, donde además la primera transcripción tarda un par de minutos en prepararse).
Ver [requisitos](../README.md#requisitos).

## Traducir subtítulos

Con los subtítulos ya creados, en la pestaña **Texto** → **Traducir subtítulos** elige desde
qué idioma y a cuál, y pulsa **Traducir**. Se traducen en tu equipo entre español, inglés,
francés, alemán, italiano y portugués (desde japonés también); entre dos que no sean inglés,
pasa por el inglés y pierde un poco más. La primera vez descarga unos 120 MB por cada paso a
`%APPDATA%\Hexcut\traductor`. **Deshacer** recupera el texto original.

Es una traducción automática: revisa nombres propios, jerga y frases sueltas. También puedes
pedirle al asistente que la corrija.

## Variables de entorno opcionales

| Variable | Para qué |
|---|---|
| `HEXCUT_GEMINI_MODEL`, `HEXCUT_CLAUDE_MODEL` | Modelo del chat si no se pudo leer la lista de modelos |
| `HEXCUT_WHISPER_DIR`, `HEXCUT_CUTOUT_DIR`, `HEXCUT_SEPARATE_DIR` | Dónde guardar los modelos de subtítulos, de quitar fondo y de separar voces |
| `HEXCUT_TRANSLATE_DIR` | Dónde guardar los traductores |
| `HEXCUT_DOWNLOAD_DIR`, `HEXCUT_YTDLP_DIR` | Dónde van las descargas y el programa que las hace |
| `HEXCUT_FFMPEG`, `HEXCUT_FFPROBE` | Usar otra copia de FFmpeg |
