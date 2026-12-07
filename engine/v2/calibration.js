import { LANDMARK } from "./landmarks.js";
import { bodyFrame, isTPose, LIMB_SEGMENTS, MATCH_TOLERANCE } from "./features.js";
import { poseHandMeasure, footMeasure, computeHandCalibration, validHandCalibration, fingerExtension, HAND_CALIBRATION_DEFAULTS } from "./zcorrect.js";

export const CALIBRATION_VERSION = 4;
export const CALIBRATION_STATE = Object.freeze({ IDLE: "idle", WAITING: "waiting", HOLDING: "holding" });
export const CALIBRATION_RESULT = Object.freeze({ CALIBRATED: "calibrated" });
export const CALIBRATION_DEFAULTS = Object.freeze({ holdMs: 1500, maxMotion: 0.11, minNoseDepth: 0.02, anchorMs: 300 });
export const BODY_PART = Object.freeze({ LEFT_ARM: "leftArm", RIGHT_ARM: "rightArm", LEFT_LEG: "leftLeg", RIGHT_LEG: "rightLeg" });
export const HAND_MISSING = Object.freeze({ HAND: "hand", OPEN: "open", NEAR: "near" });
export const VIDEO_FALLBACK_MIN_VIS = 0.25;
export const VIDEO_FALLBACK_TAIL = 60;
export const VIDEO_CAL_MAX = 300;

const PART_SEGMENTS = Object.freeze({
  [BODY_PART.LEFT_ARM]: ["leftUpperArm", "leftForearm"],
  [BODY_PART.RIGHT_ARM]: ["rightUpperArm", "rightForearm"],
  [BODY_PART.LEFT_LEG]: ["leftThigh", "leftShin"],
  [BODY_PART.RIGHT_LEG]: ["rightThigh", "rightShin"],
});
const SHOULDERS = [LANDMARK.left_shoulder, LANDMARK.right_shoulder];
const HIPS = [LANDMARK.left_hip, LANDMARK.right_hip];
const FULL_BODY = SHOULDERS.concat(HIPS, [LANDMARK.left_elbow, LANDMARK.right_elbow, LANDMARK.left_wrist, LANDMARK.right_wrist, LANDMARK.left_knee, LANDMARK.right_knee, LANDMARK.left_ankle, LANDMARK.right_ankle]);
const HAND_JOINTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const ROUND = 1000;
const EPS = 1e-6;

function round(v) {
  return Math.round(v * ROUND) / ROUND;
}

function pointDist(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0), (a.z || 0) - (b.z || 0));
}

function finite(p) {
  return !!p && isFinite(p.x) && isFinite(p.y);
}

function mid(points, ids) {
  const a = points[ids[0]];
  const b = points[ids[1]];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z || 0) + (b.z || 0)) / 2 };
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: (a.z || 0) - (b.z || 0) };
}

function unit(a) {
  const n = Math.hypot(a.x, a.y, a.z || 0);
  return n > EPS ? { x: a.x / n, y: a.y / n, z: (a.z || 0) / n } : null;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
}

