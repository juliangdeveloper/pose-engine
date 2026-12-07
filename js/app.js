import { createPoseEngine, SOURCE, STATUS, FACING, LENS, CAPTURE_STATE, CAPTURE_RESULT, CALIBRATION_RESULT, PREVIEW_JOINTS, HAND_PREVIEW_COUNT, HAND_BONES, POSE_EVENT, gradeFor, normalizeSequence, validCalibration, validHandCalibration, isStaleFeatures } from "../engine/v2/index.js?v=0.16.0";
import { createPoseOverlay } from "../engine/v2/overlay-ui.js?v=0.16.0";
import { mountCapture } from "../engine/v2/capture-ui.js?v=0.16.0";
import { mountLibrary } from "../engine/v2/library-ui.js?v=0.16.0";
import { mountHands } from "../engine/v2/hands-ui.js?v=0.16.0";
import { mountSessions } from "./sessions-ui.js";
import { loadSessions, saveSessions, startSession, sessionEntry, sessionDurationMs, formatClock, formatDateTime, formatDuration } from "./sessions.js";
import {
  APP_ID, APP_VERSION, CAMERA_KEY, LENS_KEY, CALIBRATION_KEY, HAND_CALIBRATION_KEY, DETAIL_KEY, DETAIL_ON, DETAIL_OFF, CALIBRATION_MAX, STATS_KEY, STAT, STATS, MAX_DPR, PERCENT, COLOR, TEXT,
  NAME_MAX, DESCRIPTION_MAX,
} from "./config.js";
import { loadLibrary, saveLibrary, exportLibrary, parseImport, mergeLibrary, newId, nextName, playable, resetLibrary } from "./library.js";
import { metaUpdate, metaRead, crearEscritor, metaDeclararProyecto } from "./meta.js";

const MIN_VIDEO_INPUTS = 2;
const VIDEO_INPUT = "videoinput";
const ZOOM_LABEL = Object.freeze({ WIDE: "0.5×", NORMAL: "1×" });
const THUMB_PX = 44;
const PREVIEW_PX = 132;
const THUMB_BONES = Object.freeze([
  ["left_shoulder", "right_shoulder"], ["left_hip", "right_hip"], ["left_shoulder", "left_hip"], ["right_shoulder", "right_hip"],
  ["left_shoulder", "left_elbow"], ["left_elbow", "left_wrist"], ["right_shoulder", "right_elbow"], ["right_elbow", "right_wrist"],
  ["left_hip", "left_knee"], ["left_knee", "left_ankle"], ["right_hip", "right_knee"], ["right_knee", "right_ankle"],
].map(([a, b]) => [PREVIEW_JOINTS.indexOf(a), PREVIEW_JOINTS.indexOf(b)]));
const NOSE_INDEX = PREVIEW_JOINTS.indexOf("nose");
const HEAD_RADIUS_RATIO = 0.06;

const $ = (id) => document.getElementById(id);
const video = $("video");
const canvas = $("overlay");
const stage = $("stage");
const ui = {
  counter: $("counter"), counterLabel: $("counter-label"), counterValue: $("counter-value"), counterSub: $("counter-sub"),
  poseName: $("pose-name"), posePct: $("pose-pct"), poseBlockBody: $("pose-block-body"), poseBlockHand: $("pose-block-hand"), poseTagBody: $("pose-tag-body"), poseTagHand: $("pose-tag-hand"), poseHand: $("pose-hand"), poseHandPct: $("pose-hand-pct"), meter: $("meter-fill"), meterHand: $("meter-hand-fill"), seq: $("seq"), hint: $("hint"),
  msg: $("stage-msg"), msgText: $("stage-text"), msgHint: $("stage-hint"), camera: $("btn-camera"), capture: $("btn-capture"),
  flip: $("btn-flip"), zoom: $("btn-zoom"), zoomLabel: $("zoom-label"), reset: $("btn-reset"), moveAlert: $("move-alert"), moveAlertName: $("move-alert-name"), moveAlertGrade: $("move-alert-grade"),
  posesBtn: $("btn-poses"), gesturesBtn: $("btn-gestures"), movesBtn: $("btn-moves"), sessionsBtn: $("btn-sessions"), posesCount: $("poses-count"), gesturesCount: $("gestures-count"), movesCount: $("moves-count"), sessionsCount: $("sessions-count"), sessionRecord: $("btn-record"),
  calibrate: $("btn-calibrate"), calibrateHand: $("btn-calibrate-hand"), videoBtn: $("btn-video"), videoFile: $("video-file"),
  videoBar: $("video-bar"), videoPlay: $("btn-play"), videoTrack: $("video-track"), videoProgress: $("video-progress"), videoMarkers: $("video-markers"), videoTime: $("video-time"), videoInfo: $("video-info"),
  stageHud: $("stage-hud"), stageReps: $("stage-reps-value"), stageRepsLabel: $("stage-reps-label"), stageTrack: $("stage-track-fill"),
  stageAlert: $("stage-alert"), stageFlash: $("stage-flash"), detail: $("btn-detail"), proxList: $("prox-list"),
};

function readKey(key, allowed, fallback) {
  try {
    const saved = localStorage.getItem(key);
    if (allowed.indexOf(saved) !== -1) return saved;
  } catch (e) {
    return fallback;
  }
  return fallback;
}

function writeKey(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    return false;
  }
}

