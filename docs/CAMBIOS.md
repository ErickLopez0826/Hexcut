# Cambios por versión

Todas las versiones hasta la fecha son de diciembre de 2026. Quién hizo cada parte está en
[cómo se construyó](DESARROLLO.md).

## 1.1.0

- El tiempo bajo el video se lee `minutos:segundos.décimas`. Antes la última cifra eran
  fotogramas (30 por segundo) y parecían segundos que saltaban a 30.
- **Volumen general**: una barra sube o baja todo el video a la vez, de 0 a 200 %, en la vista
  previa y al exportar. Por encima de 100 %, lo muy fuerte se suaviza para que no chasquee.
  La IA también puede cambiarlo.

## 1.0.0 · primera versión pública

- **Traductor de subtítulos** en el equipo, entre español, inglés, francés, alemán, italiano
  y portugués (y desde japonés).
- **Movimiento**: mover un video, imagen o texto hasta un destino, con su recorrido dibujado
  y curvas por tramo.
- Ver más a la vez: línea de tiempo hasta unos 30 minutos, pistas compactas y vista previa
  alejada.
- Exportar e importar con iconos a juego, y la calidad ordenada de Baja a Alta.
- Corregido: el recorte encogía la imagen al cambiar de proporción; la lista de modelos tenía
  barra de desplazamiento; los permisos de la IA se abrían encima del selector de modelos.
- Seguridad: lo que llega a los filtros de FFmpeg al detectar silencios se valida.

## 0.8.0 · preparación para código abierto

- Ventana **Tu equipo** y modelo de subtítulos elegido según el ordenador, con repliegue al
  procesador si la gráfica falla.
- Corregido: los subtítulos no funcionaban si el nombre de usuario tenía tildes o eñes.
- Corregido: abrir un archivo de proyecto sobrescribía el que estaba abierto.
- Licencia MIT, avisos de terceros y compilación automática en GitHub.

## 0.7.0

- El volumen se aplica según lo fuerte que se oye: 50 % suena a la mitad.
- Exportar en MP4, MOV, WebM, GIF, MP3, M4A o WAV, con resolución y fotogramas.
- Pantalla completa, filtros de la biblioteca rediseñados y barra de desplazamiento más ancha.
- Cada persona conecta su propia cuenta de IA, y la app descarga FFmpeg si falta.

## 0.6.0 y 0.6.1

- Descargar video o audio **desde un enlace**.
- Filtros de medios por tipo y chat con formato, con la actividad agrupada.
- Marcas de lo que cambió la IA y permisos sobre lo que puede tocar.
- 0.6.1: lo descargado solo lo procesa Hexcut, con las mismas restricciones que al importar.

## 0.5.0

- Subtítulos mejores con ruido y opción de incluir las voces del juego.
- Separar voces de la música o del ruido.
- Las transiciones se arrastran entre dos clips; desplegables y controles propios.

## 0.4.0

- 115 efectos de sonido.
- Elegir IA, modelo y nivel de esfuerzo.
- Quitar el fondo de imágenes.
- Corregido: los subtítulos salían como un solo cuadro con un punto.

## 0.2.0 y 0.3.0

- Catálogo de transiciones, filtros, efectos, textos y animaciones.
- Menú de proyectos, recorte, paneles redimensionables y menús de clip y pista.
- Selección con recuadro y edición de varios clips; biblioteca sin tirones.

## 0.1.0

- Línea de tiempo, biblioteca, propiedades, chat, exportación, subtítulos automáticos,
  autoguardado, servidor MCP e instalador.