function imgDist(a, b, aspect) {
  return Math.hypot((a.x - b.x) * (aspect || 1), a.y - b.y);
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

export function missingParts(features, minVis) {
  const v = typeof minVis === "number" ? minVis : MATCH_TOLERANCE.minVisibility;
  if (!features) return Object.values(BODY_PART);
  return Object.keys(PART_SEGMENTS).filter((part) => PART_SEGMENTS[part].some((name) => !features.seg[name] || !(features.vis[name] >= v)));
}

export function computeCalibration(samples, options) {
  const o = Object.assign({}, CALIBRATION_DEFAULTS, options);
  const minVis = typeof o.minVis === "number" ? o.minVis : MATCH_TOLERANCE.minVisibility;
  const aspect = typeof o.aspect === "number" && o.aspect > 0 ? o.aspect : 1;
  const frames = (samples || []).filter((s) => s && s.world && s.landmarks && SHOULDERS.concat(HIPS).every((i) => finite(s.world[i])));
  if (!frames.length) return null;
  let dx = 0, dy = 0, dz = 0, nose = 0, noseN = 0;
  frames.forEach((s) => {
    const ms = mid(s.world, SHOULDERS);
    const mh = mid(s.world, HIPS);
    const parts = [sub(mh, ms)];
    const ankles = [s.world[LANDMARK.left_ankle], s.world[LANDMARK.right_ankle]].filter(finite);
    if (ankles.length) {
      parts.push(sub({ x: ankles.reduce((a, p) => a + p.x, 0) / ankles.length, y: ankles.reduce((a, p) => a + p.y, 0) / ankles.length, z: ankles.reduce((a, p) => a + (p.z || 0), 0) / ankles.length }, mh));
    }
    parts.forEach((v) => {
      const u = unit(v);
      if (u) { dx += u.x; dy += u.y; dz += u.z; }
    });
    const n = s.world[LANDMARK.nose];
    if (finite(n) && (s.landmarks[LANDMARK.nose].visibility === undefined || s.landmarks[LANDMARK.nose].visibility >= minVis)) {
      const m = mid(s.world, SHOULDERS);
      const frame = bodyFrame(s.world);
      if (frame) nose += (n.x - m.x) * frame.forward.x + (n.y - m.y) * frame.forward.y + ((n.z || 0) - m.z) * frame.forward.z;
      noseN++;
    }
  });
  const dn = Math.hypot(dx, dy, dz);
  if (!dn) return null;
  const noseDepth = noseN ? nose / noseN : 0;
  const torsoOf = (s) => imgDist(mid(s.landmarks, SHOULDERS), mid(s.landmarks, HIPS), aspect);
  const torsoWorldOf = (s) => pointDist(mid(s.world, SHOULDERS), mid(s.world, HIPS));
  const torsoSamples = frames.map(torsoWorldOf).filter((x) => x > EPS);
  if (!torsoSamples.length) return null;
  const len = {};
  const vis = {};
  LIMB_SEGMENTS.forEach(([name, a, b]) => {
    const seen = frames.filter((s) => Math.min(s.landmarks[a].visibility ?? 1, s.landmarks[b].visibility ?? 1) >= minVis && finite(s.world[a]) && finite(s.world[b]));
    vis[name] = round(seen.length / frames.length);
    if (seen.length * 2 >= frames.length) {
      const ratios = seen.map((s) => {
        const t2 = torsoWorldOf(s);
        return t2 > EPS ? pointDist(s.world[a], s.world[b]) / t2 : NaN;
      }).filter(isFinite);
      if (ratios.length) len[name] = round(highPercentile(ratios, 0.95));
    }
  });
  const PAIRS = Object.freeze({ leftUpperArm: "rightUpperArm", rightUpperArm: "leftUpperArm", leftForearm: "rightForearm", rightForearm: "leftForearm", leftThigh: "rightThigh", rightThigh: "leftThigh", leftShin: "rightShin", rightShin: "leftShin" });
  Object.keys(PAIRS).forEach((name) => {
    if (!(name in len) && len[PAIRS[name]]) len[name] = len[PAIRS[name]];
  });
  const ratioOf = (list) => {
    const ratios = list.map((x) => (x.t > EPS ? x.v / x.t : NaN)).filter(isFinite);
    return ratios.length ? round(median(ratios)) : 0;
  };
  const shoulderWidth = ratioOf(frames.map((s) => ({ v: pointDist(s.world[SHOULDERS[0]], s.world[SHOULDERS[1]]), t: torsoWorldOf(s) })));
  const hipWidth = ratioOf(frames.map((s) => ({ v: pointDist(s.world[HIPS[0]], s.world[HIPS[1]]), t: torsoWorldOf(s) })));
  const body = { shoulderWidth, hipWidth, torso: 1 };
  const measureScale = (s) => {
    const t2 = torsoWorldOf(s);
    return t2 > EPS ? 1 / t2 : 0;
  };
  const handSize = {};
  const footSize = {};
  ["left", "right"].forEach((side) => {
    const hs = frames.map((s) => {
      const k = measureScale(s);
      const m = poseHandMeasure(s.world, side, 1);
      return k > 0 && m > 0 ? m * k : NaN;
    }).filter(isFinite);
    const fs = frames.map((s) => {
      const k = measureScale(s);
      const m = footMeasure(s.world, side, 1);
      return k > 0 && m > 0 ? m * k : NaN;
    }).filter(isFinite);
    const h = median(hs);
    const f = median(fs);
    if (isFinite(h)) handSize[side] = round(h);
    if (isFinite(f)) footSize[side] = round(f);
  });
  let gx = 0, gy = 0, gz = 0, gN = 0;
  frames.forEach((s) => {
    const gv = s.gravity;
    if (Array.isArray(gv) && gv.length === 3 && gv.every(isFinite)) {
      const n = Math.hypot(gv[0], gv[1], gv[2]);
      if (n > EPS) { gx += gv[0] / n; gy += gv[1] / n; gz += gv[2] / n; gN++; }
    }
  });
  const gn = Math.hypot(gx, gy, gz);
  const sensorDown = gN && gn > EPS ? [round(gx / gn), round(gy / gn), round(gz / gn)] : null;
  return {
    v: CALIBRATION_VERSION,
    down: sensorDown || [round(dx / dn), round(dy / dn), round(dz / dn)],
    chirality: noseDepth < -o.minNoseDepth ? -1 : 1,
    len,
    vis,
    body,
    handSize,
    footSize,
    missing: Object.keys(PART_SEGMENTS).filter((part) => PART_SEGMENTS[part].some((name) => !(name in len))),
  };
}

export function videoFallbackCalibration(frames, aspect) {
  const list = Array.isArray(frames) ? frames : [];
  let end = -1;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!s || !s.landmarks || !s.world) continue;
    if (FULL_BODY.every((j) => finite(s.world[j]) && (s.landmarks[j].visibility === undefined || s.landmarks[j].visibility >= VIDEO_FALLBACK_MIN_VIS))) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const want = end + 1 + VIDEO_FALLBACK_TAIL;
  if (list.length < want && list.length < VIDEO_CAL_MAX) return null;
  return computeCalibration(list.slice(0, Math.min(list.length, want)), { aspect, minVis: VIDEO_FALLBACK_MIN_VIS });
}

