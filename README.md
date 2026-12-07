# 🤸 pose-engine

**Detección de poses en tiempo real y conteo de repeticiones para el navegador: MediaPipe en tu dispositivo, sin servidores.**

> Captura tus poses y tus gestos de la mano, arma movimientos con ellos, carga un video para revisarlos, graba tus sesiones y cuenta repeticiones con calificación en vivo.

**[▶ Probar la demo](https://juliangdeveloper.github.io/pose-engine/)**

<img src="assets/screenshot.jpg" alt="pantalla de pose-engine con los bloques de cuerpo y mano y los botones de cámara, video y captura" width="320">

## Cómo se usa

- Abre la cámara y calibra con «Cuerpo»: sigue la silueta de la pose T y se guarda el largo real de cada hueso. Mientras sostienes la T quieto, la app lee la gravedad de los sensores y la guarda con la calibración: esa es la vertical que usa la detección. La T se reconoce sobre el marco de tu esqueleto (de las caderas a los hombros) y en el plano de la pantalla, así que la inclinación del iPad, la rotación de la pantalla, la cámara frontal o la profundidad estimada de los brazos no lo impiden; la quietud se toma de los primeros momentos del sostén. Con «Mano» calibras la palma completa abierta hacia la cámara y se guarda el largo de cada falange. Sin calibración, la app funciona igual.
- Captura una pose de cuerpo: haz la pose T y, tras la cuenta de 3 segundos, se guarda la pose en la que estés.
- Captura un gesto de mano tocando la pantalla con la mano a la vista: no necesita pose T ni calibración. La mano izquierda y la derecha cuentan como el mismo gesto. En los gestos, la flexión de los dedos sigue pesando.
- Arma movimientos en Movimientos: una secuencia de poses y gestos, por ejemplo Arriba → Abajo. El movimiento cuenta una repetición al llegar a su última pose, y las poses cambian en cuanto otra se parece más a la tuya. Al detectarlo verás su nombre a todo el ancho sobre ti, con la calificación debajo, y en pantalla el porcentaje de cercanía de cada pose guardada, con la más cercana dibujada sobre ti.
- Carga un video con «Video»: el motor lo analiza y marca los movimientos detectados sobre la barra del video. Toca un marcador para saltar a ese tramo, reproducirlo y ver qué movimiento se detectó. Para un video sin pose T, la calibración se toma del primer cuadro con el cuerpo completo.
- Graba una sesión con «Grabar sesión»: mientras esté activa se registran las poses, gestos y movimientos con su hora y calificación. En Sesiones ves el historial, abres el detalle, renombras o borras.
- Cuenta repeticiones con contador grande, barra de recorrido y destello en el borde: verde al contar, rojo si quedó a medias.
- La detección es en 3D respecto a tu cuerpo y a la gravedad guardada en la calibración, así que el iPad puede estar en el piso, en una mesa o girado y las poses guardadas siguen detectándose; tampoco hace falta mirar a la cámara. Si mueves el iPad, vuelve a calibrar con la T y tus poses se reorientan solas a la nueva vertical, sin recapturarlas. Con la calibración, la profundidad de cada hueso se corrige con su largo real y se compara con el ancho de tus hombros y caderas, así que un golpe hacia la cámara coincide con la pose guardada desde otro ángulo y a otra distancia.

## Usar el motor en otro proyecto

El motor es un módulo ES que se importa desde su ruta pública:

```js
const root = 'https://juliangdeveloper.github.io/pose-engine/engine/v2/';
const v = (await (await fetch(root + 'version.txt')).text()).trim();
const { createPoseEngine } = await import(root + 'index.js?v=' + v);
const engine = createPoseEngine({ video, poses, movements });
engine.on('pose', (p) => console.log(p.name, p.proximity));
engine.on('rep', (r) => console.log(r.name, r.count, r.grade.label));
await engine.start({ source: 'camera' });
```

La comparación usa ángulos articulares y posiciones relativas al marco del cuerpo, anclado a la gravedad: arriba es lo contrario de la gravedad y derecha va por la línea de hombros y caderas proyectada en el plano horizontal, con el torso como un segmento más. Es 3D y no cambia con la escala, la posición en el cuadro ni la inclinación del dispositivo. La calibración de cuerpo y mano corrige la profundidad de cada hueso en cada cuadro; sin calibración se usa la estimación directa. Cada fotograma expone `frame.proximity` con la cercanía de cada pose, `frame.motion` con velocidades para visualización y juegos, `frame.silhouette` con colliders y `frame.hands` con el estado de manos. Las poses capturadas con una versión anterior de las características se marcan para recapturar en lugar de convertirse. La interfaz reutilizable (biblioteca, captura, overlay y manos) vive en `engine/v2/*-ui.js`.

## Stack

JavaScript vanilla, PWA, MediaPipe PoseLandmarker lite y HandLandmarker, sin dependencias de npm.

## Licencia

MIT

---

Más proyectos: https://juliangdeveloper.github.io/

Hecho con ❤️ y 🤸