let library = loadLibrary();
let detailOn = readKey(DETAIL_KEY, [DETAIL_ON, DETAIL_OFF], DETAIL_OFF) === DETAIL_ON;
const engine = createPoseEngine({
  video,
  facingMode: readKey(CAMERA_KEY, [FACING.USER, FACING.ENVIRONMENT], FACING.USER),
  lens: readKey(LENS_KEY, [LENS.WIDE, LENS.NORMAL], LENS.NORMAL),
});
let running = false;
let source = null;
let lastFrame = null;
let busy = false;
let lastRep = null;
let focusId = null;
let capturedNote = null;
let calibrationNote = null;
let pendingCapture = false;
let handCalSnapshot = null;
const videoState = { url: null, analyzing: false, analyzed: false, markers: [] };
let moveAlertTimer = 0;
let flashTimer = 0;
let modelRaf = 0;
const prevSteps = {};
const prevCounts = {};
let proxCache = [];

function poseById(id) {
  return library.poses.find((p) => p.id === id) || null;
}

function poseName(id) {
  const p = poseById(id);
  return p ? p.name : "";
}

function ghostTarget(frame) {
  if (!frame || engine.calibrating()) return null;
  const move = frame.movements && frame.movements[focusId];
  if (move && move.sequence && move.sequence.length) {
    const idx = move.step >= 0 ? (move.step + 1) % move.sequence.length : 0;
    return move.sequence[idx];
  }
  if (frame.bodyActive && frame.bodyActive.id) return frame.bodyActive.id;
  if (frame.bodyBest && frame.bodyBest.id) return frame.bodyBest.id;
  if (frame.active && frame.active.id) return frame.active.id;
  if (frame.best && frame.best.id) return frame.best.id;
  return null;
}

const overlay = createPoseOverlay({
  canvas,
  stage,
  video,
  alertEl: ui.stageAlert,
  getPoseById: poseById,
  getTargetPoseId: ghostTarget,
  getCalibration: () => engine.getCalibration(),
  isCalibrating: () => engine.calibrating(),
  isDetail: () => detailOn,
  style: "shadow",
});

const captureUI = mountCapture(stage, {
  variant: "banner",
  button: ui.capture,
  texts: TEXT,
});

const HAND_TEXTS = {
  calWait: TEXT.handCalWait,
  calWaitHint: TEXT.handCalWaitHint,
  calHold: TEXT.handCalHold,
  calHoldHint: TEXT.handCalHoldHint,
  missing: TEXT.handCalMissing,
};

function renderCaptureUI(snapshot) {
  const handOn = engine.handCalibrating();
  captureUI.render({
    snapshot: snapshot || null,
    calibration: handOn
      ? { active: true, texts: HAND_TEXTS, snapshot: handCalSnapshot }
      : { active: engine.calibrating(), snapshot: lastFrame && lastFrame.calibration },
    pending: pendingCapture,
    capturedNote,
    calibrationNote,
  });
}

const handsUI = mountHands(stage, {});

function renderHands(snapshot) {
  handsUI.render(snapshot || { state: "off" });
}

const libraryUI = mountLibrary(document.body, {
  layout: "dialog",
  getLibrary: () => library,
  replaceLibrary: (lib) => { library = lib; },
  commit: () => {
    saveLibrary(library);
    syncEngine();
  },
  onReset: () => {
    focusId = null;
  },
  onChange: () => {},
  onSelectMove: (id) => {
    focusId = id;
    renderHud(lastFrame);
  },
  onMovesModel: (on) => setMovesModel(on),
  data: { exportLibrary, parseImport, mergeLibrary, newId, nextName, playable, resetLibrary },
  drawThumb: (el, pts, size) => drawThumb(el, pts, size),
  normalizeSequence: (seq) => normalizeSequence(seq),
  nameMax: NAME_MAX,
  descriptionMax: DESCRIPTION_MAX,
  texts: TEXT,
});

let sessions = loadSessions();
let recording = false;
let activeSession = null;

function persistSessions() {
  saveSessions(sessions);
  ui.sessionsCount.textContent = String(sessions.length);
}

function renderSessionRecord() {
  ui.sessionRecord.textContent = recording ? TEXT.stopSession : TEXT.startSession;
  ui.sessionRecord.classList.toggle("on", recording);
  ui.sessionRecord.setAttribute("aria-pressed", String(recording));
  ui.sessionsBtn.classList.toggle("recording", recording);
}

function startRecording() {
  if (recording) return;
  activeSession = startSession();
  sessions.unshift(activeSession);
  recording = true;
  persistSessions();
  renderSessionRecord();
}

function stopRecording() {
  if (!recording) return;
  activeSession.endedAt = new Date().toISOString();
  activeSession = null;
  recording = false;
  persistSessions();
  renderSessionRecord();
}

function toggleRecording() {
  if (recording) stopRecording();
  else startRecording();
}

function recordEntry(type, name, grade, proximity) {
  if (!recording || !activeSession) return;
  activeSession.entries.push(sessionEntry(type, name, grade, proximity));
  persistSessions();
}

const sessionsUI = mountSessions(document.body, {
  texts: TEXT,
  getSessions: () => sessions,
  isRecording: () => recording,
  onToggleRecord: toggleRecording,
  onRename: (id, name) => {
    const s = sessions.find((q) => q.id === id);
    if (s) { s.name = name; persistSessions(); }
  },
  onRemove: (id) => {
    if (activeSession && activeSession.id === id) stopRecording();
    sessions = sessions.filter((q) => q.id !== id);
    persistSessions();
  },
  formatClock,
  formatDateTime,
  formatDuration,
  sessionDurationMs,
});

function loadStats() {
  const empty = { [STAT.REPS_TOTAL]: 0, [STAT.CAPTURES_TOTAL]: 0 };
  try {
    const s = JSON.parse(localStorage.getItem(STATS_KEY));
    if (s && typeof s === "object") return { [STAT.REPS_TOTAL]: s[STAT.REPS_TOTAL] || 0, [STAT.CAPTURES_TOTAL]: s[STAT.CAPTURES_TOTAL] || 0 };
  } catch (e) {
    return empty;
  }
  return empty;
}

