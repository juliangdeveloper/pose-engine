import { LANDMARK, scalePointsAround } from "./landmarks.js";

export const FEATURES_VERSION = 5;
export const SEGMENT = Object.freeze({
  LEFT_UPPER_ARM: "leftUpperArm",
  LEFT_FOREARM: "leftForearm",
  RIGHT_UPPER_ARM: "rightUpperArm",
  RIGHT_FOREARM: "rightForearm",
  LEFT_THIGH: "leftThigh",
  LEFT_SHIN: "leftShin",
  RIGHT_THIGH: "rightThigh",
  RIGHT_SHIN: "rightShin",
  SHOULDER_LINE: "shoulderLine",
  HIP_LINE: "hipLine",
  TORSO: "torso",
  GRAVITY: "gravity",
  PALM_INDEX: "palmIndex",
  PALM_MIDDLE: "palmMiddle",
  PALM_RING: "palmRing",
  PALM_PINKY: "palmPinky",
  THUMB_PROXIMAL: "thumbProximal",
  THUMB_MIDDLE: "thumbMiddle",
  THUMB_DISTAL: "thumbDistal",
  INDEX_PROXIMAL: "indexProximal",
  INDEX_MIDDLE: "indexMiddle",
  INDEX_DISTAL: "indexDistal",
  MIDDLE_PROXIMAL: "middleProximal",
  MIDDLE_MIDDLE: "middleMiddle",
  MIDDLE_DISTAL: "middleDistal",
  RING_PROXIMAL: "ringProximal",
  RING_MIDDLE: "ringMiddle",
  RING_DISTAL: "ringDistal",
  PINKY_PROXIMAL: "pinkyProximal",
  PINKY_MIDDLE: "pinkyMiddle",
  PINKY_DISTAL: "pinkyDistal",
});
export const SEGMENT_NAMES = Object.freeze(Object.values(SEGMENT));
export const HAND_PREVIEW_COUNT = 21;
export const HAND_BONES = Object.freeze([
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 9], [9, 13], [13, 17],
]);
export const MATCH_TOLERANCE = Object.freeze({ rmsDeg: 60, minShared: 3, minSharedRatio: 0.5, minVisibility: 0.5 });
export const TPOSE_MAX_DEG = 28;
export const PREVIEW_JOINTS = Object.freeze([
  "nose", "left_shoulder", "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist",
  "left_hip", "right_hip", "left_knee", "right_knee", "left_ankle", "right_ankle",
]);

