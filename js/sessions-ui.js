const CONFIRM_MS = 3000;

export function mountSessions(host, options) {
  const o = options || {};
  const texts = o.texts || {};
  const root = host || document.body;
  let destroyed = false;
  let view = "list";
  let selected = null;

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

  function field(label, control) {
    const wrap = el("label", "field");
    wrap.append(el("span", "field-label", label), control);
    return wrap;
  }

  function removeButton(onConfirm) {
    const b = button("btn btn-danger", texts.remove, () => {
      if (b.dataset.confirm === "true") { onConfirm(); return; }
      b.dataset.confirm = "true";
      b.textContent = texts.confirmRemove;
      setTimeout(() => { if (!destroyed) { b.dataset.confirm = ""; b.textContent = texts.remove; } }, CONFIRM_MS);
    });
    b.id = "btn-session-delete";
    return b;
  }

  const dialog = el("dialog", "sheet lib pe-sessions");
  dialog.id = "sessions";
  dialog.setAttribute("aria-label", texts.sessionsTitle || "Sesiones");
  const body = el("div", "lib-body");
  const head = el("div", "lib-head");
  head.append(el("h2", "edit-title", texts.sessionsTitle || "Sesiones"));
  const closeBtn = button("close-btn", undefined, () => dialog.close());
  closeBtn.id = "sessions-close";
  closeBtn.setAttribute("aria-label", texts.close || "Cerrar");
  closeBtn.innerHTML = "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" focusable=\"false\"><path fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" d=\"M6 6l12 12M18 6 6 18\"/></svg>";
  head.append(closeBtn);
  const main = el("div", "lib-main");
  main.id = "sessions-main";
  body.append(head, main);
  dialog.append(body);
  root.append(dialog);

  function sessions() {
    return typeof o.getSessions === "function" ? o.getSessions() : [];
  }

  function renderRecord() {
    const on = typeof o.isRecording === "function" ? o.isRecording() : false;
    const b = button("btn session-record" + (on ? " on" : ""), on ? texts.stopSession : texts.startSession, () => {
      if (typeof o.onToggleRecord === "function") o.onToggleRecord();
      refresh();
    });
    b.id = "btn-session-record";
    b.dataset.recording = String(on);
    b.setAttribute("aria-pressed", String(on));
    return b;
  }

  function renderList() {
    const out = [renderRecord()];
    const list = sessions();
    if (!list.length) {
      out.push(el("p", "empty", texts.emptySessions));
      return out;
    }
    const ul = el("ul", "items");
    ul.id = "sessions-list";
    list.forEach((s) => {
      const li = el("li");
      const b = button("item session-item", undefined, () => openDetail(s.id));
      b.dataset.id = s.id;
      const bodyEl = el("span", "item-body");
      const title = el("span", "item-name", s.name || texts.sessionDefault);
      const meta = el("span", "item-sub", o.formatDateTime(s.startedAt) + " \u00b7 " + o.formatDuration(o.sessionDurationMs(s)) + " \u00b7 " + texts.detections(s.entries.length));
      bodyEl.append(title, meta);
      b.append(bodyEl);
      li.append(b);
      ul.append(li);
    });
    out.push(ul);
    return out;
  }

  function renderDetail() {
    const s = sessions().find((q) => q.id === selected) || null;
    if (!s) { view = "list"; return renderList(); }
    const back = button("back-btn", "\u2039 " + texts.back, () => { view = "list"; selected = null; refresh(); });
    back.id = "session-back";
    const bar = el("div", "edit-head");
    bar.append(back, el("h2", "edit-title", s.name || texts.sessionDefault));
    const meta = el("p", "tenue-line", o.formatDateTime(s.startedAt) + " \u00b7 " + o.formatDuration(o.sessionDurationMs(s)) + " \u00b7 " + texts.detections(s.entries.length));
    meta.id = "session-meta";
    const entries = el("ul", "items session-entries");
    entries.id = "session-entries";
    if (!s.entries.length) entries.append(el("li", "chip-empty", texts.emptyEntries));
    s.entries.forEach((e) => {
      const li = el("li", "session-entry");
      li.dataset.type = e.type;
      li.dataset.grade = e.grade;
      const time = el("span", "session-time", o.formatClock(e.at));
      const kind = el("span", "session-kind", texts.entryTypes[e.type] || e.type);
      const name = el("span", "session-name", e.name);
      const grade = el("span", "session-grade", e.grade);
      li.dataset.gradeLabel = e.grade;
      li.append(time, kind, name, grade);
      entries.append(li);
    });
    const nameInput = el("input", "input");
    nameInput.id = "session-name";
    nameInput.type = "text";
    nameInput.maxLength = 60;
    nameInput.value = s.name || "";
    nameInput.autocomplete = "off";
    const renameBtn = button("btn btn-primary", texts.save, () => {
      const next = nameInput.value.trim().slice(0, 60);
      if (next && typeof o.onRename === "function") o.onRename(s.id, next);
      refresh();
    });
    renameBtn.id = "btn-session-rename";
    const actions = el("div", "edit-actions");
    actions.append(removeButton(() => {
      if (typeof o.onRemove === "function") o.onRemove(s.id);
      view = "list";
      selected = null;
      refresh();
    }), renameBtn);
    return [bar, meta, entries, field(texts.name, nameInput), actions];
  }

  function refresh() {
    if (destroyed) return;
    const nodes = view === "detail" ? renderDetail() : renderList();
    main.replaceChildren(...nodes);
    main.scrollTop = 0;
    dialog.dataset.view = view;
  }

  function openDetail(id) {
    selected = id;
    view = "detail";
    refresh();
  }

  function open() {
    view = "list";
    selected = null;
    refresh();
    if (!dialog.open) dialog.showModal();
  }

  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });

  refresh();

  return {
    open,
    close: () => { if (dialog.open) dialog.close(); },
    refresh,
    isOpen: () => dialog.open,
    elements: { dialog, main, closeBtn },
    destroy() {
      destroyed = true;
      if (dialog.open) dialog.close();
      if (dialog.parentNode) dialog.remove();
    },
  };
}