const stats = loadStats();
const escritorMeta = crearEscritor(() => {
  writeKey(STATS_KEY, JSON.stringify(stats));
  metaUpdate(APP_ID, APP_VERSION, { stats }, { declare: STATS });
});

function syncEngine() {
  engine.setPoses(library.poses);
  engine.setMovements(library.movements);
  ui.posesCount.textContent = String(library.poses.filter((p) => p.kind !== "hand").length);
  ui.gesturesCount.textContent = String(library.poses.filter((p) => p.kind === "hand").length);
  ui.movesCount.textContent = String(library.movements.length);
  if (focusId && !library.movements.some((m) => m.id === focusId)) focusId = null;
  renderHud(lastFrame);
}

function commit() {
  saveLibrary(library);
  syncEngine();
}

function restart(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

const MOVE_ALERT_MS = 800;

function showMoveAlert(name, grade) {
  ui.moveAlertName.textContent = name || "";
  ui.moveAlertGrade.textContent = grade ? grade.label : "";
  ui.moveAlertGrade.dataset.level = grade ? grade.level : "";
  ui.moveAlert.hidden = false;
  restart(ui.moveAlert, "show");
  clearTimeout(moveAlertTimer);
  moveAlertTimer = setTimeout(() => { ui.moveAlert.hidden = true; }, MOVE_ALERT_MS);
}

function showMessage(text, hint) {
  ui.msgText.textContent = text;
  ui.msgHint.textContent = hint || "";
  ui.msg.hidden = false;
  ui.detail.hidden = true;
  handsUI.element.hidden = true;
}

function hideMessage() {
  ui.msg.hidden = true;
  ui.detail.hidden = false;
  handsUI.element.hidden = false;
}

function flashStage(kind) {
  ui.stageFlash.dataset.kind = kind;
  ui.stageFlash.classList.remove("show");
  void ui.stageFlash.offsetWidth;
  ui.stageFlash.classList.add("show");
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { ui.stageFlash.classList.remove("show"); }, 650);
}

function pct(v) {
  return Math.round(v * PERCENT) + "%";
}

function focusMovement(frame) {
  const playableMoves = library.movements.filter((m) => playable(m, library));
  if (!playableMoves.length) return null;
  const snap = frame && frame.movements ? frame.movements : engine.getState().movements;
  let best = null;
  Object.keys(snap).forEach((id) => {
    const s = snap[id];
    if (s.step >= 0 && (!best || s.lastAt > best.lastAt)) best = s;
  });
  if (best) focusId = best.id;
  const id = focusId && snap[focusId] ? focusId : playableMoves[0].id;
  return snap[id] || null;
}

function renderSeq(move) {
  if (!move) {
    ui.seq.replaceChildren();
    ui.seq.hidden = true;
    return;
  }
  ui.seq.hidden = false;
  ui.seq.replaceChildren(...move.sequence.map((id, i) => {
    const li = document.createElement("li");
    li.className = "seq-step";
    li.textContent = poseName(id);
    if (i === move.step) li.dataset.state = "now";
    else if (i < move.step) li.dataset.state = "done";
    return li;
  }));
}

function renderProx(frame) {
  const el = ui.proxList;
  if (!el) return;
  const items = running && frame && !engine.capturing() && !engine.calibrating()
    ? library.poses.filter((p) => !isStaleFeatures(p))
    : [];
  if (!items.length) {
    if (!el.hidden || proxCache.length) {
      el.hidden = true;
      el.replaceChildren();
      proxCache = [];
    }
    return;
  }
  el.hidden = false;
  const changed = proxCache.length !== items.length || items.some((p, i) => !proxCache[i] || proxCache[i].id !== p.id);
  if (changed) {
    el.replaceChildren(...items.map((p) => {
      const row = document.createElement("div");
      row.className = "prox-row";
      const name = document.createElement("span");
      name.className = "prox-name";
      name.textContent = p.name;
      const value = document.createElement("span");
      value.className = "prox-pct";
      row.append(name, value);
      return row;
    }));
    proxCache = items.slice();
  }
  items.forEach((p, i) => {
    const row = el.children[i];
    const v = frame.proximity ? frame.proximity[p.id] : null;
    row.dataset.state = frame.active && frame.active.id === p.id ? "on" : "off";
    row.lastChild.textContent = pct(typeof v === "number" && isFinite(v) ? v : 0);
  });
}