const LIMBS = Object.freeze([
  [SEGMENT.LEFT_UPPER_ARM, "left_shoulder", "left_elbow"],
  [SEGMENT.LEFT_FOREARM, "left_elbow", "left_wrist"],
  [SEGMENT.RIGHT_UPPER_ARM, "right_shoulder", "right_elbow"],
  [SEGMENT.RIGHT_FOREARM, "right_elbow", "right_wrist"],
  [SEGMENT.LEFT_THIGH, "left_hip", "left_knee"],
  [SEGMENT.LEFT_SHIN, "left_knee", "left_ankle"],
  [SEGMENT.RIGHT_THIGH, "right_hip", "right_knee"],
  [SEGMENT.RIGHT_SHIN, "right_knee", "right_ankle"],
]);
const TORSO = Object.freeze(["left_shoulder", "right_shoulder", "left_hip", "right_hip"]);
const TSEG_LIMBS = Object.freeze(LIMBS.filter(([name]) => name === SEGMENT.LEFT_UPPER_ARM || name === SEGMENT.LEFT_FOREARM || name === SEGMENT.RIGHT_UPPER_ARM || name === SEGMENT.RIGHT_FOREARM));
const LINES = Object.freeze([
  [SEGMENT.SHOULDER_LINE, "left_shoulder", "right_shoulder"],
  [SEGMENT.HIP_LINE, "left_hip", "right_hip"],
]);
export const HAND_SEGMENTS = Object.freeze([
  [SEGMENT.PALM_INDEX, 0, 5],
  [SEGMENT.PALM_MIDDLE, 0, 9],
  [SEGMENT.PALM_RING, 0, 13],
  [SEGMENT.PALM_PINKY, 0, 17],
  [SEGMENT.THUMB_PROXIMAL, 1, 2],
  [SEGMENT.THUMB_MIDDLE, 2, 3],
  [SEGMENT.THUMB_DISTAL, 3, 4],
  [SEGMENT.INDEX_PROXIMAL, 5, 6],
  [SEGMENT.INDEX_MIDDLE, 6, 7],
  [SEGMENT.INDEX_DISTAL, 7, 8],
  [SEGMENT.MIDDLE_PROXIMAL, 9, 10],
  [SEGMENT.MIDDLE_MIDDLE, 10, 11],
  [SEGMENT.MIDDLE_DISTAL, 11, 12],
  [SEGMENT.RING_PROXIMAL, 13, 14],
  [SEGMENT.RING_MIDDLE, 14, 15],
  [SEGMENT.RING_DISTAL, 15, 16],
  [SEGMENT.PINKY_PROXIMAL, 17, 18],
  [SEGMENT.PINKY_MIDDLE, 18, 19],
  [SEGMENT.PINKY_DISTAL, 19, 20],
]);
const HAND_WRIST = 0;
const HAND_INDEX_MCP = 5;
const HAND_MIDDLE_MCP = 9;
const HAND_PINKY_MCP = 17;
export const LIMB_SEGMENTS = Object.freeze(LIMBS.map(([name, a, b]) => Object.freeze([name, LANDMARK[a], LANDMARK[b]])));
const LEFT_OUT = Object.freeze([-1, 0, 0]);
const RIGHT_OUT = Object.freeze([1, 0, 0]);
const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
const ROUND = 1000;
const PREVIEW_PAD = 0.14;
const EPS = 1e-6;

