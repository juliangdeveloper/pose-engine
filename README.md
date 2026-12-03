# 🤸 pose-engine

**Detección de poses en tiempo real y conteo de repeticiones para el navegador: MediaPipe en tu dispositivo, sin servidores.**

> Captura tus poses y tus gestos de la mano, arma movimientos con ellos, graba tus sesiones y cuenta repeticiones con calificación en vivo.

**[▶ Probar la demo](https://juliangdeveloper.github.io/pose-engine/)**

<img src="assets/screenshot.jpg" alt="pantalla de pose-engine con los bloques de cuerpo y mano y los botones de cámara y captura" width="320">

## Cómo se usa

- Abre la cámara y sigue la silueta de la pose T para calibrar.
- Captura una pose de cuerpo: haz la pose T y, tras la cuenta de 3 segundos, se guarda la pose en la que estés.
- Captura un gesto de mano tocando la pantalla con la mano a la vista: no necesita pose T ni calibración. La mano izquierda y la derecha cuentan como el mismo gesto.
- Arma movimientos en Movimientos: una secuencia de poses y gestos, por ejemplo Arriba → Abajo. El movimiento cuenta una repetición al llegar a su última pose, y las poses cambian en cuanto otra se parece más a la tuya. Al detectarlo verás su nombre a todo el ancho sobre ti, con la calificación debajo.
- Graba una sesión con «Grabar sesión»: mientras esté activa se registran las poses, gestos y movimientos con su hora y calificación. En Sesiones ves el historial, abres el detalle, renombras o borras.
- Cuenta repeticiones con contador grande, barra de recorrido y destello en el borde: verde al contar, rojo si quedó a medias.
- La detección es en 3D respecto a tu cuerpo: el dispositivo puede estar inclinado, más alto, más lejos o más cerca y las poses guardadas siguen detectándose. Con el sensor de movimiento activo la gravedad se lee en vivo para mantener la estabilidad.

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

La comparación usa ángulos articulares y posiciones relativas al marco del cuerpo: es 3D y no cambia con la escala, la posición en el cuadro ni la inclinación del dispositivo. Cada fotograma expone `frame.motion` con velocidades para visualización y juegos, `frame.silhouette` con colliders y `frame.hands` con el estado de manos. La interfaz reutilizable (biblioteca, captura, overlay y manos) vive en `engine/v2/*-ui.js`.

## Stack

JavaScript vanilla, PWA, MediaPipe PoseLandmarker lite y HandLandmarker, sin dependencias de npm.

## Licencia

MIT

---

Más proyectos: https://juliangdeveloper.github.io/

Hecho con ❤️ y 🤸