export function validCalibration(c) {
  return !!c && c.v === CALIBRATION_VERSION && Array.isArray(c.down) && c.down.length === 3 && c.down.every(isFinite)
    && (c.chirality === 1 || c.chirality === -1) && !!c.len && typeof c.len === "object";
}

export function createCalibrationFlow(options) {
  const o = Object.assign({}, CALIBRATION_DEFAULTS, options);
  let state = CALIBRATION_STATE.IDLE;
  let heldSince = 0;
  let samples = [];
  let anchor = null;
  let anchorSamples = [];
  let missing = [];

  function snapshot(t) {
    const progress = state === CALIBRATION_STATE.HOLDING ? Math.min(1, (t - heldSince) / o.holdMs) : 0;
    return { state, progress, missing: missing.slice() };
  }

  function setAnchor() {
    anchor = anchorSamples.length ? {
      x: median(anchorSamples.map((p) => p.x)),
      y: median(anchorSamples.map((p) => p.y)),
      z: median(anchorSamples.map((p) => p.z)),
    } : null;
  }

  function start() {
    state = CALIBRATION_STATE.WAITING;
    samples = [];
    anchor = null;
    anchorSamples = [];
    missing = [];
  }

  function cancel() {
    state = CALIBRATION_STATE.IDLE;
    samples = [];
    anchor = null;
    anchorSamples = [];
    missing = [];
  }

  function moved(world) {
    if (!anchor || !world) return false;
    const m = mid(world, SHOULDERS);
    const torso = dist(mid(world, SHOULDERS), mid(world, HIPS));
    if (!(torso > 0)) return false;
    return Math.hypot(m.x - anchor.x, m.y - anchor.y) / torso > o.maxMotion;
  }

  function update(features, landmarks, world, t, frameOptions) {
    if (state === CALIBRATION_STATE.IDLE) return { snapshot: snapshot(t), result: null };
    missing = features ? missingParts(features) : [];
    const tpose = isTPose(features) && !!world && SHOULDERS.concat(HIPS).every((i) => finite(world[i]));
    let result = null;
    if (state === CALIBRATION_STATE.WAITING) {
      if (tpose) { state = CALIBRATION_STATE.HOLDING; heldSince = t; samples = []; anchor = null; anchorSamples = []; }
    } else if (state === CALIBRATION_STATE.HOLDING) {
      const settling = t - heldSince <= o.anchorMs || !anchorSamples.length;
      if (!tpose || (!settling && moved(world))) { state = CALIBRATION_STATE.WAITING; samples = []; anchor = null; anchorSamples = []; }
    }
    if (state === CALIBRATION_STATE.HOLDING) {
      samples.push({ landmarks, world, gravity: (frameOptions && frameOptions.gravity) || null });
      if (t - heldSince <= o.anchorMs || !anchorSamples.length) {
        anchorSamples.push(mid(world, SHOULDERS));
        setAnchor();
      }
      if (t - heldSince >= o.holdMs) {
        if (missing.length) {
          state = CALIBRATION_STATE.WAITING;
          samples = [];
          anchor = null;
          anchorSamples = [];
        } else {
          const calibration = computeCalibration(samples, Object.assign({}, o, frameOptions || {}));
          if (calibration) {
            result = { type: CALIBRATION_RESULT.CALIBRATED, calibration };
            state = CALIBRATION_STATE.IDLE;
            samples = [];
            anchor = null;
            anchorSamples = [];
          } else {
            state = CALIBRATION_STATE.WAITING;
            samples = [];
          }
        }
      }
    }
    return { snapshot: snapshot(t), result };
  }

  return { start, cancel, update, state: () => state, active: () => state !== CALIBRATION_STATE.IDLE };
}