function renderHud(frame) {
  const move = focusMovement(frame);
  const reps = move ? move.count : 0;
  ui.counterLabel.textContent = move ? move.name : TEXT.reps;
  ui.counterValue.textContent = String(reps);
  const sub = lastRep && move && lastRep.movement === move.id ? lastRep.grade : null;
  ui.counterSub.textContent = sub ? sub.label : "";
  ui.counterSub.dataset.level = sub ? sub.level : "";
  ui.stageReps.textContent = String(reps);
  ui.stageRepsLabel.textContent = move ? move.name : TEXT.reps;
  ui.stageHud.hidden = !running || !move;
  let track = 0;
  if (move && move.sequence && move.sequence.length) {
    const len = move.sequence.length;
    let nextProx = 0;
    if (frame && frame.proximity) {
      const nextId = move.sequence[move.step >= 0 ? (move.step + 1) % len : 0];
      const p = frame.proximity[nextId];
      if (typeof p === "number" && isFinite(p)) nextProx = Math.min(1, Math.max(0, p));
    }
    track = move.step >= 0 ? (move.step + nextProx) / len : nextProx / len;
    if (track > 1) track = 1;
    if (track < 0) track = 0;
  }
  ui.stageTrack.style.transform = "scaleX(" + track.toFixed(3) + ")";
  overlay.updateAlert(frame, running);
  if (move) {
    const prev = prevSteps[move.id];
    const prevCount = prevCounts[move.id];
    if (typeof prev === "number" && move.step >= 0 && move.step < prev && prev >= 1 && prevCount === move.count) flashStage("bad");
    prevSteps[move.id] = move.step;
    prevCounts[move.id] = move.count;
  }
  renderSeq(move);
  let hint = "";
  if (engine.capturing() || engine.calibrating()) hint = "";
  else if (!library.poses.length) hint = TEXT.firstPose;
  else if (!move) hint = TEXT.firstMove;
  ui.hint.textContent = hint;
  ui.hint.hidden = !hint;
  const bodyActive = frame && (frame.bodyActive !== undefined ? frame.bodyActive : frame.active);
  const handActive = frame && frame.handActive;
  const bodyBest = frame && (frame.bodyBest !== undefined ? frame.bodyBest : frame.best);
  const handBest = frame && frame.handBest;
  let name = TEXT.noPose;
  let value = 0;
  let level = "";
  let state = "off";
  if (running && frame && !frame.features && !handActive && !handBest) name = TEXT.noBody;
  else if (bodyActive) {
    name = bodyActive.name;
    value = bodyActive.proximity;
    level = gradeFor(bodyActive.proximity).level;
    state = "on";
  } else if (bodyBest) {
    name = TEXT.near + " " + bodyBest.name;
    value = bodyBest.proximity;
    state = "near";
  } else if (handActive) {
    name = handActive.name;
    value = handActive.proximity;
    level = gradeFor(handActive.proximity).level;
    state = "on";
  } else if (handBest) {
    name = TEXT.near + " " + handBest.name;
    value = handBest.proximity;
    state = "near";
  }
  ui.poseName.textContent = name;
  ui.poseName.dataset.state = state;
  ui.posePct.textContent = state === "off" ? "" : pct(value);
  ui.meter.style.transform = "scaleX(" + value.toFixed(3) + ")";
  ui.meter.dataset.level = level;
  ui.meter.dataset.state = state;
  ui.poseBlockBody.dataset.active = state;
  ui.poseTagBody.dataset.state = state;
  let handName = TEXT.noHand;
  let handValue = 0;
  let handLevel = "";
  let handState = "off";
  const handDetected = !!(frame && frame.handLandmarks);
  if (handActive) {
    handName = handActive.name;
    handValue = handActive.proximity;
    handLevel = gradeFor(handActive.proximity).level;
    handState = "on";
  } else if (handBest) {
    handName = TEXT.near + " " + handBest.name;
    handValue = handBest.proximity;
    handState = "near";
  } else if (handDetected) {
    handName = TEXT.handDetected;
    handState = "detected";
  }
  ui.poseHand.textContent = handName;
  ui.poseHand.dataset.state = handState;
  ui.poseHandPct.textContent = handState === "on" || handState === "near" ? pct(handValue) : "";
  ui.meterHand.style.transform = "scaleX(" + handValue.toFixed(3) + ")";
  ui.meterHand.dataset.level = handLevel;
  ui.meterHand.dataset.state = handState;
  ui.poseBlockHand.dataset.active = handState;
  ui.poseTagHand.dataset.state = handState;
  renderProx(frame);
}

function readCalibrations() {
  try {
    const all = JSON.parse(localStorage.getItem(CALIBRATION_KEY));
    return all && typeof all === "object" && !Array.isArray(all) ? all : {};
  } catch (e) {
    return {};
  }
}

function cameraKey() {
  const state = engine.getState();
  return state.facingMode + ":" + (state.deviceId || "");
}

function storeCalibration(calibration) {
  const all = readCalibrations();
  all[cameraKey()] = Object.assign({}, calibration, { at: new Date().toISOString() });
  const keys = Object.keys(all).sort((a, b) => String(all[b].at).localeCompare(String(all[a].at)));
  const kept = {};
  keys.slice(0, CALIBRATION_MAX).forEach((k) => { kept[k] = all[k]; });
  writeKey(CALIBRATION_KEY, JSON.stringify(kept));
}

function applyCalibration() {
  if (source !== SOURCE.CAMERA) return;
  const saved = readCalibrations()[cameraKey()];
  if (validCalibration(saved)) {
    engine.setCalibration(saved);
    return;
  }
  engine.setCalibration(null);
  startCalibration();
}

function startCalibration() {
  calibrationNote = null;
  capturedNote = null;
  if (engine.capturing()) pendingCapture = true;
  engine.startCalibration();
  renderCalibrationButton();
  renderCaptureUI(null);
}

function storeHandCalibration(calibration) {
  writeKey(HAND_CALIBRATION_KEY, JSON.stringify(calibration));
}

function applyHandCalibration() {
  const raw = localStorage.getItem(HAND_CALIBRATION_KEY);
  if (!raw) return;
  try {
    const c = JSON.parse(raw);
    if (validHandCalibration(c)) engine.setHandCalibration(c);
  } catch (e) {}
}

function startHandCalibration() {
  calibrationNote = null;
  capturedNote = null;
  handCalSnapshot = null;
  if (engine.calibrating()) engine.cancelCalibration();
  engine.startHandCalibration();
  renderCalibrationButton();
  renderCaptureUI(null);
}

function finishPendingCapture(needsRelease) {
  if (!pendingCapture) return;
  pendingCapture = false;
  engine.startCapture({ needsRelease });
}

function renderCalibrationButton() {
  const on = engine.calibrating();
  const handOn = engine.handCalibrating();
  ui.calibrate.textContent = on ? TEXT.calibrateSkip : TEXT.calibrate;
  ui.calibrate.classList.toggle("on", on);
  ui.calibrate.setAttribute("aria-pressed", String(on));
  ui.calibrateHand.textContent = on || handOn ? TEXT.calibrateSkip : TEXT.calibrateHand;
  ui.calibrateHand.classList.toggle("on", handOn);
  ui.calibrateHand.setAttribute("aria-pressed", String(handOn));
}