function vis(p) {
  return p && typeof p.visibility === "number" ? p.visibility : 1;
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

function cross(a, b) {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function unit(a) {
  const n = Math.hypot(a.x, a.y, a.z);
  return n > EPS ? scale(a, 1 / n) : null;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
}

function finite(p) {
  return !!p && isFinite(p.x) && isFinite(p.y);
}

function round(v) {
  return Math.round(v * ROUND) / ROUND;
}

function hasWorld(world) {
  return !!world && TORSO.every((n) => finite(world[LANDMARK[n]]));
}

function vec(a) {
  return Array.isArray(a) && a.length === 3 && a.every(isFinite) ? unit({ x: a[0], y: a[1], z: a[2] }) : null;
}

export function isStaleFeatures(f) {
  if (!f || typeof f.v !== "number" || f.v < FEATURES_VERSION) return true;
  if (f.seg && !isHandFeature(f)) {
    if (!vec(f.gravity)) return true;
    if (!frameAxes(f.frm)) return true;
  }
  return false;
}

export function upgradeFeatures(f) {
  return f;
}

function gravityVector(g) {
  if (Array.isArray(g) && g.length === 3 && g.every(isFinite)) return unit({ x: g[0], y: g[1], z: g[2] });
  if (g && isFinite(g.x) && isFinite(g.y) && isFinite(g.z)) return unit({ x: g.x, y: g.y, z: g.z });
  return null;
}

function frameAxes(frm) {
  if (!Array.isArray(frm) || frm.length !== 3) return null;
  if (!frm.every((a) => Array.isArray(a) && a.length === 3 && a.every(isFinite))) return null;
  return frm.map((a) => unit({ x: a[0], y: a[1], z: a[2] }));
}

function alignRotation(from, to) {
  if (!from || !to) return null;
  const axis = cross(from, to);
  const s = Math.hypot(axis.x, axis.y, axis.z);
  const c = Math.max(-1, Math.min(1, dot(from, to)));
  if (s < EPS) return c > 0 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : null;
  const ax = scale(axis, 1 / s);
  const av = [ax.x, ax.y, ax.z];
  const k = [[0, -ax.z, ax.y], [ax.z, 0, -ax.x], [-ax.y, ax.x, 0]];
  const r = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    r[i][j] = (i === j ? 1 : 0) + s * k[i][j] + (1 - c) * (av[i] * av[j] - (i === j ? 1 : 0));
  }
  return r;
}

function applyRotation(r, v) {
  return [r[0][0] * v[0] + r[0][1] * v[1] + r[0][2] * v[2], r[1][0] * v[0] + r[1][1] * v[1] + r[1][2] * v[2], r[2][0] * v[0] + r[2][1] * v[1] + r[2][2] * v[2]];
}

function toCamera(axes, v) {
  return [
    axes[0].x * v[0] + axes[1].x * v[1] + axes[2].x * v[2],
    axes[0].y * v[0] + axes[1].y * v[1] + axes[2].y * v[2],
    axes[0].z * v[0] + axes[1].z * v[1] + axes[2].z * v[2],
  ];
}

function toLocalAxes(axes, v) {
  return [dot({ x: v[0], y: v[1], z: v[2] }, axes[0]), dot({ x: v[0], y: v[1], z: v[2] }, axes[1]), dot({ x: v[0], y: v[1], z: v[2] }, axes[2])];
}

export function rotateSavedToCurrent(saved, current) {
  if (!saved || !saved.seg || !current) return saved;
  const gSaved = gravityVector(saved.gravity);
  const gCurrent = gravityVector(current.gravity);
  const fSaved = frameAxes(saved.frm);
  const fCurrent = frameAxes(current.frm);
  if (!gSaved || !gCurrent || !fSaved || !fCurrent) return saved;
  const r = alignRotation(gSaved, gCurrent);
  if (!r) return saved;
  const seg = {};
  Object.keys(saved.seg).forEach((name) => {
    const v = saved.seg[name];
    if (name === SEGMENT.GRAVITY || !Array.isArray(v) || v.length !== 3) { seg[name] = v; return; }
    seg[name] = toLocalAxes(fCurrent, applyRotation(r, toCamera(fSaved, v)));
  });
  return { seg, vis: saved.vis, alt: saved.alt, gravity: saved.gravity, frm: saved.frm };
}

export function bodyFrame(points, chirality, gravityDown) {
  if (!points || !TORSO.every((n) => finite(points[LANDMARK[n]]))) return null;
  const p = (n) => Object.assign({ z: 0 }, points[LANDMARK[n]]);
  const midShoulder = scale(add(p("left_shoulder"), p("right_shoulder")), 0.5);
  const midHip = scale(add(p("left_hip"), p("right_hip")), 0.5);
  const across = unit(add(sub(p("right_shoulder"), p("left_shoulder")), sub(p("right_hip"), p("left_hip"))));
  if (!across) return null;
  const down = gravityVector(gravityDown);
  const up = down ? unit(scale(down, -1)) : unit(sub(midShoulder, midHip));
  if (!up) return null;
  const right = unit(sub(across, scale(up, dot(across, up))));
  if (!right) return null;
  const forward = cross(up, right);
  return { up, right, forward: chirality < 0 ? scale(forward, -1) : forward, gravity: !!down };
}

function local(frame, d) {
  return [dot(d, frame.right), dot(d, frame.up), dot(d, frame.forward)];
}

function normalizeToCalibration(points, cal) {
  const body = cal && cal.body;
  if (!body || !TORSO.every((n) => finite(points[LANDMARK[n]]))) return points;
  const P = (n) => points[LANDMARK[n]];
  const midHip = scale(add(P("left_hip"), P("right_hip")), 0.5);
  const shoulderNow = dist(P("left_shoulder"), P("right_shoulder"));
  const hipNow = dist(P("left_hip"), P("right_hip"));
  const scales = [];
  if (body.shoulderWidth > 0 && shoulderNow > EPS) scales.push(body.shoulderWidth / shoulderNow);
  if (body.hipWidth > 0 && hipNow > EPS) scales.push(body.hipWidth / hipNow);
  if (scales.length) {
    const f = scales.reduce((a, b) => a + b, 0) / scales.length;
    return f > 0 && isFinite(f) ? scalePointsAround(points, f, midHip) : points;
  }
  const torso = body.torso;
  if (!(torso > 0)) return points;
  const midShoulder = scale(add(P("left_shoulder"), P("right_shoulder")), 0.5);
  const current = dist(midShoulder, midHip);
  if (!(current > EPS)) return points;
  return scalePointsAround(points, torso / current, midHip);
}

function preview(landmarks, mirrored) {
  const pts = PREVIEW_JOINTS.map((n) => {
    const q = landmarks[LANDMARK[n]];
    if (!finite(q)) return null;
    return { x: mirrored ? 1 - q.x : q.x, y: q.y, v: vis(q) };
  });
  const seen = pts.filter(Boolean);
  if (!seen.length) return [];
  const xs = seen.map((q) => q.x);
  const ys = seen.map((q) => q.y);
  const xMin = Math.min.apply(null, xs), xMax = Math.max.apply(null, xs);
  const yMin = Math.min.apply(null, ys), yMax = Math.max.apply(null, ys);
  const box = (Math.max(xMax - xMin, yMax - yMin) || 1) * (1 + 2 * PREVIEW_PAD);
  const cx = (xMin + xMax) / 2;
  const cy = (yMin + yMax) / 2;
  return pts.map((q) => (q ? [round((q.x - cx) / box + 0.5), round((q.y - cy) / box + 0.5), round(q.v)] : null));
}

export function poseFeatures(landmarks, world, options) {
  if (!landmarks) return null;
  const metric = hasWorld(world);
  const cal = options && options.calibration;
  const points = metric ? (options && options.corrected ? world : normalizeToCalibration(world, cal)) : landmarks;
  const frame = bodyFrame(points, cal && cal.chirality, options && options.gravity);
  if (!frame) return null;
  const seg = {};
  const visOut = {};
  LIMBS.concat(LINES).forEach(([name, a, b]) => {
    const pa = points[LANDMARK[a]];
    const pb = points[LANDMARK[b]];
    if (!finite(pa) || !finite(pb)) return;
    const d = unit(sub(pb, pa));
    if (!d) return;
    seg[name] = local(frame, d);
    visOut[name] = Math.min(vis(landmarks[LANDMARK[a]]), vis(landmarks[LANDMARK[b]]));
  });
  if (frame.gravity) {
    const pa = points[LANDMARK.left_hip];
    const pb = points[LANDMARK.left_shoulder];
    const pc = points[LANDMARK.right_shoulder];
    const pd = points[LANDMARK.right_hip];
    const d = unit(sub(scale(add(pb, pc), 0.5), scale(add(pa, pd), 0.5)));
    if (d) {
      seg[SEGMENT.TORSO] = local(frame, d);
      visOut[SEGMENT.TORSO] = Math.min(vis(landmarks[LANDMARK.left_hip]), vis(landmarks[LANDMARK.right_hip]), vis(landmarks[LANDMARK.left_shoulder]), vis(landmarks[LANDMARK.right_shoulder]));
    }
  }
  const down = vec(options && options.gravity);
  if (down) {
    seg[SEGMENT.GRAVITY] = local(frame, down);
    visOut[SEGMENT.GRAVITY] = Math.min.apply(null, TORSO.map((n) => vis(landmarks[LANDMARK[n]])));
  }
  const tFrame = frame.gravity ? bodyFrame(points, cal && cal.chirality) : frame;
  const tseg = {};
  if (tFrame) {
    TSEG_LIMBS.forEach(([name, a, b]) => {
      const pa = points[LANDMARK[a]];
      const pb = points[LANDMARK[b]];
      if (!finite(pa) || !finite(pb)) return;
      const d = unit(sub(pb, pa));
      if (!d) return;
      tseg[name] = local(tFrame, d);
    });
  }
  const gravityNow = gravityVector(options && options.gravity);
  const frmNow = [[frame.right.x, frame.right.y, frame.right.z], [frame.up.x, frame.up.y, frame.up.z], [frame.forward.x, frame.forward.y, frame.forward.z]];
  return { v: FEATURES_VERSION, seg, vis: visOut, pts: preview(landmarks, !!(options && options.mirrored)), tseg, gravity: gravityNow ? [round(gravityNow.x), round(gravityNow.y), round(gravityNow.z)] : null, frm: frmNow.map((a) => a.map(round)) };
}

function handPreview(landmarks, mirrored) {
  const pts = landmarks.map((q) => {
    if (!finite(q)) return null;
    return { x: mirrored ? 1 - q.x : q.x, y: q.y, v: vis(q) };
  });
  const seen = pts.filter(Boolean);
  if (!seen.length) return [];
  const xs = seen.map((q) => q.x);
  const ys = seen.map((q) => q.y);
  const xMin = Math.min.apply(null, xs), xMax = Math.max.apply(null, xs);
  const yMin = Math.min.apply(null, ys), yMax = Math.max.apply(null, ys);
  const box = (Math.max(xMax - xMin, yMax - yMin) || 1) * (1 + 2 * PREVIEW_PAD);
  const cx = (xMin + xMax) / 2;
  const cy = (yMin + yMax) / 2;
  return pts.map((q) => (q ? [round((q.x - cx) / box + 0.5), round((q.y - cy) / box + 0.5), round(q.v)] : null));
}

function handFrame(points) {
  const wrist = points[HAND_WRIST];
  const middle = points[HAND_MIDDLE_MCP];
  const index = points[HAND_INDEX_MCP];
  const pinky = points[HAND_PINKY_MCP];
  if (!finite(wrist) || !finite(middle) || !finite(index) || !finite(pinky)) return null;
  const up = unit(sub(middle, wrist));
  if (!up) return null;
  let right = unit(sub(index, pinky));
  if (!right) return null;
  right = unit(sub(right, scale(up, dot(right, up))));
  if (!right) return null;
  return { up, right, forward: cross(up, right) };
}

export function handFeatures(landmarks, world, options) {
  if (!landmarks || landmarks.length < HAND_PREVIEW_COUNT) return null;
  const pts = world && world.length >= HAND_PREVIEW_COUNT ? world : landmarks;
  const frame = handFrame(pts);
  if (!frame) return null;
  const seg = {};
  const visOut = {};
  HAND_SEGMENTS.forEach(([name, a, b]) => {
    const pa = pts[a];
    const pb = pts[b];
    if (!finite(pa) || !finite(pb)) return;
    const d = unit(sub(pb, pa));
    if (!d) return;
    seg[name] = local(frame, d);
    visOut[name] = 1;
  });
  if (!Object.keys(seg).length) return null;
  return { v: FEATURES_VERSION, seg, vis: visOut, pts: handPreview(landmarks, !!(options && options.mirrored)) };
}

export function isHandFeature(f) {
  if (!f || !f.seg || typeof f.seg !== "object") return false;
  return HAND_SEGMENTS.some(([name]) => Array.isArray(f.seg[name]));
}

export function averageFeatures(list) {
  const items = (list || []).filter(Boolean);
  if (!items.length) return null;
  const seg = {};
  const visOut = {};
  SEGMENT_NAMES.forEach((name) => {
    let sx = 0, sy = 0, sz = 0, sv = 0, n = 0;
    items.forEach((f) => {
      const d = f.seg[name];
      if (!d) return;
      const w = Math.max(f.vis[name] || 0, EPS);
      sx += d[0] * w; sy += d[1] * w; sz += d[2] * w; sv += f.vis[name] || 0; n++;
    });
    if (!n) return;
    const u = unit({ x: sx, y: sy, z: sz });
    if (!u) return;
    seg[name] = [round(u.x), round(u.y), round(u.z)];
    visOut[name] = round(sv / n);
  });
  const gMean = { x: 0, y: 0, z: 0 };
  let gN = 0;
  items.forEach((f) => {
    const g = gravityVector(f.gravity);
    if (g) { gMean.x += g.x; gMean.y += g.y; gMean.z += g.z; gN++; }
  });
  const gAvg = gN ? unit(gMean) : null;
  let frmAvg = null;
  const axesMean = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];
  let fN = 0;
  items.forEach((f) => {
    const axes = frameAxes(f.frm);
    if (axes) { for (let i = 0; i < 3; i++) { axesMean[i].x += axes[i].x; axesMean[i].y += axes[i].y; axesMean[i].z += axes[i].z; } fN++; }
  });
  if (fN) {
    const upA = unit(axesMean[1]);
    const rightA = upA ? unit(sub(axesMean[0], scale(upA, dot(axesMean[0], upA)))) : null;
    if (upA && rightA) {
      const fwdA = cross(upA, rightA);
      frmAvg = [[rightA.x, rightA.y, rightA.z], [upA.x, upA.y, upA.z], [fwdA.x, fwdA.y, fwdA.z]].map((a) => a.map(round));
    }
  }
  return { v: FEATURES_VERSION, seg, vis: visOut, pts: items[items.length - 1].pts || [], gravity: gAvg ? [round(gAvg.x), round(gAvg.y), round(gAvg.z)] : null, frm: frmAvg };
}

