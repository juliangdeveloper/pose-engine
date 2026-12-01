const EPS = 1e-6;
const EMA = 0.3;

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

export function gravityFromAcceleration(a, angle) {
  if (!a || !finite(a.x) || !finite(a.y) || !finite(a.z)) return null;
  const n = Math.hypot(a.x, a.y, a.z);
  if (!(n > EPS)) return null;
  const u = -a.x / n;
  const v = a.y / n;
  const w = -a.z / n;
  const r = (angle || 0) * Math.PI / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [u * c + v * s, -u * s + v * c, w];
}

export function createGravitySensor() {
  let down = null;
  let mode = "live";
  let listening = false;
  const supported = typeof window !== "undefined" && typeof window.DeviceMotionEvent === "function";

  function blend(v) {
    if (!down) down = v.slice();
    else down = [down[0] + EMA * (v[0] - down[0]), down[1] + EMA * (v[1] - down[1]), down[2] + EMA * (v[2] - down[2])];
  }

  function onMotion(e) {
    if (mode !== "live") return;
    const v = gravityFromAcceleration(e && e.accelerationIncludingGravity, orientationAngle());
    if (v) blend(v);
  }

  function start() {
    if (mode !== "live" || listening || !supported) return;
    window.addEventListener("devicemotion", onMotion);
    listening = true;
  }

  function stop() {
    if (listening) {
      window.removeEventListener("devicemotion", onMotion);
      listening = false;
    }
    down = null;
  }

  async function request() {
    if (!supported) return "unavailable";
    try {
      if (typeof window.DeviceMotionEvent.requestPermission === "function") {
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
    } else {
      mode = "off";
      down = null;
    }
  }

  function clearGravity() {
    mode = "live";
    down = null;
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
    mode: () => mode,
  };
}