function renderZoom() {
  const state = engine.getState();
  const wide = state.lens === LENS.WIDE;
  const caps = state.capabilities;
  ui.zoom.hidden = !(source === SOURCE.CAMERA && caps && caps.canWiden);
  ui.zoom.setAttribute("aria-pressed", String(wide));
  ui.zoomLabel.textContent = wide ? ZOOM_LABEL.WIDE : ZOOM_LABEL.NORMAL;
}

function renderDetailButton() {
  ui.detail.setAttribute("aria-pressed", String(detailOn));
  ui.detail.setAttribute("aria-label", TEXT.detail);
}

function renderCameraChrome() {
  const mode = engine.getState().facingMode;
  ui.flip.setAttribute("aria-pressed", String(mode === FACING.ENVIRONMENT));
  video.classList.toggle("mirrored", mode === FACING.USER && source === SOURCE.CAMERA);
  renderZoom();
}

async function refreshCameras() {
  let hide = false;
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) hide = true;
    else {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videos = devices.filter((d) => d.kind === VIDEO_INPUT);
      const known = videos.filter((d) => d.deviceId || d.label);
      if (!videos.length) hide = true;
      else if (known.length) hide = known.length < MIN_VIDEO_INPUTS;
    }
  } catch (e) {
    hide = false;
  }
  ui.flip.hidden = hide;
}

function resizeCanvas() {
  overlay.resize();
  sizeModelCanvas();
  if (lastFrame) overlay.draw(lastFrame);
}

function drawThumb(el, pts, size) {
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  el.width = Math.round(size * dpr);
  el.height = Math.round(size * dpr);
  el.style.width = size + "px";
  el.style.height = size + "px";
  const c = el.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, size, size);
  if (!pts || !pts.length) return;
  const at = (q) => ({ x: q[0] * size, y: q[1] * size });
  const scale = size / THUMB_PX;
  c.lineCap = "round";
  c.lineWidth = 3 * scale;
  c.strokeStyle = COLOR.thumb;
  if (pts.length === HAND_PREVIEW_COUNT) {
    HAND_BONES.forEach(([a, b]) => {
      const pa = pts[a];
      const pb = pts[b];
      if (!pa || !pb) return;
      const A = at(pa);
      const B = at(pb);
      c.beginPath();
      c.moveTo(A.x, A.y);
      c.lineTo(B.x, B.y);
      c.stroke();
    });
    c.fillStyle = COLOR.thumbJoint;
    pts.forEach((q) => {
      if (!q) return;
      const P = at(q);
      c.beginPath();
      c.arc(P.x, P.y, Math.max(1.4 * scale, 2), 0, Math.PI * 2);
      c.fill();
    });
    return;
  }
  THUMB_BONES.forEach(([a, b]) => {
    const pa = pts[a];
    const pb = pts[b];
    if (!pa || !pb) return;
    const A = at(pa);
    const B = at(pb);
    c.beginPath();
    c.moveTo(A.x, A.y);
    c.lineTo(B.x, B.y);
    c.stroke();
  });
  const nose = pts[NOSE_INDEX];
  if (nose) {
    const N = at(nose);
    c.fillStyle = COLOR.thumbJoint;
    c.beginPath();
    c.arc(N.x, N.y, Math.max(2.2 * scale, size * HEAD_RADIUS_RATIO), 0, Math.PI * 2);
    c.fill();
  }
}

const MODEL_BONES = [
  ["left_shoulder", "right_shoulder", "mid"], ["left_hip", "right_hip", "mid"],
  ["left_shoulder", "left_hip", "mid"], ["right_shoulder", "right_hip", "mid"],
  ["left_shoulder", "left_elbow", "left"], ["left_elbow", "left_wrist", "left"],
  ["right_shoulder", "right_elbow", "right"], ["right_elbow", "right_wrist", "right"],
  ["left_hip", "left_knee", "left"], ["left_knee", "left_ankle", "left"],
  ["right_hip", "right_knee", "right"], ["right_knee", "right_ankle", "right"],
].map(([a, b, side]) => [PREVIEW_JOINTS.indexOf(a), PREVIEW_JOINTS.indexOf(b), side]);
const MODEL_COLOR = { left: COLOR.boneLeft, right: COLOR.boneRight, mid: COLOR.bone };
const SIDE_HOLD_MS = 650;
const SIDE_TWEEN_MS = 450;
const MODEL_BONE_PX = 5;
const MODEL_JOINT_PX = 3.4;
function modelCanvas() {
  return $("moves-model");
}

function sizeModelCanvas() {
  const c = modelCanvas();
  if (!c || !c.clientWidth) return;
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  c.width = Math.round(c.clientWidth * dpr);
  c.height = Math.round(c.clientHeight * dpr);
}

function drawModel(pts) {
  const sideCanvas = modelCanvas();
  if (!sideCanvas) return;
  const c = sideCanvas.getContext("2d");
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  const w = sideCanvas.clientWidth;
  const h = sideCanvas.clientHeight;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  if (!pts || !pts.length) return;
  const s = Math.min(w, h) * 0.86;
  const ox = (w - s) / 2;
  const oy = (h - s) / 2;
  const at = (q) => ({ x: ox + q[0] * s, y: oy + q[1] * s });
  c.lineCap = "round";
  c.lineWidth = MODEL_BONE_PX;
  MODEL_BONES.forEach(([a, b, side]) => {
    const pa = pts[a];
    const pb = pts[b];
    if (!pa || !pb) return;
    const A = at(pa);
    const B = at(pb);
    c.strokeStyle = MODEL_COLOR[side];
    c.beginPath();
    c.moveTo(A.x, A.y);
    c.lineTo(B.x, B.y);
    c.stroke();
  });
  c.fillStyle = COLOR.joint;
  pts.forEach((q) => {
    if (!q) return;
    const P = at(q);
    c.beginPath();
    c.arc(P.x, P.y, MODEL_JOINT_PX, 0, Math.PI * 2);
    c.fill();
  });
  const nose = pts[NOSE_INDEX];
  if (nose) {
    const N = at(nose);
    c.fillStyle = COLOR.thumbJoint;
    c.beginPath();
    c.arc(N.x, N.y, Math.max(MODEL_JOINT_PX, s * HEAD_RADIUS_RATIO), 0, Math.PI * 2);
    c.fill();
  }
}

