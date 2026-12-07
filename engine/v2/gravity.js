const EPS = 1e-6;
const EMA = 0.3;
const DEG = Math.PI / 180;

function finite(v) {
  return typeof v === "number" && isFinite(v);
}

function orientationAngle() {
  try {
    if (typeof window === "undefined") return 0;
    if (window.screen && window.screen.orientation && finite(window.screen.orientation.angle)) return window.screen.orientation.angle;
    if (finite(window.orientation)) return window.orientation;
  } catch (e) {}
  return 0;
}

function rotateScreen(v, angle) {
  const r = (angle || 0) * DEG;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [v[0] * c + v[1] * s, -v[0] * s + v[1] * c, v[2]];
}

function imageVector(g, angle, mirrored) {
  const m = typeof mirrored === "function" ? !!mirrored() : !!mirrored;
  const v = rotateScreen([g.x, -g.y, -g.z], angle);
  return m ? [-v[0], v[1], v[2]] : v;
}

export function gravityFromAcceleration(a, angle, mirrored) {
  if (!a || !finite(a.x) || !finite(a.y) || !finite(a.z)) return null;
  const n = Math.hypot(a.x, a.y, a.z);
  if (!(n > EPS)) return null;
  return imageVector({ x: -a.x / n, y: -a.y / n, z: -a.z / n }, angle, mirrored);
}

export function gravityFromOrientation(o, angle, mirrored) {
  if (!o || !finite(o.beta) || !finite(o.gamma)) return null;
  const alpha = finite(o.alpha) ? o.alpha * DEG : 0;
  const beta = o.beta * DEG;
  const gamma = o.gamma * DEG;
  const sa = Math.sin(alpha), ca = Math.cos(alpha);
  const sb = Math.sin(beta), cb = Math.cos(beta);
  const sg = Math.sin(gamma), cg = Math.cos(gamma);
  const gx = cb * sg;
  const gy = -sb;
  const gz = -cb * cg;
  const n = Math.hypot(gx, gy, gz);
  if (!(n > EPS)) return null;
  return imageVector({ x: gx / n, y: gy / n, z: gz / n }, angle, mirrored);
}

export function createGravitySensor(options) {
  const mirrored = options && options.mirrored;
  let down = null;
  let source = null;
  let mode = "live";
  let listening = false;

  function blend(v, nextSource) {
    if (!down) down = v.slice();
    else down = [down[0] + EMA * (v[0] - down[0]), down[1] + EMA * (v[1] - down[1]), down[2] + EMA * (v[2] - down[2])];
    source = nextSource;
  }

  function onMotion(e) {
    if (mode !== "live" || source === "orientation") return;
    const v = gravityFromAcceleration(e && e.accelerationIncludingGravity, orientationAngle(), mirrored);
    if (v) blend(v, "acceleration");
  }

  function onOrientation(e) {
    if (mode !== "live") return;
    const v = gravityFromOrientation(e, orientationAngle(), mirrored);
    if (v) blend(v, "orientation");
  }

  function start() {
    if (mode !== "live" || listening) return;
    if (typeof window === "undefined") return;
    if (typeof window.DeviceMotionEvent === "function") window.addEventListener("devicemotion", onMotion);
    if (typeof window.DeviceOrientationEvent === "function") window.addEventListener("deviceorientation", onOrientation);
    listening = true;
  }

  function stop() {
    if (listening && typeof window !== "undefined") {
      window.removeEventListener("devicemotion", onMotion);
      window.removeEventListener("deviceorientation", onOrientation);
      listening = false;
    }
    down = null;
    source = null;
  }

  async function request() {
    if (typeof window === "undefined") return "unavailable";
    const hasMotion = typeof window.DeviceMotionEvent === "function";
    const hasOrientation = typeof window.DeviceOrientationEvent === "function";
    if (!hasMotion && !hasOrientation) return "unavailable";
    try {
      if (hasOrientation && typeof window.DeviceOrientationEvent.requestPermission === "function") {
        const r = await window.DeviceOrientationEvent.requestPermission();
        if (r !== "granted") return "denied";
      } else if (hasMotion && typeof window.DeviceMotionEvent.requestPermission === "function") {
        const r = await window.DeviceMotionEvent.requestPermission();
        if (r !== "granted") return "denied";
      }
      start();
      return "granted";
    } catch (e) {
      return "denied";
    }
  }

  function setGravity(v) {
    stop();
    if (Array.isArray(v) && v.length === 3 && v.every(finite)) {
      mode = "static";
      down = v.slice();
      source = "static";
    } else {
      mode = "off";
      down = null;
      source = null;
    }
  }

  function clearGravity() {
    mode = "live";
    down = null;
    source = null;
    start();
  }

  start();

  return {
    request,
    start,
    stop,
    setGravity,
    clearGravity,
    down: () => (down ? down.slice() : null),
    available: () => !!down,
    source: () => source,
    mode: () => mode,
  };
}