export function createHandCalibrationFlow(options) {
  const o = Object.assign({}, HAND_CALIBRATION_DEFAULTS, options);
  let state = CALIBRATION_STATE.IDLE;
  let heldSince = 0;
  let samples = [];
  let anchor = null;
  let missing = [];

  function snapshot(t) {
    const progress = state === CALIBRATION_STATE.HOLDING ? Math.min(1, (t - heldSince) / o.holdMs) : 0;
    return { state, progress, missing: missing.slice() };
  }

  function start() {
    state = CALIBRATION_STATE.WAITING;
    samples = [];
    anchor = null;
    missing = [];
  }

  function cancel() {
    state = CALIBRATION_STATE.IDLE;
    samples = [];
    anchor = null;
    missing = [];
  }

  function ready(landmarks, world, near) {
    missing = [];
    if (!near) missing.push(HAND_MISSING.NEAR);
    if (!world || !landmarks || world.length < 21 || landmarks.length < 21 || !world.every(finite)) {
      missing.push(HAND_MISSING.HAND);
      return false;
    }
    const low = HAND_JOINTS.some((i) => landmarks[i].visibility !== undefined && landmarks[i].visibility < o.minVisibility);
    if (low) {
      missing.push(HAND_MISSING.HAND);
      return false;
    }
    const ext = fingerExtension(world);
    if (ext.length < 5 || ext.some((v) => v < o.minExtension)) {
      missing.push(HAND_MISSING.OPEN);
      return false;
    }
    return missing.length === 0;
  }

  function moved(world) {
    if (!anchor || !world) return false;
    const w = world[0];
    if (!finite(w)) return false;
    return dist(w, anchor) > o.maxMotion;
  }

  function update(landmarks, world, near, t) {
    if (state === CALIBRATION_STATE.IDLE) return { snapshot: snapshot(t), result: null };
    const ok = ready(landmarks, world, near);
    let result = null;
    if (state === CALIBRATION_STATE.WAITING) {
      if (ok) { state = CALIBRATION_STATE.HOLDING; heldSince = t; samples = []; anchor = world[0]; }
    } else if (state === CALIBRATION_STATE.HOLDING) {
      if (!ok || moved(world)) { state = CALIBRATION_STATE.WAITING; samples = []; anchor = null; }
    }
    if (state === CALIBRATION_STATE.HOLDING) {
      samples.push({ landmarks, world });
      if (t - heldSince >= o.holdMs) {
        const calibration = computeHandCalibration(samples, o);
        if (calibration) {
          result = { type: CALIBRATION_RESULT.CALIBRATED, calibration };
          state = CALIBRATION_STATE.IDLE;
        } else {
          state = CALIBRATION_STATE.WAITING;
        }
        samples = [];
        anchor = null;
      }
    }
    return { snapshot: snapshot(t), result };
  }

  return { start, cancel, update, state: () => state, active: () => state !== CALIBRATION_STATE.IDLE };
}

export { computeHandCalibration, validHandCalibration };
