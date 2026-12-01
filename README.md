# pose-engine

Detecta poses, gestos de la mano, movimientos, velocidades, esqueleto y sombra con la cámara, en tu dispositivo. Cuenta repeticiones y guarda todo en el navegador.

Versión 0.13.0.

**Pulsa para probar:** https://juliangdeveloper.github.io/pose-engine/

<img src="assets/screenshot.jpg" alt="pantalla principal" width="320">

## Cómo se usa

- Abre Cámara y calibra con la pose T con todo el cuerpo a la vista.
- Pulsa Capturar, haz la pose T y tras la cuenta de 3 se guarda la pose en la que estés.
- Pulsa Gestos para guardar un gesto de mano: toca la pantalla con la mano a la vista, sin pose T ni calibración.
- Abre Poses, Gestos y Movimientos para ver, renombrar y borrar. Un movimiento es una secuencia de poses y gestos.
- Cada movimiento hace una cuenta con su calificación: Excelente, Bien u OK.
- Abre Historial para ver cada pose, gesto y movimiento con su hora, iniciar una sesión nueva o borrar las sesiones.

## Para usarlo en otro proyecto

```js
const root = "https://juliangdeveloper.github.io/pose-engine/engine/v2/";
const v = (await (await fetch(root + "version.txt")).text()).trim();
const { createPoseEngine } = await import(root + "index.js?v=" + v);
const engine = createPoseEngine({ video, poses, movements });
engine.on("pose", (p) => console.log(p.name, p.proximity));
engine.on("rep", (r) => console.log(r.name, r.count, r.grade.label));
await engine.start({ source: "camera" });
```

La detección compara ángulos y posiciones del cuerpo y de la mano; la velocidad queda en `frame.motion` para visualización, sin decidir detecciones.

MIT