function modelLerp(a, b, k) {
  return a.map((q, i) => {
    const r = b[i];
    if (!q || !r) return k < 0.5 ? q : r;
    return [q[0] + (r[0] - q[0]) * k, q[1] + (r[1] - q[1]) * k, (q[2] || 0) + ((r[2] || 0) - (q[2] || 0)) * k];
  });
}

function modelEase(v) {
  return v < 0.5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2;
}

function sidePtsAt(move, now) {
  const poses = move.sequence.map(poseById).filter((p) => p && p.pts && p.pts.length === PREVIEW_JOINTS.length);
  if (!poses.length) return null;
  const step = SIDE_HOLD_MS + SIDE_TWEEN_MS;
  const phase = (now % (step * poses.length)) / step;
  const i = Math.floor(phase);
  const f = phase - i;
  const a = poses[i % poses.length];
  const b = poses[(i + 1) % poses.length];
  const tt = f * step;
  return modelLerp(a.pts, b.pts, tt <= SIDE_HOLD_MS ? 0 : modelEase((tt - SIDE_HOLD_MS) / SIDE_TWEEN_MS));
}

function movesTick() {
  const c = modelCanvas();
  if (c) {
    sizeModelCanvas();
    const move = focusId ? library.movements.find((m) => m.id === focusId) : library.movements[0] || null;
    drawModel(move ? sidePtsAt(move, performance.now()) : null);
  }
  modelRaf = requestAnimationFrame(movesTick);
}