function usableSegment(f, name, minVis) {
  const d = f && f.seg && f.seg[name];
  return Array.isArray(d) && d.length === 3 && (f.vis && typeof f.vis[name] === "number" ? f.vis[name] : 1) >= minVis;
}

function swapSide(name) {
  return /^left/.test(name) ? name.replace(/^left/, "right") : /^right/.test(name) ? name.replace(/^right/, "left") : name;
}

function mirrorSegment(name, d) {
  if (!Array.isArray(d) || d.length !== 3) return d;
  if (name === SEGMENT.SHOULDER_LINE || name === SEGMENT.HIP_LINE) return [d[0], -d[1], -d[2]];
  return [-d[0], d[1], d[2]];
}

function mirrorTarget(target) {
  const seg = {};
  Object.keys(target.seg || {}).forEach((name) => {
    seg[swapSide(name)] = mirrorSegment(name, target.seg[name]);
  });
  return { seg, vis: swapVis(target.vis) };
}

function swapVis(vis) {
  if (!vis) return vis;
  const out = {};
  Object.keys(vis).forEach((name) => { out[swapSide(name)] = vis[name]; });
  return out;
}

function compareTerms(current, target, tol) {
  if (!current || !target || !target.seg) return null;
  let sum = 0, weight = 0, shared = 0, wanted = 0;
  SEGMENT_NAMES.forEach((name) => {
    const currentOk = usableSegment(current, name, tol.minVisibility);
    const paired = name === SEGMENT.GRAVITY || name === SEGMENT.TORSO;
    if (paired && (!currentOk || !usableSegment(target, name, tol.minVisibility))) return;
    if (!usableSegment(target, name, tol.minVisibility)) return;
    wanted++;
    if (!currentOk) return;
    const a = current.seg[name];
    const b = target.seg[name];
    const c = Math.min(1, Math.max(-1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / ((Math.hypot(a[0], a[1], a[2]) * Math.hypot(b[0], b[1], b[2])) || 1)));
    const angle = Math.acos(c) * RAD_TO_DEG;
    const w = Math.min(current.vis[name], target.vis ? target.vis[name] : 1);
    sum += w * angle * angle;
    weight += w;
    shared++;
  });
  if (shared < Math.min(tol.minShared, wanted) || shared < tol.minSharedRatio * wanted || weight <= 0) return null;
  const error = Math.sqrt(sum / weight);
  return { proximity: Math.max(0, 1 - error / tol.rmsDeg), error, shared };
}

