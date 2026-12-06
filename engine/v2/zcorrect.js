import { LANDMARK } from "./landmarks.js";
import { bodyFrame, HAND_SEGMENTS } from "./features.js";

export const ZCORRECT_DEFAULTS = Object.freeze({ zeroRatio: 0.08, sizeMargin: 0.08, signFlipFrames: 36 });
export const HAND_CALIBRATION_DEFAULTS = Object.freeze({ holdMs: 1500, maxMotion: 0.06, minVisibility: 0.5, minExtension: 0.86 });

const TORSO = Object.freeze(["left_shoulder", "right_shoulder", "left_hip", "right_hip"]);
const ARM_CHAIN = Object.freeze([
  Object.freeze({ upper: "leftUpperArm", fore: "leftForearm", side: "left", shoulder: "left_shoulder", elbow: "left_elbow", wrist: "left_wrist" }),
  Object.freeze({ upper: "rightUpperArm", fore: "rightForearm", side: "right", shoulder: "right_shoulder", elbow: "right_elbow", wrist: "right_wrist" }),
]);
const LEG_CHAIN = Object.freeze([
  Object.freeze({ thigh: "leftThigh", shin: "leftShin", side: "left", hip: "left_hip", knee: "left_knee", ankle: "left_ankle" }),
  Object.freeze({ thigh: "rightThigh", shin: "rightShin", side: "right", hip: "right_hip", knee: "right_knee", ankle: "right_ankle" }),
]);
const HAND_IDS = Object.freeze({ wrist: 0, index: 5, pinky: 17 });
const FOREARMS = Object.freeze({ leftForearm: "leftUpperArm", rightForearm: "rightUpperArm" });
const SHINS = Object.freeze({ leftShin: "leftThigh", rightShin: "rightThigh" });
const EPS = 1e-6;

function finite(p) {
  return !!p && isFinite(p.x) && isFinite(p.y);
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: (a.z || 0) - (b.z || 0) };
}

function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function unit(a) {
  const n = Math.hypot(a.x, a.y, a.z);
  return n > EPS ? scale(a, 1 / n) : null;
}

function dist2(a, b, aspect) {
  return Math.hypot((a.x - b.x) * (aspect || 1), a.y - b.y);
}

function dist3(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
}

function median(list) {
  const s = list.filter(isFinite).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
}

function projected(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function highPercentile(list, p) {
  const s = list.filter(isFinite).sort((a, b) => a - b);
  if (!s.length) return NaN;
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(s.length * p)))];
}

function round(v) {
  return Math.round(v * 1000) / 1000;
}

function depthFor(len, dx, dy) {
  return Math.sqrt(Math.max(0, len * len - dx * dx - dy * dy));
}

function depthVector(v, len) {
  const z = depthFor(len, v.x, v.y);
  return { x: v.x, y: v.y, z: (v.z || 0) <= 0 ? -z : z };
}

function nearPoint(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z || 0) + (b.z || 0)) / 2 };
}

export function handMeasure(pts, aspect) {
  const w = pts[HAND_IDS.wrist];
  const i = pts[HAND_IDS.index];
  const p = pts[HAND_IDS.pinky];
  if (!finite(w) || !finite(i) || !finite(p)) return 0;
  return dist2(w, i, aspect) + dist2(w, p, aspect) + dist2(i, p, aspect);
}

export function poseHandMeasure(pts, side, aspect) {
  const w = pts[side === "left" ? 15 : 16];
  const i = pts[side === "left" ? 19 : 20];
  const p = pts[side === "left" ? 17 : 18];
  if (!finite(w) || !finite(i) || !finite(p)) return 0;
  return dist2(w, i, aspect) + dist2(w, p, aspect) + dist2(i, p, aspect);
}

export function footMeasure(pts, side, aspect) {
  const k = pts[LANDMARK[side + "_knee"]];
  const a = pts[LANDMARK[side + "_ankle"]];
  const h = pts[LANDMARK[side + "_heel"]];
  const f = pts[LANDMARK[side + "_foot_index"]];
  if (!finite(k) || !finite(a) || !finite(h) || !finite(f)) return 0;
  return dist2(a, h, aspect) + dist2(a, f, aspect) + dist2(h, f, aspect) + dist2(k, a, aspect);
}

export function fingerExtension(pts) {
  const out = [];
  FINGER_CHAINS.forEach((c) => {
    let straight = 0;
    for (let i = 0; i + 1 < c.length; i++) {
      const a = pts[c[i]];
      const b = pts[c[i + 1]];
      if (!finite(a) || !finite(b)) return;
      straight += dist3(a, b);
    }
    const a = pts[c[0]];
    const b = pts[c[c.length - 1]];
    if (!finite(a) || !finite(b) || !(straight > EPS)) return;
    out.push(dist3(a, b) / straight);
  });
  return out;
}