function setMovesModel(on) {
  if (on && !modelRaf) modelRaf = requestAnimationFrame(movesTick);
  if (!on && modelRaf) {
    cancelAnimationFrame(modelRaf);
    modelRaf = 0;
  }
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(cls, text, onClick) {
  const b = el("button", cls, text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

function setRunning(on, src) {
  running = on;
  source = on ? src : null;
  ui.camera.textContent = on && src === SOURCE.CAMERA ? TEXT.stop : TEXT.start;
  ui.camera.classList.toggle("on", on && src === SOURCE.CAMERA);
  if (!on) {
    ui.stageHud.hidden = true;
    ui.stageAlert.hidden = true;
  }
  renderCameraChrome();
}

async function startCamera() {
  if (busy) return false;
  busy = true;
  clearVideo();
  showMessage(TEXT.loading, TEXT.idleHint);
  try {
    await engine.start({ source: SOURCE.CAMERA });
    setRunning(true, SOURCE.CAMERA);
    hideMessage();
    refreshCameras();
    applyCalibration();
    return true;
  } catch (e) {
    setRunning(false);
    overlay.clear();
    showMessage(TEXT.errors[e.code] || TEXT.errors["camera-error"], "");
    return false;
  } finally {
    busy = false;
  }
}

function stopAll() {
  pendingCapture = false;
  calibrationNote = null;
  engine.stop();
  renderCalibrationButton();
  setRunning(false);
  lastFrame = null;
  overlay.clear();
  showMessage(TEXT.idle, TEXT.idleHint);
  renderHud(null);
  renderHands({ state: "off" });
}

function addCapturedPose(features, kind) {
  const isHand = kind === "hand";
  const pose = Object.assign({ id: newId("p-"), name: nextName(library.poses, isHand ? TEXT.handPrefix : TEXT.posePrefix), description: "", createdAt: new Date().toISOString() }, features);
  if (isHand) {
    pose.kind = "hand";
    pose.alt = true;
  }
  library.poses.push(pose);
  commit();
  stats[STAT.CAPTURES_TOTAL] += 1;
  escritorMeta.pedir();
  return pose;
}

engine.on("status", (s) => {
  if (s.state === STATUS.OPENING_CAMERA) ui.msgText.textContent = TEXT.opening;
  if (s.state === STATUS.LOADING_MODEL) ui.msgText.textContent = TEXT.loading;
});

engine.on("frame", (frame) => {
  lastFrame = frame;
  overlay.draw(frame);
  renderHands(frame.hands);
  renderHud(frame);
  renderCaptureUI(frame.capture);
});

engine.on("capture", (c) => {
  if (c.result === CAPTURE_RESULT.CAPTURED) {
    const pose = addCapturedPose(c.features, c.kind);
    capturedNote = { at: performance.now(), ok: true, text: pose.name + " " + TEXT.captured };
  } else if (c.result === CAPTURE_RESULT.NO_BODY) {
    capturedNote = { at: performance.now(), ok: false, text: TEXT.captureFailed };
  }
  renderCaptureUI(c);
});

engine.on("calibration", (c) => {
  if (c.result === CALIBRATION_RESULT.CALIBRATED && c.calibration) {
    if (source === SOURCE.CAMERA) {
      storeCalibration(c.calibration);
      const missing = c.calibration.missing || [];
      calibrationNote = { at: performance.now(), title: TEXT.calDone, hint: missing.length ? TEXT.missing(missing) + ". " + TEXT.calPartial : "" };
      finishPendingCapture(true);
    } else {
      calibrationNote = { at: performance.now(), title: TEXT.calDone, hint: "" };
    }
  }
  renderCalibrationButton();
  renderCaptureUI(lastFrame && lastFrame.capture);
});

engine.on("hand-calibration", (h) => {
  handCalSnapshot = h.snapshot || null;
  if (h.result === CALIBRATION_RESULT.CALIBRATED && h.calibration) {
    storeHandCalibration(h.calibration);
    calibrationNote = { at: performance.now(), title: TEXT.handCalDone, hint: "" };
  }
  renderCalibrationButton();
  renderCaptureUI(lastFrame && lastFrame.capture);
});

engine.on("pose", (p) => {
  if (p.type === POSE_EVENT.ENTER) {
    restart(ui.poseName, "flash");
    const pose = poseById(p.id);
    recordEntry(pose && pose.kind === "hand" ? "gesto" : "pose", p.name, p.grade ? p.grade.label : "", p.proximity);
  }
});

engine.on("hands-state", (s) => {
  if (!running || !lastFrame) renderHands(s);
});

engine.on("rep", (r) => {
  lastRep = r;
  focusId = r.movement;
  restart(ui.counter, "bump");
  showMoveAlert(r.name, r.grade);
  flashStage("ok");
  recordEntry("movimiento", r.name, r.grade ? r.grade.label : "", r.proximity);
  if (source === SOURCE.VIDEO && videoState.analyzing) {
    const f = engine.lastFrame();
    videoState.markers.push({ name: r.name, grade: r.grade ? r.grade.label : "", gradeRef: r.grade, at: (f ? f.t : 0), start: Math.max(0, (f ? f.t : 0) - (r.durationMs || 0)), shown: false });
    renderMarkers();
  }
  if (source === SOURCE.CAMERA) {
    stats[STAT.REPS_TOTAL] += 1;
    escritorMeta.pedir();
  }
});

engine.on("error", (e) => {
  if (e.code === "detect-failed") {
    setRunning(false);
    showMessage(TEXT.errors[e.code], "");
  }
});

ui.camera.addEventListener("click", () => {
  if (running && source === SOURCE.CAMERA) stopAll();
  else {
    engine.requestGravity();
    startCamera();
  }
});

async function touchHandCapture() {
  if (!running && !(await startCamera())) return;
  if (engine.calibrating()) engine.cancelCalibration();
  if (!engine.capturing()) {
    engine.startHandCapture();
    renderCaptureUI({ state: CAPTURE_STATE.WAITING, kind: "hand", needsRelease: false, holdProgress: 0, seconds: 0 });
  }
  engine.touch();
}

stage.addEventListener("pointerdown", (e) => {
  if (e.target && e.target.closest && e.target.closest("button")) return;
  void touchHandCapture();
}, false);

ui.capture.addEventListener("click", async () => {
  if (pendingCapture) {
    pendingCapture = false;
    renderCaptureUI(null);
    return;
  }
  if (engine.capturing()) {
    engine.cancelCapture();
    return;
  }
  capturedNote = null;
  if (!running && !(await startCamera())) return;
  if (engine.calibrating()) {
    pendingCapture = true;
    renderCaptureUI(null);
    return;
  }
  engine.startCapture();
  renderCaptureUI({ state: CAPTURE_STATE.WAITING, needsRelease: false, holdProgress: 0, seconds: 0 });
});

ui.zoom.addEventListener("click", async () => {
  if (busy) return;
  busy = true;
  try {
    const next = engine.getState().lens === LENS.WIDE ? LENS.NORMAL : LENS.WIDE;
    await engine.setLens(next);
    writeKey(LENS_KEY, next);
    renderZoom();
  } catch (e) {
    setRunning(false);
    showMessage(TEXT.errors[e.code] || TEXT.errors["camera-error"], "");
  } finally {
    busy = false;
  }
});

ui.flip.addEventListener("click", async () => {
  if (busy) return;
  busy = true;
  try {
    const facing = await engine.switchCamera();
    writeKey(CAMERA_KEY, facing);
    renderCameraChrome();
    if (running) applyCalibration();
  } catch (e) {
    setRunning(false);
    showMessage(TEXT.errors[e.code] || TEXT.errors["camera-error"], "");
  } finally {
    busy = false;
  }
});

ui.calibrate.addEventListener("click", async () => {
  if (engine.calibrating()) {
    engine.cancelCalibration();
    renderCalibrationButton();
    finishPendingCapture(false);
    renderCaptureUI(lastFrame && lastFrame.capture);
    return;
  }
  if (!running || source !== SOURCE.CAMERA) {
    if (!(await startCamera())) return;
    if (engine.calibrating()) return;
  }
  startCalibration();
});

ui.calibrateHand.addEventListener("click", async () => {
  if (engine.handCalibrating()) {
    engine.cancelHandCalibration();
    renderCalibrationButton();
    renderCaptureUI(lastFrame && lastFrame.capture);
    return;
  }
  if (!running || source !== SOURCE.CAMERA) {
    if (!(await startCamera())) return;
    if (engine.handCalibrating()) return;
  }
  startHandCalibration();
});

function formatVideoTime(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

function renderMarkers() {
  ui.videoMarkers.textContent = "";
  const dur = video.duration || 0;
  videoState.markers.forEach((m) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "video-marker";
    b.dataset.at = (m.at / 1000).toFixed(2);
    b.dataset.name = m.name;
    b.dataset.shown = m.shown ? "1" : "0";
    b.style.left = dur ? Math.min(100, Math.max(0, (m.at / 1000 / dur) * 100)) + "%" : "0";
    b.setAttribute("aria-label", m.name + " " + formatVideoTime(m.at));
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      jumpToMarker(m);
    });
    ui.videoMarkers.appendChild(b);
  });
}

function renderVideoTime() {
  const dur = video.duration || 0;
  ui.videoProgress.style.width = dur ? (video.currentTime / dur) * 100 + "%" : "0";
  ui.videoTime.textContent = formatVideoTime(video.currentTime * 1000);
  ui.videoPlay.textContent = video.paused ? "▶" : "❚❚";
  ui.videoPlay.setAttribute("aria-label", video.paused ? TEXT.videoPlay : TEXT.videoPause);
}

function jumpToMarker(m) {
  m.shown = true;
  video.currentTime = Math.max(0, (m.start - 300) / 1000);
  void video.play();
  ui.videoInfo.hidden = false;
  ui.videoInfo.textContent = m.name + " · " + m.grade + " · " + formatVideoTime(m.at);
  showMoveAlert(m.name, m.gradeRef);
  renderMarkers();
  renderVideoTime();
}

function clearVideo() {
  videoState.analyzing = false;
  videoState.analyzed = false;
  videoState.markers = [];
  if (videoState.url) {
    URL.revokeObjectURL(videoState.url);
    videoState.url = null;
  }
  video.removeAttribute("src");
  video.load();
  ui.videoBar.hidden = true;
  ui.videoInfo.hidden = true;
  renderMarkers();
}

async function startVideo(file) {
  if (busy) return;
  busy = true;
  try {
    engine.stop();
    setRunning(false);
    if (videoState.url) URL.revokeObjectURL(videoState.url);
    videoState.url = URL.createObjectURL(file);
    videoState.markers = [];
    videoState.analyzing = true;
    videoState.analyzed = false;
    ui.videoInfo.hidden = true;
    renderMarkers();
    video.srcObject = null;
    video.src = videoState.url;
    video.muted = true;
    video.loop = false;
    await new Promise((res, rej) => {
      video.onloadedmetadata = res;
      video.onerror = () => rej(new Error("video-load"));
    });
    ui.videoBar.hidden = false;
    renderVideoTime();
    await engine.start({ source: SOURCE.VIDEO, video });
    setRunning(true, SOURCE.VIDEO);
    hideMessage();
    video.currentTime = 0;
    video.playbackRate = 0.5;
    await video.play();
  } catch (e) {
    videoState.analyzing = false;
    clearVideo();
    setRunning(false);
    showMessage(TEXT.idle, TEXT.idleHint);
  } finally {
    busy = false;
  }
}

video.addEventListener("ended", () => {
  if (videoState.analyzing) {
    videoState.analyzing = false;
    videoState.analyzed = true;
    video.playbackRate = 1;
    engine.stop();
    setRunning(false);
    lastFrame = null;
    overlay.clear();
    renderHud(null);
    renderHands({ state: "off" });
    ui.videoInfo.hidden = false;
    ui.videoInfo.textContent = TEXT.videoMarkers(videoState.markers.length);
  }
  renderVideoTime();
});
video.addEventListener("timeupdate", renderVideoTime);
video.addEventListener("play", renderVideoTime);
video.addEventListener("pause", renderVideoTime);

ui.videoPlay.addEventListener("click", () => {
  if (video.paused) void video.play();
  else video.pause();
  renderVideoTime();
});

ui.videoTrack.addEventListener("click", (e) => {
  if (e.target && e.target.closest && e.target.closest(".video-marker")) return;
  const rect = ui.videoTrack.getBoundingClientRect();
  const p = rect.width ? (e.clientX - rect.left) / rect.width : 0;
  video.currentTime = Math.max(0, Math.min(1, p)) * (video.duration || 0);
  renderVideoTime();
});

ui.videoBtn.addEventListener("click", () => ui.videoFile.click());
ui.videoFile.addEventListener("change", () => {
  const file = ui.videoFile.files && ui.videoFile.files[0];
  if (file) void startVideo(file);
  ui.videoFile.value = "";
});

ui.detail.addEventListener("click", () => {
  detailOn = !detailOn;
  writeKey(DETAIL_KEY, detailOn ? DETAIL_ON : DETAIL_OFF);
  renderDetailButton();
  if (lastFrame) overlay.draw(lastFrame);
});

ui.reset.addEventListener("click", () => {
  engine.reset();
  lastRep = null;
  Object.keys(prevSteps).forEach((k) => { delete prevSteps[k]; });
  Object.keys(prevCounts).forEach((k) => { delete prevCounts[k]; });
  renderHud(lastFrame);
});

ui.posesBtn.addEventListener("click", () => libraryUI.open("poses"));
ui.gesturesBtn.addEventListener("click", () => libraryUI.open("gestures"));
ui.movesBtn.addEventListener("click", () => libraryUI.open("moves"));
ui.sessionsBtn.addEventListener("click", () => sessionsUI.open());
ui.sessionRecord.addEventListener("click", () => toggleRecording());

$("btn-info").addEventListener("click", () => { const d = $("info"); d.showModal(); d.scrollTop = 0; const b = d.querySelector(".sheet-body"); if (b) b.scrollTop = 0; });
$("info").addEventListener("click", (e) => { if (e.target === $("info")) $("info").close(); });

window.addEventListener("pagehide", () => escritorMeta.vaciar());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") escritorMeta.vaciar();
});
window.addEventListener("resize", resizeCanvas);
if (window.ResizeObserver) new ResizeObserver(resizeCanvas).observe(stage);

$("bar-version").textContent = "v" + APP_VERSION;
$("info-version").textContent = "v" + APP_VERSION;
syncEngine();
applyHandCalibration();
renderDetailButton();
renderSessionRecord();
ui.sessionsCount.textContent = String(sessions.length);
renderHands({ state: "off" });
renderCaptureUI(null);
resizeCanvas();
showMessage(TEXT.idle, TEXT.idleHint);
setRunning(false);
refreshCameras();
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
  navigator.mediaDevices.addEventListener("devicechange", () => refreshCameras());
}
if (!metaRead(APP_ID)) escritorMeta.pedir();
metaDeclararProyecto(APP_ID, APP_VERSION);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js?v=" + APP_VERSION).catch(() => {}));
}

window.poseEngine = engine;