export function compareFeatures(current, target, tolerance) {
  const tol = Object.assign({}, MATCH_TOLERANCE, tolerance);
  if (!current || !target || !target.seg) return null;
  const aligned = rotateSavedToCurrent(target, current);
  const direct = compareTerms(current, aligned, tol);
  if (!target.alt) return direct;
  const mirrored = compareTerms(current, mirrorTarget(aligned), tol);
  if (!direct) return mirrored;
  if (!mirrored) return direct;
  return direct.proximity >= mirrored.proximity ? direct : mirrored;
}

function along(f, name, dir, minCos, minVis) {
  if (!usableSegment(f, name, minVis)) return false;
  const d = f.seg[name];
  const a = Math.hypot(d[0], d[1]);
  const b = Math.hypot(dir[0], dir[1]) || 1;
  return a > EPS && (d[0] * dir[0] + d[1] * dir[1]) / (a * b) >= minCos;
}

export function reconstructPose(pose, world, landmarks, cal, gravity, aspect) {
  if (!pose || !pose.seg || !world || !cal || !cal.len || !cal.body) return null;
  const frame = bodyFrame(world, cal.chirality, gravity);
  if (!frame) return null;
  const currentForRotation = { gravity, frm: [[frame.right.x, frame.right.y, frame.right.z], [frame.up.x, frame.up.y, frame.up.z], [frame.forward.x, frame.forward.y, frame.forward.z]] };
  const seg = rotateSavedToCurrent(pose, currentForRotation).seg;
  const vecOf = (name) => {
    const d = seg[name];
    return Array.isArray(d) && d.length === 3 && d.every(isFinite) ? { x: d[0], y: d[1], z: d[2] } : null;
  };
  const lenOf = (name) => (cal.len[name] > 0 ? cal.len[name] : 0);
  const hipW = cal.body.hipWidth > 0 ? cal.body.hipWidth : 0;
  const shoulderW = cal.body.shoulderWidth > 0 ? cal.body.shoulderWidth : 0;
  const hipDir = vecOf(SEGMENT.HIP_LINE) || { x: 1, y: 0, z: 0 };
  const shoulderDir = vecOf(SEGMENT.SHOULDER_LINE) || { x: 1, y: 0, z: 0 };
  const torsoDir = vecOf(SEGMENT.TORSO) || { x: 0, y: 1, z: 0 };
  const P = {};
  P.nose = null;
  P.left_hip = scale(hipDir, -hipW / 2);
  P.right_hip = scale(hipDir, hipW / 2);
  P.left_shoulder = add(torsoDir, scale(shoulderDir, -shoulderW / 2));
  P.right_shoulder = add(torsoDir, scale(shoulderDir, shoulderW / 2));
  const limb = (base, dirName, lenName) => {
    const d = vecOf(dirName);
    const L = lenOf(lenName);
    if (!P[base] || !d || !(L > 0)) return null;
    return add(P[base], scale(d, L));
  };
  P.left_elbow = limb("left_shoulder", SEGMENT.LEFT_UPPER_ARM, "leftUpperArm");
  P.left_wrist = P.left_elbow ? limb("left_elbow", SEGMENT.LEFT_FOREARM, "leftForearm") : null;
  P.right_elbow = limb("right_shoulder", SEGMENT.RIGHT_UPPER_ARM, "rightUpperArm");
  P.right_wrist = P.right_elbow ? limb("right_elbow", SEGMENT.RIGHT_FOREARM, "rightForearm") : null;
  P.left_knee = limb("left_hip", SEGMENT.LEFT_THIGH, "leftThigh");
  P.left_ankle = P.left_knee ? limb("left_knee", SEGMENT.LEFT_SHIN, "leftShin") : null;
  P.right_knee = limb("right_hip", SEGMENT.RIGHT_THIGH, "rightThigh");
  P.right_ankle = P.right_knee ? limb("right_knee", SEGMENT.RIGHT_SHIN, "rightShin") : null;
  const live = (n) => (world[LANDMARK[n]] && finite(world[LANDMARK[n]]) ? world[LANDMARK[n]] : null);
  const ls = live("left_shoulder");
  const rs = live("right_shoulder");
  const lh = live("left_hip");
  const rh = live("right_hip");
  const nose = live("nose");
  let torsoNow = 0;
  if (ls && rs && lh && rh) torsoNow = dist(scale(add(ls, rs), 0.5), scale(add(lh, rh), 0.5));
  if (ls && rs && (lh || rh) && nose && torsoNow > EPS) {
    const midShoulder = scale(add(ls, rs), 0.5);
    const off = sub(nose, midShoulder);
    const q = [dot(off, frame.right) / torsoNow, dot(off, frame.up) / torsoNow, dot(off, frame.forward) / torsoNow];
    P.nose = { x: torsoDir.x + q[0], y: torsoDir.y + q[1], z: torsoDir.z + q[2] };
  }
  const aspectK = aspect && aspect > 0 ? aspect : 1;
  const scales = [];
  if (cal.body.shoulderWidth > 0 && landmarks) {
    const la = landmarks[LANDMARK.left_shoulder];
    const lb = landmarks[LANDMARK.right_shoulder];
    if (finite(la) && finite(lb)) {
      const i = Math.hypot((la.x - lb.x) * aspectK, la.y - lb.y);
      if (i > EPS) scales.push(i / cal.body.shoulderWidth);
    }
  }
  if (cal.body.hipWidth > 0 && landmarks) {
    const la = landmarks[LANDMARK.left_hip];
    const lb = landmarks[LANDMARK.right_hip];
    if (finite(la) && finite(lb)) {
      const i = Math.hypot((la.x - lb.x) * aspectK, la.y - lb.y);
      if (i > EPS) scales.push(i / cal.body.hipWidth);
    }
  }
  if (!scales.length) return null;
  const s = scales.reduce((a, b) => a + b, 0) / scales.length;
  const hipA = landmarks && landmarks[LANDMARK.left_hip];
  const hipB = landmarks && landmarks[LANDMARK.right_hip];
  if (!finite(hipA) || !finite(hipB)) return null;
  const ox = (hipA.x + hipB.x) / 2;
  const oy = (hipA.y + hipB.y) / 2;
  return PREVIEW_JOINTS.map((name) => {
    const v = P[name];
    if (!v) return null;
    const d = add(add(scale(frame.right, v.x), scale(frame.up, v.y)), scale(frame.forward, v.z));
    return { x: ox + (d.x * s) / aspectK, y: oy + d.y * s };
  });
}

export function isTPose(f, maxDeg) {
  if (!f) return false;
  const minCos = Math.cos((maxDeg || TPOSE_MAX_DEG) * DEG_TO_RAD);
  const minVis = MATCH_TOLERANCE.minVisibility;
  const s = f.tseg || f.seg;
  const g = { seg: s, vis: f.vis };
  return along(g, SEGMENT.LEFT_UPPER_ARM, LEFT_OUT, minCos, minVis) && along(g, SEGMENT.LEFT_FOREARM, LEFT_OUT, minCos, minVis)
    && along(g, SEGMENT.RIGHT_UPPER_ARM, RIGHT_OUT, minCos, minVis) && along(g, SEGMENT.RIGHT_FOREARM, RIGHT_OUT, minCos, minVis);
}
