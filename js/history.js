import { HISTORY_KEY } from "./config.js";

const ID_RADIX = 36;
const ID_RANDOM_LEN = 5;

export function newSessionId() {
  return "s-" + Date.now().toString(ID_RADIX) + Math.random().toString(ID_RADIX).slice(2, 2 + ID_RANDOM_LEN);
}

function empty() {
  return { sessions: [], currentId: null };
}

export function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY));
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.sessions)) return empty();
    const sessions = raw.sessions
      .filter((s) => s && typeof s.id === "string" && typeof s.startedAt === "string")
      .map((s) => ({
        id: s.id,
        startedAt: s.startedAt,
        events: (Array.isArray(s.events) ? s.events : [])
          .filter((e) => e && typeof e.at === "string" && (e.kind === "pose" || e.kind === "gesture" || e.kind === "movement") && typeof e.name === "string")
          .map((e) => ({ at: e.at, kind: e.kind, id: typeof e.id === "string" ? e.id : "", name: e.name })),
      }));
    let currentId = typeof raw.currentId === "string" ? raw.currentId : null;
    if (!sessions.some((s) => s.id === currentId)) currentId = sessions.length ? sessions[sessions.length - 1].id : null;
    if (!currentId) {
      const created = { id: newSessionId(), startedAt: new Date().toISOString(), events: [] };
      sessions.push(created);
      currentId = created.id;
    }
    return { sessions, currentId };
  } catch (e) {
    const created = { id: newSessionId(), startedAt: new Date().toISOString(), events: [] };
    return { sessions: [created], currentId: created.id };
  }
}

export function saveHistory(h) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(h));
    return true;
  } catch (e) {
    return false;
  }
}

export function currentSession(h) {
  return h.sessions.find((s) => s.id === h.currentId) || null;
}

export function appendEvent(h, kind, id, name) {
  const session = currentSession(h);
  if (!session) return h;
  session.events.push({ at: new Date().toISOString(), kind, id: id || "", name: name || "" });
  saveHistory(h);
  return h;
}

export function newSession(h) {
  const created = { id: newSessionId(), startedAt: new Date().toISOString(), events: [] };
  h.sessions.push(created);
  h.currentId = created.id;
  saveHistory(h);
  return h;
}

export function deleteSessions(h) {
  const created = { id: newSessionId(), startedAt: new Date().toISOString(), events: [] };
  h.sessions = [created];
  h.currentId = created.id;
  saveHistory(h);
  return h;
}