export function computeHandCalibration(samples, options) {
  const o = Object.assign({}, HAND_CALIBRATION_DEFAULTS, options);
  const frames = (samples || []).filter((s) => s && s.world && s.world.length >= 21 && s.world.every(finite));
  if (!frames.length) return null;
  const len = {};
  const size = median(frames.map((s) => handMeasure(s.world, 1)).filter((x) => x > EPS));
  if (!(size > EPS)) return null;
  HAND_SEGMENTS.forEach(([name, a, b]) => {
    const ratios = frames.map((s) => {
      const m = handMeasure(s.world, 1);
      return m > EPS ? projected(s.world[a], s.world[b]) / m : NaN;
    }).filter(isFinite);
    if (ratios.length) len[name] = round(size * median(ratios));
  });
  if (!Object.keys(len).length) return null;
  return { v: 1, len, size: round(size) };
}

export function validHandCalibration(c) {
  return !!c && c.v === 1 && !!c.len && typeof c.len === "object" && isFinite(c.size) && c.size > 0;
}

export function createZCorrector(options) {
  const o = Object.assign({}, ZCORRECT_DEFAULTS, options);
  const signs = new Map();
  const pending = new Map();

  function stateFor(key) {
    return signs.get(key) || null;
  }

  function storeSign(key, sign) {
    signs.set(key, sign);
  }

  function sizeCue(measure, calibrated) {
    if (!(calibrated > EPS) || !(measure > EPS)) return null;
    return measure > calibrated * (1 + o.sizeMargin) ? 1 : null;
  }

  function mpCue(dz) {
    if (!isFinite(dz) || Math.abs(dz) < EPS) return null;
    return dz < 0 ? 1 : -1;
  }

  function decide(key, l, len, mpDz, cueSize, cueAnat) {
    const z = depthFor(len, l, 0);
    const st = stateFor(key);
    const observed = cueSize || cueAnat || mpCue(mpDz);
    if (st === null || z <= o.zeroRatio * len) {
      const sign = observed !== null ? observed : -1;
      storeSign(key, sign);
      pending.delete(key);
      return { sign, z };
    }
    let sign = st;
    if (observed !== null && observed !== st) {
      const c = (pending.get(key) || 0) + 1;
      pending.set(key, c);
      if (c >= o.signFlipFrames) {
        sign = observed;
        storeSign(key, sign);
        pending.delete(key);
      }
    } else {
      pending.delete(key);
    }
    return { sign, z };
  }

  function anatCue(name, parentDir, dir, front, flexForward) {
    if (!FOREARMS[name] && !SHINS[name]) return null;
    const u = unit(parentDir);
    if (!u || !front) return null;
    const z = Math.abs(dir.z || 0);
    const candidates = [1, -1].map((s) => {
      const f = { x: dir.x, y: dir.y, z: -s * z };
      const d = sub(f, scale(u, dot(f, u)));
      return { s, v: dot(d, front) };
    });
    const a = candidates[0].v;
    const b = candidates[1].v;
    if (isFinite(a) && isFinite(b) && (a > 0) !== (b > 0)) return (a > 0) === !!flexForward ? candidates[0].s : candidates[1].s;
    return null;
  }

  function body(landmarks, world, cal, aspect, t) {
    if (!landmarks || !cal || !cal.len || !cal.body) return null;
    const k = typeof aspect === "number" && aspect > 0 ? aspect : 1;
    const Lm = (n) => landmarks[LANDMARK[n]];
    if (!TORSO.every((n) => finite(Lm(n)))) return null;
    const shoulderNow = dist2(Lm("left_shoulder"), Lm("right_shoulder"), k);
    const hipNow = dist2(Lm("left_hip"), Lm("right_hip"), k);
    const scales = [];
    if (cal.body.shoulderWidth > 0 && shoulderNow > EPS) scales.push(cal.body.shoulderWidth / shoulderNow);
    if (cal.body.hipWidth > 0 && hipNow > EPS) scales.push(cal.body.hipWidth / hipNow);
    let s;
    if (scales.length) s = scales.reduce((a, b) => a + b, 0) / scales.length;
    else {
      const torso2d = dist2(nearPoint(Lm("left_shoulder"), Lm("right_shoulder")), nearPoint(Lm("left_hip"), Lm("right_hip")), k);
      if (!(torso2d > EPS)) return null;
      s = 1 / torso2d;
    }
    const out = landmarks.map((p) => (finite(p) ? { x: p.x * k * s, y: p.y * s, z: 0 } : Object.assign({}, p)));
    const P = (n) => out[LANDMARK[n]];
    const set = (n, q) => { out[LANDMARK[n]] = Object.assign({}, out[LANDMARK[n]], q); };
    const midHip = nearPoint(P("left_hip"), P("right_hip"));
    const midShoulder = nearPoint(P("left_shoulder"), P("right_shoulder"));
    const halfHip = depthVector(scale(sub(P("right_hip"), P("left_hip")), 0.5), (cal.body.hipWidth || 0) / 2);
    set("right_hip", add(midHip, halfHip));
    set("left_hip", sub(midHip, halfHip));
    const shoulderMid = add(midHip, depthVector(sub(midShoulder, midHip), 1));
    const halfShoulder = depthVector(scale(sub(P("right_shoulder"), P("left_shoulder")), 0.5), (cal.body.shoulderWidth || 0) / 2);
    set("right_shoulder", add(shoulderMid, halfShoulder));
    set("left_shoulder", sub(shoulderMid, halfShoulder));
    const frame = bodyFrame(out, cal && cal.chirality);
    const front = frame ? frame.forward : null;
    const measureSrc = world && world.length > LANDMARK.right_foot_index ? world : landmarks;
    const measureAspect = measureSrc === world ? 1 : k;
    let wScale = 0;
    if (measureSrc === world && TORSO.every((n) => finite(world[LANDMARK[n]]))) {
      const tw = dist3(nearPoint(world[LANDMARK.left_shoulder], world[LANDMARK.right_shoulder]), nearPoint(world[LANDMARK.left_hip], world[LANDMARK.right_hip]));
      if (tw > EPS) wScale = 1 / tw;
    }
    const hm = {};
    const fm = {};
    ARM_CHAIN.forEach((c) => { hm[c.side] = wScale ? poseHandMeasure(measureSrc, c.side, measureAspect) * wScale : poseHandMeasure(landmarks, c.side, k) * s; });
    LEG_CHAIN.forEach((c) => { fm[c.side] = wScale ? footMeasure(measureSrc, c.side, measureAspect) * wScale : footMeasure(landmarks, c.side, k) * s; });
    const bones = [];
    ARM_CHAIN.forEach((c) => {
      bones.push({ name: c.upper, a: c.shoulder, b: c.elbow, side: c.side, cueSize: sizeCue(hm[c.side], cal.handSize && cal.handSize[c.side]) });
      bones.push({ name: c.fore, a: c.elbow, b: c.wrist, side: c.side, cueSize: sizeCue(hm[c.side], cal.handSize && cal.handSize[c.side]) });
    });
    LEG_CHAIN.forEach((c) => {
      bones.push({ name: c.thigh, a: c.hip, b: c.knee, side: c.side, cueSize: null });
      bones.push({ name: c.shin, a: c.knee, b: c.ankle, side: c.side, cueSize: null });
    });
    const dirs = {};
    bones.forEach((bone) => {
      const len = cal.len[bone.name];
      const pa = P(bone.a);
      const wa = P(bone.a);
      const wb = P(bone.b);
      if (!finite(pa) || !finite(wb) || !finite(wa)) return;
      const d = sub(wb, wa);
      const l = Math.hypot(d.x, d.y);
      if (!(len > EPS)) {
        dirs[bone.name] = d;
        return;
      }
      let cueAnat = null;
      const parentName = FOREARMS[bone.name] || SHINS[bone.name];
      if (parentName && dirs[parentName]) {
        const raw = { x: d.x, y: d.y, z: depthFor(len, l, 0) };
        cueAnat = anatCue(bone.name, dirs[parentName], raw, front, !SHINS[bone.name]);
      }
      const mpDz = world && finite(world[LANDMARK[bone.a]]) && finite(world[LANDMARK[bone.b]]) ? (world[LANDMARK[bone.b]].z || 0) - (world[LANDMARK[bone.a]].z || 0) : 0;
      const r = decide(bone.name, l, len, mpDz, bone.cueSize, cueAnat);
      dirs[bone.name] = { x: d.x, y: d.y, z: -r.sign * r.z };
      set(bone.b, add(pa, dirs[bone.name]));
    });
    return out;
  }

  function hand(landmarks, world, cal, aspect, t, sideKey) {
    if (!world || !landmarks || !cal || !cal.len || world.length < 21 || landmarks.length < 21) return null;
    if (!world.every(finite)) return null;
    const measure = handMeasure(world, 1);
    const cueSize = sizeCue(measure, cal.size);
    const s = measure > EPS && cal.size > EPS ? cal.size / measure : 1;
    const out = world.slice();
    const dirs = {};
    HAND_SEGMENTS.forEach(([name, a, b]) => {
      const len = cal.len[name];
      const pa = out[a];
      const wa = world[a];
      const wb = world[b];
      if (!finite(pa) || !finite(wb) || !finite(wa)) return;
      const d = sub(wb, wa);
      const l = projected(wa, wb) * s;
      if (!(len > EPS)) {
        dirs[name] = d;
        return;
      }
      const r = decide((sideKey || "hand") + ":" + name, l, len, d.z, cueSize, null);
      dirs[name] = { x: d.x * s, y: d.y * s, z: -r.sign * r.z };
      out[b] = add(pa, dirs[name]);
    });
    return out;
  }

  function reset() {
    signs.clear();
    pending.clear();
  }

  return { body, hand, reset };
}
