export const SESSIONS_KEY = "pose-engine.sessions";
const MAX_SESSIONS = 100;
const ID_RADIX = 36;
const ID_RANDOM_LEN = 5;

export function newSessionId() {
  return "s-" + Date.now().toString(ID_RADIX) + Math.random().toString(ID_RADIX).slice(2, 2 + ID_RANDOM_LEN);
}

export function sessionDefaultName() {
  return "Sesi\u00f3n " + new Date().toLocaleString("es-CO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function cleanEntry(e) {
  if (!e || typeof e !== "object") return null;
  const at = typeof e.at === "string" ? e.at : null;
  if (!at) return null;
  return {
    at,
    type: typeof e.type === "string" ? e.type : "pose",
    name: typeof e.name === "string" ? e.name : "",
    grade: typeof e.grade === "string" ? e.grade : "",
    proximity: typeof e.proximity === "number" && isFinite(e.proximity) ? e.proximity : 0,
  };
}

function cleanSession(s) {
  if (!s || typeof s !== "object") return null;
  return {
    id: typeof s.id === "string" && s.id ? s.id : newSessionId(),
    name: typeof s.name === "string" ? s.name.slice(0, 60) : "",
    startedAt: typeof s.startedAt === "string" ? s.startedAt : new Date().toISOString(),
    endedAt: typeof s.endedAt === "string" ? s.endedAt : null,
    entries: (Array.isArray(s.entries) ? s.entries : []).map(cleanEntry).filter(Boolean),
  };
}

export function loadSessions() {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSIONS_KEY));
    const list = (Array.isArray(raw) ? raw : []).map(cleanSession).filter(Boolean);
    list.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
    return list.slice(0, MAX_SESSIONS);
  } catch (e) {
    return [];
  }
}

export function saveSessions(list) {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify((list || []).slice(0, MAX_SESSIONS)));
    return true;
  } catch (e) {
    return false;
  }
}

export function startSession(name) {
  return {
    id: newSessionId(),
    name: name || sessionDefaultName(),
    startedAt: new Date().toISOString(),
    endedAt: null,
    entries: [],
  };
}

export function sessionEntry(type, name, grade, proximity) {
  return {
    at: new Date().toISOString(),
    type,
    name: name || "",
    grade: grade || "",
    proximity: typeof proximity === "number" && isFinite(proximity) ? proximity : 0,
  };
}

export function sessionDurationMs(s) {
  if (!s) return 0;
  const end = s.endedAt ? new Date(s.endedAt).getTime() : Date.now();
  const start = new Date(s.startedAt).getTime();
  return isFinite(end) && isFinite(start) ? Math.max(0, end - start) : 0;
}

export function formatClock(iso) {
  const d = new Date(iso);
  return isFinite(d.getTime()) ? d.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "";
}

export function formatDateTime(iso) {
  const d = new Date(iso);
  return isFinite(d.getTime()) ? d.toLocaleString("es-CO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) : "";
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + "m " + String(s).padStart(2, "0") + "s";
}
