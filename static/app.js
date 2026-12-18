"use strict";
/* ---------------------------------------------------------------
   Storage keys (chat key kept from v1 so existing chats still load)
---------------------------------------------------------------- */
const STORE_KEY = "ollama-chat-ui-v1";
const SETTINGS_KEY = "ollama-chat-ui-settings";
const PREFS_KEY = "ollama-chat-ui-prefs";

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const readJSON = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; } };
const mobileQuery = window.matchMedia("(max-width:800px)");

const state = {
  chats: [],
  folders: [],
  folderEditId: null,
  current: null,
  busy: false,
  controller: null,
  models: [],
  model: "",
  query: "",
  renameId: null,
  menuAnchor: null,
  user: "",
  admin: false,
  running: [],
  ctlBusy: false,
  modelNotice: false,
  queue: [],
  sending: false,
  attachments: []            // pending files for the next message
};
let settings = Object.assign({ system: "", temperature: "", numCtx: "", topP: "", maxTokens: "", topK: "", minP: "", seed: "", typicalP: "", numKeep: "", repeatPenalty: "", repeatLastN: "", presencePenalty: "", frequencyPenalty: "", numThread: "", numBatch: "", draftNumPredict: "", numGpu: "", mainGpu: "", think: "", format: "", formatSchema: "", keepAlive: "", stop: "", useMmap: "", truncate: "", shift: "", logprobs: "false", topLogprobs: "", theme: "system", fontSize: "medium" }, readJSON(SETTINGS_KEY, {}));
if (typeof settings.useMmap === "boolean") settings.useMmap = settings.useMmap ? "true" : "false";
let prefs = Object.assign({ sidebar: true, model: "", sidebarWidth: 272 }, readJSON(PREFS_KEY, {}));
let modelNoticeTimer = 0;

/* ---------------------------------------------------------------
   Icons
---------------------------------------------------------------- */
const ICONS = {
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 9h6v6H9zM9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4"/>',
  memory: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9v6m4-6v6m4-6v6m4-6v6"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  "hard-drive": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15h.01M11 15h.01M3 10h18"/>', 
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  chevronUp: '<path d="m6 15 6-6 6 6"/>',
  arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  print: '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3"/><rect x="7" y="14" width="10" height="7"/>',
  eraser: '<path d="m7 21-4-4 10-12 7 7-8 9zM9 21h11"/>',
  power: '<path d="M12 3v8M6.3 6.6a8 8 0 1 0 11.4 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7"/>',
  copy2: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
  paperclip: '<path d="M21 11.5 12.5 20a5 5 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5L10.5 18a2 2 0 0 1-3-3l8-8"/>',
  folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  ghost: '<path d="M5 21V10a7 7 0 0 1 14 0v11l-2.5-2-2 2-2.5-2-2.5 2-2-2z"/><path d="M9.5 10h.01M14.5 10h.01"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.5 7.2L4 20.5l1.3-5A8 8 0 1 1 21 12z"/>',
  folderPlus: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><path d="M12 10v6M9 13h6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>'
};
const svg = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
document.querySelectorAll("[data-icon]").forEach(n => { n.innerHTML = svg(n.dataset.icon); n.style.display = "contents"; });

/* ---------------------------------------------------------------
   Appearance
---------------------------------------------------------------- */
function applyAppearance() {
  const root = document.documentElement;
  root.dataset.theme = settings.theme || "system";
  root.dataset.font = settings.fontSize || "medium";
  const b = $("themeBtn");
  if (b) { b.innerHTML = svg(effectiveTheme() === "dark" ? "sun" : "moon"); b.title = effectiveTheme() === "dark" ? "Switch to light mode" : "Switch to dark mode"; }
}
const effectiveTheme = () => settings.theme === "light" || settings.theme === "dark" ? settings.theme
  : (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => { if (settings.theme === "system") applyAppearance(); });

/* A different welcome line each time the empty screen appears. */
const WELCOMES = [
  "What can I help you with?", "Where should we begin?", "What's on your mind?", "Ready when you are.",
  "What are we working on today?", "Ask me anything.", "How can I help?", "What would you like to explore?",
  "Got a question? Let's hear it.", "What shall we figure out?", "Let's get started. What do you need?",
  "What are you curious about?", "Need a hand with something?", "Where do you want to start?",
  "Hi {name}, what can I do for you?", "Welcome back, {name}. What's next?", "Good to see you, {name}. What are we tackling?",
];
let lastWelcome = "";
function pickWelcome() {
  const pool = WELCOMES.filter(w => (state.user || !w.includes("{name}")) && w !== lastWelcome);
  lastWelcome = pool[Math.floor(Math.random() * pool.length)];
  $("greeting").textContent = lastWelcome.replace("{name}", state.user);
}

/* ---------------------------------------------------------------
   Persistence
---------------------------------------------------------------- */
/* Chats live in the project's history/ folder on disk; the server stores one JSON file per chat. */
const synced = new Map();            // chat id -> JSON last written to disk
let syncTimer = 0, syncing = false, syncAgain = false;
function persist() { clearTimeout(syncTimer); syncTimer = setTimeout(syncHistory, 350); }
async function syncHistory() {
  if (syncing) { syncAgain = true; return true; }
  syncing = true; let ok = true;
  const call = async (url, opts) => {
    const r = await fetch(url, opts);
    if (!r.ok && r.status !== 404) { let m = "request failed"; try { m = (await r.json()).error || m; } catch {} throw new Error(m); }
  };
  try {
    const ids = new Set();
    for (const c of state.chats) {
      if (c.temp) continue;
      ids.add(c.id);
      const body = JSON.stringify(c);
      if (synced.get(c.id) === body) continue;
      await call("/api/history/" + encodeURIComponent(c.id), { method: "PUT", headers: { "Content-Type": "application/json" }, body });
      synced.set(c.id, body);
    }
    for (const id of [...synced.keys()]) {
      if (ids.has(id)) continue;
      await call("/api/history/" + encodeURIComponent(id), { method: "DELETE" });
      synced.delete(id);
    }
  } catch (e) { ok = false; toast("Could not save history: " + e.message); }
  syncing = false;
  if (syncAgain) { syncAgain = false; persist(); }
  return ok;
}
async function loadHistory() {
  const res = await fetch("/api/history");
  if (!res.ok) throw new Error("Could not load history");
  const data = await res.json();
  state.chats = (data.chats || []).filter(c => c && Array.isArray(c.messages));
  await loadFolders();
  synced.clear(); state.chats.forEach(c => synced.set(c.id, JSON.stringify(c)));
  /* One-time move of chats saved by older versions in this browser into the history folder. */
  const legacy = readJSON(STORE_KEY, []);
  const have = new Set(state.chats.map(c => c.id));
  const extra = Array.isArray(legacy) ? legacy.filter(c => c && c.id && Array.isArray(c.messages) && !have.has(c.id)) : [];
  if (extra.length) { state.chats.push(...extra); if (await syncHistory()) { localStorage.removeItem(STORE_KEY); toast(`Moved ${extra.length} chat${extra.length === 1 ? "" : "s"} into the history folder`); } }
  else if (Array.isArray(legacy) && legacy.length) localStorage.removeItem(STORE_KEY);
}
async function loadFolders() {
  try {
    const res = await fetch("/api/folders");
    if (!res.ok) throw new Error("Could not load folders");
    const data = await res.json();
    state.folders = Array.isArray(data.folders) ? data.folders : [];
  } catch (e) { state.folders = []; toast("Could not load folders: " + e.message); }
}
async function saveFolders() {
  const res = await fetch("/api/folders", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folders: state.folders }) });
  if (!res.ok) { const data = await res.json().catch(() => ({})); throw new Error(data.error || "Could not save folders"); }
}
function saveChats() { persist(); renderChatList(); }
const savePrefs = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
const currentChat = () => state.chats.find(c => c.id === state.current);
const touch = chat => { chat.updated = Date.now(); };

/* ---------------------------------------------------------------
   Toast and menus
---------------------------------------------------------------- */
let toastTimer = 0;
function toast(text, actionLabel, action) {
  const t = $("toast"); t.innerHTML = ""; t.append(el("span", "", text));
  if (actionLabel) { const b = el("button", "", actionLabel); b.onclick = () => { action(); t.hidden = true; }; t.append(b); }
  t.hidden = false; clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, actionLabel ? 7000 : 2600);
}

function closeMenu() {
  const m = $("menu"); if (m.hidden) return;
  m.hidden = true;
  if (state.menuAnchor) state.menuAnchor.removeAttribute("aria-expanded");
  state.menuAnchor = null;
}
function openMenu(anchor, items, opts = {}) {
  if (state.menuAnchor === anchor && !$("menu").hidden) { closeMenu(); return; }
  closeMenu();
  const m = $("menu"); m.innerHTML = "";
  items.forEach(it => {
    if (it.separator) { m.append(el("div", "menu-sep")); return; }
    if (it.heading) { m.append(el("div", "menu-heading", it.heading)); return; }
    const b = el("button", "menu-item" + (it.danger ? " danger" : "")); b.type = "button"; b.setAttribute("role", "menuitem");
    if (it.disabled) b.disabled = true;
    if (it.icon) { const i = el("span"); i.style.display = "contents"; i.innerHTML = svg(it.icon); b.append(i); }
    b.append(el("span", "menu-text", it.label));
    if (it.sub) b.append(el("span", "menu-sub", it.sub));
    if (it.checked) { const c = el("span"); c.style.display = "contents"; c.innerHTML = svg("check").replace("<svg", '<svg class="menu-check"'); b.append(c); }
    b.onclick = () => { closeMenu(); it.onClick && it.onClick(); };
    m.append(b);
  });
  m.style.minWidth = (opts.minWidth || 200) + "px";
  m.hidden = false;
  const r = anchor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
  let left = opts.align === "right" ? r.right - mw : r.left;
  left = Math.max(8, Math.min(left, innerWidth - mw - 8));
  let top = opts.up ? r.top - mh - 8 : r.bottom + 8;
  top = Math.max(8, Math.min(top, innerHeight - mh - 8));
  m.style.left = left + "px"; m.style.top = top + "px";
  anchor.setAttribute("aria-expanded", "true");
  state.menuAnchor = anchor;
  (m.querySelector(".menu-item:not([disabled])"))?.focus({ preventScroll: true });
}
document.addEventListener("pointerdown", e => {
  if ($("menu").hidden) return;
  if ($("menu").contains(e.target) || (state.menuAnchor && state.menuAnchor.contains(e.target))) return;
  closeMenu();
});

/* ---------------------------------------------------------------
   Sidebar
---------------------------------------------------------------- */
function applySidebar() {
  const app = $("app");
  if (mobileQuery.matches) { app.classList.remove("collapsed"); return; }
  app.classList.remove("drawer-open");
  app.classList.toggle("collapsed", !prefs.sidebar);
}
function toggleSidebar(force) {
  const app = $("app");
  if (mobileQuery.matches) {
    app.classList.toggle("drawer-open", force ?? !app.classList.contains("drawer-open"));
  } else {
    prefs.sidebar = force ?? !prefs.sidebar; savePrefs(); applySidebar();
  }
}
/* Drag the sidebar's right edge to resize it. The width is remembered. */
const SIDE_MIN = 200, SIDE_DEFAULT = 272;
const sideMax = () => Math.max(SIDE_MIN + 40, Math.min(560, Math.round(innerWidth * 0.5)));
const closeDrawer = () => { if (mobileQuery.matches) $("app").classList.remove("drawer-open"); };
mobileQuery.addEventListener("change", applySidebar);

/* ---------------------------------------------------------------
   Chat list (grouped by date, searchable, rename and delete)
---------------------------------------------------------------- */
function dateGroup(ts) {
  if (!ts) return "Older";
  const n = new Date(), start = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime(), day = 864e5;
  if (ts >= start) return "Today";
  if (ts >= start - day) return "Yesterday";
  if (ts >= start - 7 * day) return "Previous 7 days";
  if (ts >= start - 30 * day) return "Previous 30 days";
  return "Older";
}
function renderChatList() {
  const list = $("chatList"); list.innerHTML = "";
  const q = state.query.trim().toLowerCase();
  const matches = c => !q || (c.title || "").toLowerCase().includes(q) || c.messages.some(m => (m.content || "").toLowerCase().includes(q));
  const sorted = state.chats.filter(c => !c.temp && matches(c)).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updated || 0) - (a.updated || 0));
  const appendChat = (c, host = list) => {
    const item = el("div", "chat-item" + (c.id === state.current ? " active" : ""));
    if (state.renameId === c.id) {
      const input = el("input", "rename-input"); input.value = c.title; input.maxLength = 120; input.setAttribute("aria-label", "Chat name");
      let done = false;
      const finish = save => {
        if (done) return; done = true;
        const v = input.value.trim(); state.renameId = null;
        if (save && v) { c.title = v; persist(); }
        renderChatList(); renderHeader();
      };
      input.onkeydown = e => { if (e.key === "Enter") finish(true); else if (e.key === "Escape") finish(false); };
      input.onblur = () => finish(true);
      item.append(input); host.append(item); requestAnimationFrame(() => { input.focus(); input.select(); }); return;
    }
    const open = el("button", "chat-open", c.title || "New chat"); open.title = c.title || "New chat";
    open.onclick = () => { selectChat(c.id); closeDrawer(); };
    item.draggable = true;
    item.addEventListener("dragstart", e => { e.dataTransfer.setData("text/chat-id", c.id); e.dataTransfer.effectAllowed = "move"; });
    const actions = el("div", "chat-actions");
    const more = el("button", "mini"); more.innerHTML = svg("more"); more.title = "Chat actions"; more.setAttribute("aria-label", "Chat actions");
    more.onclick = e => {
      e.stopPropagation();
      const choices = [
        { label: c.pinned ? "Unpin chat" : "Pin chat", icon: "pin", checked: !!c.pinned, onClick: () => { c.pinned = !c.pinned; saveChats(); } },
        { label: "Rename", icon: "edit", onClick: () => { state.renameId = c.id; renderChatList(); } },
        ...moveChoices(c),
        { separator: true },
        { label: "Delete chat", icon: "trash", danger: true, onClick: () => deleteChat(c.id) }
      ];
      openMenu(more, choices, { align: "right", minWidth: 190 });
    };
    actions.append(more); item.append(open, actions); host.append(item);
    if (host.classList.contains("project-section")) {
      const mark = el("span", "chat-mark"); mark.innerHTML = svg(c.pinned ? "pin" : "chat"); item.prepend(mark);
    }
  };

  const iconBtn = (cls, icon, label, fn) => {
    const btn = el("button", cls); btn.type = "button"; btn.innerHTML = svg(icon);
    btn.title = label; btn.setAttribute("aria-label", label); btn.onclick = fn; return btn;
  };
  const head = el("div", "projects-heading");
  head.append(el("span", "projects-heading-label", "Folders"), iconBtn("icon-btn projects-add", "folderPlus", "New folder", () => openFolderDialog()));
  if (!q) list.append(head);
  state.folders.forEach(folder => {
    const chats = sorted.filter(c => c.folderId === folder.id);
    if (q && !chats.length) return;
    const closed = !q && folder.collapsed;
    const section = el("div", "folder-section project-section" + (closed ? " collapsed" : ""));
    const row = el("div", "folder-heading project-heading");
    const toggle = el("button", "folder-toggle project-toggle"); toggle.type = "button"; toggle.title = folder.name;
    toggle.setAttribute("aria-expanded", String(!closed));
    toggle.innerHTML = svg("chevronUp") + svg("folder");
    toggle.append(el("span", "folder-name", folder.name), el("span", "folder-count", String(chats.length)));
    toggle.onclick = () => { folder.collapsed = !folder.collapsed; renderChatList(); saveFolders().catch(e => toast(e.message)); };
    const actions = el("div", "folder-actions project-actions");
    const more = iconBtn("mini project-more", "more", "Folder actions", e => {
      e.stopPropagation();
      openMenu(more, [
        { label: "Rename", icon: "edit", onClick: () => openFolderDialog(folder.id) },
        { label: "Delete folder", icon: "trash", danger: true, onClick: () => deleteFolder(folder) }
      ], { align: "right", minWidth: 180 });
    });
    actions.append(iconBtn("mini folder-add-chat", "plus", "New chat in this folder", () => newChat(folder.id)), more);
    row.append(toggle, actions); section.append(row);
    if (!closed) {
      chats.forEach(c => appendChat(c, section));
      if (!chats.length) section.append(el("div", "folder-empty", "Drag a chat here"));
    }
    folderDrop(section, folder.id);
    list.append(section);
  });

  const loose = sorted.filter(c => !state.folders.some(f => f.id === c.folderId));
  if (loose.length || (!q && state.folders.length)) {
    const area = el("div");
    area.append(el("div", "group-label", "Chats"));
    let group = "";
    loose.forEach(c => {
      const g = c.pinned ? "Pinned" : dateGroup(c.updated);
      if (g !== group) { group = g; area.append(el("div", "group-label date-label", g)); }
      appendChat(c, area);
    });
    folderDrop(area, null);
    list.append(area);
  }
  if (!sorted.length && (q || !state.folders.length)) list.append(el("div", "empty-list", q ? "No chats match your search." : "Your chats will appear here."));
}

function moveChat(id, folderId) {
  const c = state.chats.find(x => x.id === id);
  if (!c || (c.folderId || null) === folderId) return;
  if (folderId) c.folderId = folderId; else delete c.folderId;
  const folder = state.folders.find(f => f.id === folderId);
  if (folder?.collapsed) { folder.collapsed = false; saveFolders().catch(e => toast(e.message)); }
  saveChats(); toast(folder ? `Moved to ${folder.name}` : "Removed from folder");
}
function moveChoices(c) {
  if (c.temp) return [];
  const inFolder = state.folders.some(f => f.id === c.folderId);
  const items = state.folders.filter(f => f.id !== c.folderId)
    .map(f => ({ label: f.name, icon: "folder", onClick: () => moveChat(c.id, f.id) }));
  if (inFolder) items.push({ label: "Remove from folder", icon: "close", onClick: () => moveChat(c.id, null) });
  return items.length ? [{ separator: true }, { heading: "Move to" }, ...items] : [];
}
function askConfirm(title, text, action) {
  const d = $("confirmDialog");
  $("confirmTitle").textContent = title; $("confirmText").textContent = text; $("confirmOk").textContent = action;
  d.returnValue = ""; d.showModal();
  return new Promise(resolve => d.addEventListener("close", () => resolve(d.returnValue === "ok"), { once: true }));
}
async function deleteFolder(folder) {
  if (!await askConfirm(`Delete "${folder.name}"?`, "Are you sure you want to delete this folder? The chats inside it are kept.", "Delete folder")) return;
  const before = state.folders;
  state.folders = before.filter(f => f.id !== folder.id);
  try { await saveFolders(); }
  catch (e) { state.folders = before; toast("Could not delete folder: " + e.message); return; }
  state.chats.forEach(c => { if (c.folderId === folder.id) delete c.folderId; });
  saveChats();
}
function folderDrop(node, folderId) {
  node.addEventListener("dragover", e => { if (!e.dataTransfer.types.includes("text/chat-id")) return; e.preventDefault(); node.classList.add("drop-over"); });
  node.addEventListener("dragleave", e => { if (!node.contains(e.relatedTarget)) node.classList.remove("drop-over"); });
  node.addEventListener("drop", e => {
    const id = e.dataTransfer.getData("text/chat-id"); if (!id) return;
    e.preventDefault(); e.stopPropagation(); node.classList.remove("drop-over"); moveChat(id, folderId);
  });
}

function selectChat(id) {
  if (id === state.current) return;
  if (state.busy) state.controller?.abort();
  state.current = id;
  const c = currentChat();
  if (c && c.model && state.models.some(m => m.name === c.model)) setModel(c.model, false);
  renderAll(); $("promptInput").focus();
}
function newChat(folderId = null) {
  if (state.busy) state.controller?.abort();
  pickWelcome();
  if (folderId && state.folders.some(f => f.id === folderId)) {
    const chat = { id: crypto.randomUUID(), title: "New chat", model: state.model, messages: [], updated: Date.now(), folderId };
    state.chats.unshift(chat);
    state.current = chat.id;
    saveChats();
    const folder = state.folders.find(f => f.id === folderId);
    if (folder?.collapsed) { folder.collapsed = false; saveFolders().catch(e => toast(e.message)); }
  } else {
    state.current = null;
  }
  $("promptInput").value = ""; resizeInput();
  state.attachments = []; renderAttachments();
  updateSend();
  renderAll(); closeDrawer(); $("promptInput").focus();
}
function deleteChat(id) {
  const idx = state.chats.findIndex(c => c.id === id); if (idx < 0) return;
  if (id === state.current && state.busy) state.controller?.abort();
  const [removed] = state.chats.splice(idx, 1);
  if (id === state.current) state.current = null;
  saveChats(); renderAll();
  toast("Chat deleted", "Undo", () => {
    state.chats.splice(Math.min(idx, state.chats.length), 0, removed);
    saveChats();
  });
}
function duplicateCurrent() {
  const c = currentChat(); if (!c) return;
  const copy = JSON.parse(JSON.stringify(c));
  copy.id = crypto.randomUUID(); copy.title = c.title + " (copy)"; copy.pinned = false; touch(copy);
  state.chats.unshift(copy); state.current = copy.id; saveChats(); renderAll(); toast("Chat duplicated");
}
function togglePin() { const c = currentChat(); if (!c) return; c.pinned = !c.pinned; saveChats(); toast(c.pinned ? "Chat pinned" : "Chat unpinned"); }
function deleteCurrent() { if (state.current) deleteChat(state.current); }
function clearCurrent() {
  const c = currentChat(); if (!c || !c.messages.length) return;
  if (state.busy) state.controller?.abort();
  const backup = c.messages.slice(), title = c.title;
  c.messages = []; c.title = "New chat"; touch(c); saveChats(); renderAll();
  toast("Messages cleared", "Undo", () => { c.messages = backup; c.title = title; touch(c); saveChats(); renderAll(); });
}

/* ---------------------------------------------------------------
   Markdown rendering
---------------------------------------------------------------- */
function escapeHtml(s) { return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
if (window.DOMPurify) {
  DOMPurify.addHook("afterSanitizeAttributes", n => { if (n.tagName === "A") { n.setAttribute("target", "_blank"); n.setAttribute("rel", "noopener noreferrer"); } });
}
/* Small built-in renderer, used only when the Markdown library can't be loaded (e.g. offline). */
function inlineMd(t) {
  t = escapeHtml(t);
  const codes = []; t = t.replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return "\u0000" + (codes.length - 1) + "\u0000"; });
  t = t.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
       .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => "<code>" + codes[+i] + "</code>");
}
function fallbackMarkdown(text) {
  const lines = text.replace(/\r/g, "").split("\n"), out = []; let i = 0;
  while (i < lines.length) {
    const line = lines[i], fence = line.match(/^```\s*([\w+#-]*)/);
    if (fence) {
      const buf = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++; out.push(`<pre><code${fence[1] ? ` class="language-${fence[1]}"` : ""}>${escapeHtml(buf.join("\n"))}</code></pre>`); continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) { out.push(`<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`); i++; continue; }
    const li = line.match(/^\s*([-*]|\d+\.)\s+/);
    if (li) {
      const tag = /\d/.test(li[1]) ? "ol" : "ul", items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push("<li>" + inlineMd(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, "")) + "</li>");
      out.push(`<${tag}>${items.join("")}</${tag}>`); continue;
    }
    if (!line.trim()) { i++; continue; }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^```|^#{1,4}\s|^\s*([-*]|\d+\.)\s+/.test(lines[i])) para.push(inlineMd(lines[i++]));
    out.push("<p>" + para.join("<br>") + "</p>");
  }
  return out.join("");
}
function renderAnswer(text) {
  /* Reasoning models wrap their thinking in <think>…</think>; show it as a collapsed block. */
  const parts = []; let rest = text;
  const re = /<think>([\s\S]*?)(<\/think>|$)/;
  let m;
  while ((m = re.exec(rest))) {
    if (m.index) parts.push({ md: rest.slice(0, m.index) });
    parts.push({ think: m[1].trim(), open: !m[2] });
    rest = rest.slice(m.index + m[0].length);
  }
  if (rest) parts.push({ md: rest });
  return parts.map(p => p.md != null ? renderMarkdown(p.md)
    : `<details class="think"${p.open ? " open" : ""}><summary>${p.open ? "Thinking…" : "Thought process"}</summary><div>${escapeHtml(p.think).replace(/\n/g, "<br>")}</div></details>`).join("");
}
function renderMarkdown(text) {
  if (window.marked && window.DOMPurify) return DOMPurify.sanitize(marked.parse(text, { gfm: true, breaks: true }));
  return fallbackMarkdown(text);
}
function flashIcon(btn) {
  const old = btn.innerHTML; btn.innerHTML = svg("check");
  setTimeout(() => { btn.innerHTML = old; }, 1300);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const t = el("textarea"); t.value = text; t.style.position = "fixed"; t.style.opacity = "0"; document.body.append(t); t.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch {} t.remove(); return ok;
  }
}
function guessCodeLanguage(code) {
  const s = code.trim();
  if (/^(\{|\[)[\s\S]*(\}|\])$/.test(s) && /"\s*:/.test(s)) return "json";
  if (/^<(!doctype|html|head|body|div|[a-z]+[\s>])/i.test(s)) return "html";
  if (/^\s*(from\s+\w+\s+import|import\s+\w+|def\s+\w+|class\s+\w+|print\s*\()/m.test(s)) return "python";
  if (/^\s*(const|let|var|function|async function|import .* from|console\.)/m.test(s)) return "javascript";
  if (/^\s*(#![^\n]*(bash|sh)|sudo\s|apt\s|echo\s|cd\s|ls\s)/m.test(s)) return "bash";
  if (/^\s*(SELECT|INSERT|UPDATE|CREATE TABLE)\b/im.test(s)) return "sql";
  return "Code";
}
function fallbackHighlight(code, lang) {
  const language = (lang || "").toLowerCase();
  const sets = {
    python: "and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self",
    javascript: "async await break case catch class const continue debugger default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield",
    typescript: "abstract any as async await boolean break case catch class const continue declare default delete do else enum export extends false finally for from function if implements import in infer interface is keyof let namespace never new null number object of private protected public readonly return static string super switch this throw true try type typeof undefined var void while",
    bash: "if then else elif fi for while do done case esac function in export local readonly return",
    sql: "SELECT FROM WHERE AND OR NOT NULL INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE ALTER DROP JOIN LEFT RIGHT INNER OUTER ON AS GROUP BY ORDER HAVING LIMIT DISTINCT",
    json: "true false null"
  };
  const keywords = new Set((sets[language] || sets.javascript).split(/\s+/));
  const tokenRe = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*|`(?:\\.|[^`])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*\b)/g;
  let out = "", last = 0, m;
  while ((m = tokenRe.exec(code))) {
    out += escapeHtml(code.slice(last, m.index));
    const t = m[0]; let cls = "";
    if (/^(\/\*|\/\/|#)/.test(t)) cls = "tok-comment";
    else if (/^[`"']/.test(t)) cls = "tok-string";
    else if (/^\d/.test(t)) cls = "tok-number";
    else if (keywords.has(t) || keywords.has(t.toLowerCase())) cls = "tok-keyword";
    else if (/^[A-Za-z_$][\w$]*$/.test(t) && /^\s*\(/.test(code.slice(tokenRe.lastIndex))) cls = "tok-function";
    out += cls ? `<span class="${cls}">${escapeHtml(t)}</span>` : escapeHtml(t);
    last = tokenRe.lastIndex;
  }
  return out + escapeHtml(code.slice(last));
}
function enhanceCode(container) {
  container.querySelectorAll("table").forEach(t => { const w = el("div", "table-wrap"); t.parentNode.insertBefore(w, t); w.append(t); });
  container.querySelectorAll("pre").forEach(pre => {
    const code = pre.querySelector("code"); if (!code || pre.parentNode.classList.contains("code-wrap")) return;
    let lang = (code.className.match(/language-([\w+#-]+)/) || [])[1] || "";
    if (!lang || lang === "text" || lang === "plaintext") lang = guessCodeLanguage(code.textContent) || lang;
    const original = code.textContent;
    let highlighted = false;
    if (window.hljs && !code.dataset.highlighted) {
      try {
        if (lang && lang !== "Code" && hljs.getLanguage(lang)) hljs.highlightElement(code);
        else if (lang === "Code") hljs.highlightElement(code);
        highlighted = !!code.querySelector("span");
      } catch {}
    }
    if (!highlighted && lang && lang !== "Code") code.innerHTML = fallbackHighlight(original, lang);
    const label = lang && lang !== "Code" ? lang : "Code";
    const wrap = el("div", "code-wrap"), head = el("div", "code-head");
    const copy = el("button", "copy-code"); copy.type = "button"; copy.innerHTML = svg("copy") + "<span>Copy</span>";
    copy.onclick = async () => { if (await copyText(original)) flashIcon(copy); };
    head.append(el("span", "", label), copy);
    pre.parentNode.insertBefore(wrap, pre); wrap.append(head, pre);
  });
}
function actBtn(icon, label, fn) {
  const b = el("button", "act"); b.type = "button"; b.title = label; b.setAttribute("aria-label", label); b.innerHTML = svg(icon);
  b.onclick = () => fn(b); return b;
}
/* ---- attachments: stored on the message, shown as cards, sent to the model but never pasted into the visible prompt ---- */
const fileSize = b => b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : b >= 1024 ? Math.round(b / 1024) + " KB" : (b || 0) + " B";
const fileExt = name => (name.includes(".") ? name.split(".").pop() : "txt").toLowerCase();
const countLines = t => t ? t.split("\n").length : 0;
function messageFiles(m) {
  const out = (m.attachments || []).map(a => ({ ...a }));
  (m.images || []).forEach((b64, n) => { if (!(m.attachments || []).some(a => a.kind === "image" && a.base64 === b64)) out.push({ kind: "image", name: `image-${n + 1}.png`, base64: b64 }); });
  return out;
}
function attachmentCard(a) {
  if (a.kind === "image") {
    const card = el("figure", "file-card file-image");
    const img = el("img"); img.src = "data:image/png;base64," + a.base64; img.alt = a.name; img.loading = "lazy";
    const cap = el("figcaption", "", a.name + (a.size ? " · " + fileSize(a.size) : ""));
    card.append(img, cap); return card;
  }
  const card = el("div", "file-card");
  const head = el("div", "file-head");
  head.append(el("span", "file-badge", fileExt(a.name).toUpperCase().slice(0, 4)));
  const info = el("div", "file-info");
  info.append(el("span", "file-name", a.name), el("span", "file-meta", [fileSize(a.size || (a.text || "").length), countLines(a.text) + " lines", "sent to the model"].join(" · ")));
  head.append(info);
  const tog = el("button", "file-toggle", "Preview"); tog.type = "button"; tog.setAttribute("aria-expanded", "false");
  head.append(tog); card.append(head);
  tog.onclick = () => {
    let pre = card.querySelector(".file-preview");
    if (pre) { pre.remove(); tog.textContent = "Preview"; tog.setAttribute("aria-expanded", "false"); return; }
    pre = el("pre", "file-preview"); const lines = (a.text || "").split("\n");
    pre.textContent = lines.slice(0, 60).join("\n") + (lines.length > 60 ? `\n… ${lines.length - 60} more lines` : "");
    card.append(pre); tog.textContent = "Hide"; tog.setAttribute("aria-expanded", "true");
  };
  return card;
}

function buildMessage(chat, m, i) {
  const last = i === chat.messages.length - 1;
  const row = el("article", "message " + m.role + (last ? " last" : ""));
  const actions = el("div", "actions");
  const copy = actBtn("copy", "Copy", async b => { if (await copyText(m.content)) flashIcon(b); });
  if (m.role === "user") {
    const files = messageFiles(m);
    if (files.length) { const strip = el("div", "msg-files"); files.forEach(f => strip.append(attachmentCard(f))); row.append(strip); }
    if (m.content) row.append(el("div", "bubble", m.content));
    actions.append(copy, actBtn("edit", "Edit and resend", () => editMessage(i)));
  } else {
    const c = el("div", "message-content"); c.innerHTML = renderAnswer(m.content); enhanceCode(c);
    row.append(c);
    if (Array.isArray(m.logprobs) && m.logprobs.length) {
      const details = el("details", "logprobs-view"); details.append(el("summary", "", `Token probabilities · ${m.logprobs.length} tokens`));
      const list = el("div", "logprob-list");
      m.logprobs.forEach(item => {
        const line = el("div", "logprob-line");
        const token = el("code", "logprob-token", item.token ?? "");
        const probability = Number.isFinite(Number(item.logprob)) ? (Math.exp(Number(item.logprob)) * 100).toFixed(2) + "%" : "—";
        line.append(token, el("span", "logprob-value", probability));
        const alternatives = Array.isArray(item.top_logprobs) ? item.top_logprobs : [];
        if (alternatives.length) {
          const alt = el("div", "logprob-alternatives");
          alternatives.forEach(option => {
            const pct = Number.isFinite(Number(option.logprob)) ? (Math.exp(Number(option.logprob)) * 100).toFixed(2) + "%" : "—";
            alt.append(el("span", "logprob-alt", `${option.token ?? ""} · ${pct}`));
          });
          line.append(alt);
        }
        list.append(line);
      });
      details.append(list); row.append(details);
    }
    actions.append(copy);
    if (last) actions.append(actBtn("refresh", "Regenerate", () => regenerate()));
    if (m.stats) actions.append(el("span", "stat", m.stats));
  }
  row.append(actions); return row;
}
function renderHeader() {
  const c = currentChat();
  $("chatTitle").textContent = c ? (c.temp ? "Temporary chat (not saved)" : c.title) : "";
  document.title = c ? c.title + " · Simple WebUI" : "Simple WebUI";
  $("chatTitle").classList.toggle("clickable", !!c);
  $("chatTitle").tabIndex = c ? 0 : -1;
  $("chatTitle").title = c ? "Chat options" : "";
}
function renderMessages() {
  const chat = currentChat(), box = $("messages"); box.innerHTML = "";
  $("conversation").classList.toggle("empty", !(chat && chat.messages.length));
  if (chat) chat.messages.forEach((m, i) => box.append(buildMessage(chat, m, i)));
  scrollBottom(true);
}
function renderAll() { state.queue = state.queue.filter(q => q.chatId === null || state.chats.some(x => x.id === q.chatId)); state.chats = state.chats.filter(c => !c.temp || c.id === state.current); $("tempChat").classList.toggle("on", !!currentChat()?.temp); $("tempChat").setAttribute("aria-pressed", String(!!currentChat()?.temp)); renderChatList(); renderHeader(); renderMessages(); markRunning(); updateScrollBtn(); renderQueue(); drainQueue(); }

const conv = () => $("conversation");
const nearBottom = () => conv().scrollHeight - conv().scrollTop - conv().clientHeight < 140;
function scrollBottom(instant) {
  const c = conv(); if (instant) c.style.scrollBehavior = "auto";
  c.scrollTop = c.scrollHeight; if (instant) requestAnimationFrame(() => { c.style.scrollBehavior = ""; });
}
function updateScrollBtn() { $("scrollDown").hidden = nearBottom() || $("conversation").classList.contains("empty"); }
conv().addEventListener("scroll", updateScrollBtn, { passive: true });
$("scrollDown").onclick = () => { scrollBottom(false); };

/* ---------------------------------------------------------------
   Models
---------------------------------------------------------------- */
const fmtSize = b => b ? (b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : Math.round(b / 1e6) + " MB") : "";
function updateModelButton() {
  $("modelLabel").textContent = state.model || (state.models.length ? "Choose a model" : "No model");
  $("modelBtn").title = state.model ? "Model: " + state.model : "Choose model";
}
function setModel(name, remember = true) {
  state.model = name; updateModelButton(); updateModelCtl();
  if (remember) { prefs.model = name; savePrefs(); const c = currentChat(); if (c) { c.model = name; persist(); } }
  updateSend();
}
function showModelMenu() {
  closeGenerationPanel();
  const items = state.models.length
    ? state.models.map(m => ({ label: m.name, sub: fmtSize(m.size), checked: m.name === state.model, onClick: () => setModel(m.name) }))
    : [{ label: "No models found", disabled: true }];
  items.push({ separator: true }, { label: "Discover & download models", icon: "download", onClick: () => window.ModelHub && ModelHub.open() },
    { label: "Refresh list", icon: "refresh", onClick: refreshModels });
  openMenu($("modelBtn"), items, { up: true, minWidth: 260 });
}
const isLoaded = name => !!name && state.running.some(r => r.name === name);
function updateModelCtl() {
  const loaded = isLoaded(state.model), has = !!state.model;
  $("modelCtl").hidden = !has;
  $("modelStatus").className = "status-dot" + (state.ctlBusy ? " busy" : loaded ? " on" : "");
  const run = state.running.find(r => r.name === state.model);
  $("modelStatus").title = state.ctlBusy ? "Working…" : loaded ? "Loaded in memory" + (run?.size ? " · " + fmtSize(run.size) : "") : "Not loaded";
  const button = $("modelPowerBtn");
  button.disabled = state.ctlBusy || state.busy || !has;
  button.classList.toggle("is-stop", loaded);
  $("modelPowerLabel").textContent = state.ctlBusy ? (loaded ? "Stopping…" : "Starting…") : loaded ? "Stop" : "Start";
  button.title = loaded ? "Stop and unload model from memory" : "Start and load model into memory";
  button.setAttribute("aria-label", loaded ? "Stop model" : "Start model");
  if (loaded) {
    state.modelNotice = false;
    clearTimeout(modelNoticeTimer);
    modelNoticeTimer = 0;
  }
  const notice = $("modelRequiredNotice");
  if (notice) {
    notice.hidden = !state.modelNotice || loaded || !has;
    $("modelRequiredText").textContent = has
      ? `Select Start next to “${state.model}” before sending a prompt.`
      : "Choose an available model, then start it before sending a prompt.";
  }
}
async function refreshRunning() {
  if (!state.user) return;
  try {
    const res = await fetch("/api/running"), data = await res.json();
    if (res.ok) state.running = data.models || [];
  } catch { state.running = []; }
  updateModelCtl();
}
function requestRunnerOptions() {
  const all = requestOptions(), keys = ["num_ctx", "num_batch", "num_gpu", "main_gpu", "num_thread", "draft_num_predict", "use_mmap"];
  return Object.fromEntries(keys.filter(key => Object.hasOwn(all, key)).map(key => [key, all[key]]));
}
async function modelAction(kind, model, options = null) {
  const body = { model };
  if (kind === "load" && options && Object.keys(options).length) body.options = options;
  const res = await fetch("/api/" + kind, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) { let e = "Request failed"; try { e = (await res.json()).error || e; } catch {} throw new Error(e); }
  return res.json().catch(() => ({}));
}
async function toggleModelPower() {
  const model = state.model;
  if (!model || state.ctlBusy || state.busy) return;
  const wasLoaded = isLoaded(model);
  state.ctlBusy = true; updateModelCtl();
  try {
    await modelAction(wasLoaded ? "unload" : "load", model, wasLoaded ? null : requestRunnerOptions());
    await refreshRunning();
    toast(wasLoaded ? `${model} stopped and unloaded` : `${model} started and loaded`);
  } catch (e) {
    toast(`Could not ${wasLoaded ? "stop" : "start"} model: ` + e.message);
  } finally {
    state.ctlBusy = false;
    await refreshRunning();
  }
}
$("modelPowerBtn").onclick = toggleModelPower;
setInterval(() => { if (state.user && !document.hidden && !state.ctlBusy) refreshRunning(); }, 8000);
document.addEventListener("visibilitychange", () => { if (state.user && !document.hidden) refreshRunning(); });

async function refreshModels() {
  $("connectionText").textContent = "Connecting…"; $("connectionDot").className = "dot";
  try {
    const res = await fetch("/api/models"), data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load models");
    state.models = data.models;
    if (!state.models.some(m => m.name === state.model)) {
      const preferred = [prefs.model, currentChat()?.model].find(n => n && state.models.some(m => m.name === n));
      state.model = preferred || state.models[0]?.name || "";
    }
    const n = state.models.length;
    $("connectionText").textContent = n ? `Connected · ${n} model${n === 1 ? "" : "s"}` : "Connected · no models";
    $("connectionDot").className = "dot" + (n ? " online" : "");
  } catch (e) {
    state.models = []; state.model = "";
    $("connectionText").textContent = "Not connected"; $("connectionDot").className = "dot error"; console.error(e);
  }
  updateModelButton(); updateSend(); await refreshRunning();
}

/* ---------------------------------------------------------------
   Attachments
---------------------------------------------------------------- */
const MAX_FILE = 10 * 1024 * 1024;   // 10 MB
const MAX_ATTACH = 5;
const IMAGE_RE = /^image\/(png|jpe?g|webp|gif)$/i;
const TEXT_EXT_RE = /\.(txt|md|markdown|py|js|ts|jsx|tsx|css|html|json|csv|yaml|yml|sh|toml|ini|log|c|h|cpp|rs|go|java|rb|php|sql)$/i;

function downscaleImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const max = 1600;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      const mime = IMAGE_RE.test(file.type) && file.type !== "image/gif" ? file.type : "image/png";
      const dataUrl = c.toDataURL(mime, 0.88);
      resolve(dataUrl.split(",")[1]);
    };
    img.onerror = () => reject(new Error("Could not decode image"));
    img.src = URL.createObjectURL(file);
  });
}

async function readAttachment(file) {
  if (file.size > MAX_FILE) throw new Error(`${file.name} is larger than 10 MB`);
  if (IMAGE_RE.test(file.type)) {
    const base64 = await downscaleImage(file);
    return { id: crypto.randomUUID(), name: file.name, kind: "image", base64, size: file.size };
  }
  if (TEXT_EXT_RE.test(file.name) || /^text\//.test(file.type)) {
    const text = await file.text();
    return { id: crypto.randomUUID(), name: file.name, kind: "text", text, size: file.size };
  }
  throw new Error(`${file.name}: unsupported type`);
}

async function addFiles(fileList) {
  const room = MAX_ATTACH - state.attachments.length;
  if (room <= 0) { toast(`Only ${MAX_ATTACH} attachments per message.`); return; }
  const files = [...fileList].slice(0, room);
  if (fileList.length > room) toast(`Only ${MAX_ATTACH} attachments per message.`);
  for (const f of files) {
    try { state.attachments.push(await readAttachment(f)); }
    catch (e) { toast(e.message); }
  }
  renderAttachments(); updateSend();
}

function renderAttachments() {
  const box = $("attachments");
  box.innerHTML = "";
  if (!state.attachments.length) { box.hidden = true; return; }
  box.hidden = false;
  state.attachments.forEach(a => {
    const chip = el("div", "attach-chip");
    if (a.kind === "image") {
      const img = el("img"); img.src = "data:image/png;base64," + a.base64; img.alt = a.name;
      chip.append(img);
    } else {
      chip.append(el("span", "attach-icon", (a.name.split(".").pop() || "TXT").toUpperCase().slice(0, 3)));
    }
    chip.append(el("span", "attach-name", a.name));
    const x = el("button", "attach-x", "×"); x.type = "button";
    x.title = "Remove"; x.setAttribute("aria-label", "Remove " + a.name);
    x.onclick = () => { state.attachments = state.attachments.filter(v => v.id !== a.id); renderAttachments(); updateSend(); };
    chip.append(x);
    box.append(chip);
  });
}

document.addEventListener("paste", e => {
  const files = [...(e.clipboardData?.files || [])].filter(f => IMAGE_RE.test(f.type));
  if (files.length) { e.preventDefault(); addFiles(files); }
});
let dragDepth = 0;
const dropTarget = () => $("app");
window.addEventListener("dragenter", e => { if (e.dataTransfer?.types?.includes("Files")) { dragDepth++; dropTarget().classList.add("dragging"); } });
window.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dropTarget().classList.remove("dragging"); });
window.addEventListener("dragover", e => { if (e.dataTransfer?.types?.includes("Files")) e.preventDefault(); });
window.addEventListener("drop", e => {
  if (!e.dataTransfer?.files?.length) return;
  e.preventDefault(); dragDepth = 0; dropTarget().classList.remove("dragging"); addFiles(e.dataTransfer.files);
});
$("fileInput").addEventListener("change", e => { addFiles(e.target.files); e.target.value = ""; });

/* ---------------------------------------------------------------
   Generation
---------------------------------------------------------------- */
function updateSend() {
  const b = $("sendButton");
  const stop = state.busy && !$("promptInput").value.trim() && !state.attachments.length;
  b.innerHTML = svg(stop ? "stop" : "arrowUp");
  b.title = stop ? "Stop generating (Esc)" : state.busy ? "Add to queue" : "Send message";
  b.setAttribute("aria-label", b.title);
  const canSend = $("promptInput").value.trim() || state.attachments.length > 0;
  b.disabled = !state.busy && (!canSend || !state.model);
}
function markRunning() {
  const users = $("messages").querySelectorAll(".message.user");
  users.forEach((m, i) => m.classList.toggle("running", state.busy && i === users.length - 1));
}
function setBusy(v) { state.busy = v; markRunning(); updateSend(); updateModelCtl(); }

function requestMessages(chat) {
  const msgs = chat.messages.map(({ role, content, images, attachments }) => {
    let text = content;
    const files = (attachments || []).filter(a => a.kind === "text");
    if (files.length) text += (text ? "\n\n" : "") + files.map(a => `[Attached file: ${a.name}]\n\`\`\`${fileExt(a.name)}\n${a.text}\n\`\`\``).join("\n\n");
    const m = { role, content: text };
    const imgs = [...(images || []), ...(attachments || []).filter(a => a.kind === "image").map(a => a.base64)];
    if (imgs.length) m.images = [...new Set(imgs)];
    return m;
  });
  return settings.system.trim()
    ? [{ role: "system", content: settings.system.trim() }, ...msgs]
    : msgs;
}
function requestOptions() {
  const o = {};
  const numeric = { temperature: "temperature", num_ctx: "numCtx", top_p: "topP", num_predict: "maxTokens" };
  for (const [apiKey, settingKey] of Object.entries(numeric)) {
    const value = settings[settingKey];
    if (value !== "" && value != null && Number.isFinite(Number(value))) o[apiKey] = Number(value);
  }
  return o;
}
function requestPayload(model, messages) {
  const payload = { model, messages, options: requestOptions() };
  if (settings.think !== "") payload.think = settings.think === "true" ? true : settings.think === "false" ? false : settings.think;
  return payload;
}

function clearComposer() {
  state.attachments = []; renderAttachments();
  $("promptInput").value = ""; resizeInput(); updateSend();
}
function renderQueue() {
  const box = $("queue"); box.innerHTML = "";
  state.queue.filter(q => q.chatId === state.current).forEach(q => {
    const row = el("div", "queue-item");
    const x = el("button"); x.type = "button"; x.innerHTML = svg("close"); x.title = "Remove from queue"; x.setAttribute("aria-label", x.title);
    x.onclick = () => { state.queue.splice(state.queue.indexOf(q), 1); renderQueue(); };
    const body = el("div", "queue-body");
    body.append(el("div", "queue-text", q.text || q.attachments.map(a => a.name).join(", ")), el("span", "queue-tag", "QUEUED"));
    row.append(body, x); box.append(row);
  });
}
function drainQueue() {
  if (state.busy || state.sending) return;
  const next = state.queue.find(q => q.chatId === state.current);
  if (next) sendMessage(next.text, next);
}
async function sendMessage(text, queued = null) {
  text = text.trim();
  const attachments = queued ? queued.attachments : state.attachments;
  const hasAttach = attachments.length > 0;
  if (!text && !hasAttach) return;
  if (!queued && (state.busy || state.sending || state.queue.some(q => q.chatId === state.current))) {
    state.queue.push({ chatId: state.current, text, attachments });
    clearComposer(); renderQueue(); scrollBottom(true); drainQueue(); return;
  }
  if (!state.model) { toast("No model available. Install a model on the server, then refresh the list."); return; }

  const target = state.current;
  state.sending = true;
  try { await refreshRunning(); } finally { state.sending = false; }
  if (state.current !== target) return;
  if (!isLoaded(state.model)) {
    state.modelNotice = true;
    updateModelCtl();
    clearTimeout(modelNoticeTimer);
    modelNoticeTimer = setTimeout(() => {
      state.modelNotice = false;
      modelNoticeTimer = 0;
      updateModelCtl();
    }, 3600);
    return;
  }

  let payload;
  try { payload = requestPayload(state.model, []); }
  catch (e) { toast(e.message); return; }

  let chat = currentChat();
  if (!chat) {
    chat = { id: crypto.randomUUID(), title: "New chat", model: state.model, messages: [], updated: Date.now() };
    state.chats.unshift(chat); state.current = chat.id;
    state.queue.forEach(q => { if (q.chatId === null) q.chatId = chat.id; });
  }

  const msg = { role: "user", content: text };
  if (attachments.length) msg.attachments = attachments.map(a => a.kind === "image"
    ? { kind: "image", name: a.name, size: a.size, base64: a.base64 }
    : { kind: "text", name: a.name, size: a.size, text: a.text });
  chat.messages.push(msg);

  if (chat.messages.length === 1) {
    const base = text || (attachments[0]?.name ?? "New chat");
    chat.title = base.replace(/\s+/g, " ").slice(0, 44) + (base.length > 44 ? "…" : "");
  }
  touch(chat); saveChats(); renderHeader();

  if (queued) { state.queue.splice(state.queue.indexOf(queued), 1); renderQueue(); }
  else clearComposer();
  payload.messages = requestMessages(chat);
  renderMessages(); await generate(chat, payload);
}
async function regenerate() {
  const chat = currentChat(); if (!chat || state.busy) return;
  if (chat.messages.at(-1)?.role === "assistant") chat.messages.pop();
  saveChats(); renderMessages();
  try { await generate(chat, requestPayload(state.model, requestMessages(chat))); } catch (e) { toast(e.message); }
}
function editMessage(i) {
  const chat = currentChat(); if (!chat || state.busy) return;
  const text = chat.messages[i].content;
  const files = messageFiles(chat.messages[i]).map(a => ({ ...a, id: crypto.randomUUID() }));
  chat.messages.splice(i); touch(chat); saveChats(); renderAll();
  state.attachments = files; renderAttachments();
  const t = $("promptInput"); t.value = text; resizeInput(); updateSend(); t.focus(); t.setSelectionRange(text.length, text.length);
}

async function generate(chat, preparedPayload = null) {
  if (state.busy) return;
  const model = state.model;
  if (!model) { toast("No model available. Install a model on the server, then refresh the list."); return; }
  chat.model = model; $("conversation").classList.remove("empty");
  setBusy(true);
  const live = () => state.current === chat.id;
  let row = null, contentEl = null, answer = "", stats = "", raf = 0, inThink = false, logprobs = [];
  if (live()) {
    row = el("article", "message assistant");
    row.innerHTML = '<div class="typing"><i></i><i></i><i></i></div>';
    $("messages").append(row); scrollBottom(true);
  }
  const paint = () => {
    raf = 0; if (!live() || !row) return;
    if (!contentEl) { row.querySelector(".typing")?.remove(); contentEl = el("div", "message-content"); row.prepend(contentEl); }
    const stick = nearBottom();
    contentEl.innerHTML = renderAnswer(answer);
    enhanceCode(contentEl);
    if (stick) scrollBottom(true);
  };
  const ctrl = state.controller = new AbortController();
  let failure = null;
  try {
    const res = await fetch("/api/chat", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal,
      body: JSON.stringify(preparedPayload || requestPayload(model, requestMessages(chat)))
    });
    if (!res.ok) { let err = "The request failed"; try { err = (await res.json()).error || err; } catch {} throw new Error(err); }
    const reader = res.body.getReader(), decoder = new TextDecoder(); let buffer = "";
    const handle = line => {
      if (!line.trim()) return;
      const item = JSON.parse(line); if (item.error) throw new Error(item.error);
      if (Array.isArray(item.logprobs) && item.logprobs.length) logprobs.push(...item.logprobs);
      if (item.message?.thinking) { if (!inThink) { answer += "<think>"; inThink = true; } answer += item.message.thinking; }
      if (item.message?.content) { if (inThink) { answer += "</think>\n\n"; inThink = false; } answer += item.message.content; }
      if (item.done && item.eval_count && item.eval_duration) {
        stats = `${item.eval_count} tokens · ${(item.eval_count / (item.eval_duration / 1e9)).toFixed(1)} tok/s`;
      }
      if (!raf) raf = requestAnimationFrame(paint);
    };
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n"); buffer = lines.pop(); lines.forEach(handle);
    }
    if (buffer.trim()) handle(buffer);
    if (inThink) { answer += "</think>"; inThink = false; }
    if (!answer.replace(/<\/?think>/g, "").trim()) answer = "(The model returned an empty response.)";
  } catch (e) {
    if (e.name !== "AbortError") failure = e;
  } finally {
    if (raf) cancelAnimationFrame(raf);
    if (answer) chat.messages.push({ role: "assistant", content: answer, model, ...(stats && { stats: model.split(":")[0] + " · " + stats }), ...(logprobs.length && { logprobs }) });
    touch(chat); state.controller = null; setBusy(false); refreshRunning();
    if (!failure) setTimeout(drainQueue);
    saveChats();
    if (live()) {
      renderMessages();
      if (failure) {
        const note = el("div", "notice"); note.append(el("span", "", "Something went wrong: " + failure.message));
        const retry = el("button", "", "Retry"); retry.type = "button"; retry.onclick = () => { note.remove(); generate(chat); };
        note.append(retry); $("messages").append(note); scrollBottom(true);
      }
    }
  }
}

/* ---------------------------------------------------------------
   Export / import
---------------------------------------------------------------- */
const slug = s => (s || "chat").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "chat";
const stamp = () => new Date().toISOString().slice(0, 10);
function download(name, text, mime) {
  const a = el("a"); a.href = URL.createObjectURL(new Blob([text], { type: mime + ";charset=utf-8" })); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const who = m => m.role === "user" ? "You" : "Assistant";
/* PDF is rendered from this Markdown, so both exports share one layout. */
function toMarkdown(c) {
  const head = [`# ${c.title.replace(/\s+/g, " ")}`,
    [c.model && `**Model:** ${c.model}`, `**Exported:** ${new Date().toLocaleString()}`, `**Messages:** ${c.messages.length}`].filter(Boolean).join("  \n")];
  const turns = c.messages.map(m => {
    let body = m.content.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trim();
    if ((body.match(/^```/gm) || []).length % 2) body += "\n```";
    const n = m.images?.length;
    if (n) body += `\n\n*${n} image attachment${n === 1 ? "" : "s"} not included*`;
    return `## ${who(m)}\n\n${body}`;
  });
  return [...head, ...turns].join("\n\n---\n\n").replace("\n\n---\n\n", "\n\n") + "\n";
}
function toPdf(markdown, filename) {
  if (!window.jspdf || !window.marked) { toast("PDF export needs an internet connection to load its library. Reload and try again."); return; }
  const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 56;
  let y = M;
  const room = h => { if (y + h > H - M) { doc.addPage(); y = M; } };
  const decode = s => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" }[e]));
  const plain = t => decode((t || []).map(x => x.type === "br" ? "\n" : x.type === "link" && x.href !== x.text ? `${plain(x.tokens)} (${x.href})` : x.tokens ? plain(x.tokens) : x.text || "").join(""));
  const write = (text, { size = 10.5, style = "normal", font = "helvetica", indent = 0, gap = 8, color = 30, fill = false } = {}) => {
    doc.setFont(font, style); doc.setFontSize(size);
    const lh = size * 1.45, pad = fill ? 8 : 0;
    doc.splitTextToSize(text.replace(/\t/g, "    "), W - 2 * M - indent - 2 * pad).forEach(line => {
      room(lh);
      if (fill) { doc.setFillColor(243); doc.rect(M + indent, y, W - 2 * M - indent, lh, "F"); }
      doc.setTextColor(color); doc.text(line, M + indent + pad, y + size); y += lh;
    });
    y += gap;
  };
  const blocks = (tokens, indent = 0) => tokens.forEach(t => {
    if (t.type === "heading") { room(48); y += 4; write(plain(t.tokens), { size: [20, 13.5, 12, 11, 11, 11][t.depth - 1], style: "bold", indent }); }
    else if (t.type === "paragraph" || t.type === "text") write(t.tokens ? plain(t.tokens) : t.text, { indent, gap: t.type === "text" ? 2 : 8 });
    else if (t.type === "code") write(t.text, { font: "courier", size: 9, indent, fill: true, gap: 10 });
    else if (t.type === "blockquote") blocks(t.tokens, indent + 16);
    else if (t.type === "list") { t.items.forEach((item, i) => { room(16); doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); doc.setTextColor(30); doc.text(t.ordered ? `${(t.start || 1) + i}.` : "\u2022", M + indent, y + 10.5); blocks(item.tokens, indent + 18); }); y += 6; }
    else if (t.type === "table") { [t.header, ...t.rows].forEach((row, i) => write(row.map(cell => plain(cell.tokens)).join("  |  "), { style: i ? "normal" : "bold", indent, gap: 2 })); y += 8; }
    else if (t.type === "hr") { room(20); doc.setDrawColor(210); doc.line(M, y + 4, W - M, y + 4); y += 18; }
    else if (t.type === "html") write(t.text, { indent });
  });
  blocks(window.marked.lexer(markdown));
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) { doc.setPage(p); doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(130); doc.text(`${p} / ${pages}`, W - M, H - 28, { align: "right" }); }
  doc.save(filename);
  if (/[^\x00-\xff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]/.test(markdown)) toast("Some characters (emoji or non-Latin text) may not show in the PDF. Markdown keeps them all.");
}
function toText(c) {
  return `${c.title}\n${"=".repeat(Math.min(c.title.length, 60))}\n\n` + c.messages.map(m => {
    const imgs = (m.images?.length) ? `\n[${m.images.length} image attachment${m.images.length === 1 ? "" : "s"}]` : "";
    return `${who(m)}:\n${m.content}${imgs}`;
  }).join("\n\n") + "\n";
}
const bundle = chats => JSON.stringify({ version: 1, exported: new Date().toISOString(), chats }, null, 2);
function exportChat(kind) {
  const c = currentChat(); if (!c || !c.messages.length) { toast("Nothing to export yet."); return; }
  const base = `${slug(c.title)}-${stamp()}`;
  if (kind === "md") download(base + ".md", toMarkdown(c), "text/markdown");
  else if (kind === "txt") download(base + ".txt", toText(c), "text/plain");
  else if (kind === "json") download(base + ".json", bundle([c]), "application/json");
  else if (kind === "pdf") toPdf(toMarkdown(c), base + ".pdf");
  else if (kind === "copy") copyText(toMarkdown(c)).then(ok => toast(ok ? "Chat copied as Markdown" : "Copy failed"));
}
function showExportMenu() {
  if (!currentChat()?.messages.length) { toast("Nothing to export yet."); return; }
  openMenu($("exportBtn"), [
    { label: "Export as PDF", icon: "file", onClick: () => exportChat("pdf") },
    { label: "Export as Markdown", icon: "file", onClick: () => exportChat("md") },
    { label: "Export as JSON", icon: "file", onClick: () => exportChat("json") },
    { label: "Export as TXT", icon: "file", onClick: () => exportChat("txt") },
    { separator: true },
    { label: "Copy as Markdown", icon: "copy", onClick: () => exportChat("copy") }
  ], { up: true, minWidth: 230 });
}
function showChatMenu() {
  const c = currentChat(); if (!c || c.temp) return;
  openMenu($("chatTitle"), [
    { label: "Rename", icon: "edit", onClick: () => { toggleSidebar(true); state.renameId = state.current; renderChatList(); } },
    { label: c.pinned ? "Unpin" : "Pin to top", icon: "pin", onClick: togglePin },
    { label: "Duplicate", icon: "copy2", onClick: duplicateCurrent },
    { label: "Clear messages", icon: "eraser", onClick: clearCurrent },
    ...moveChoices(c),
    { separator: true },
    { label: "Delete chat", icon: "trash", danger: true, onClick: deleteCurrent }
  ], { minWidth: 210 });
}

/* ---------------------------------------------------------------
   Settings dialog
---------------------------------------------------------------- */
// Live resource monitor: poll only while the dialog is open.
let resourceTimer = 0;
let resourceBusy = false;
const formatBytes = value => {
  if (!Number.isFinite(Number(value)) || Number(value) < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"]; let n = Number(value), i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
};
const formatDuration = seconds => {
  if (!Number.isFinite(Number(seconds))) return "—";
  const d = Math.floor(seconds / 86400), h = Math.floor(seconds % 86400 / 3600), m = Math.floor(seconds % 3600 / 60);
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : `${m}m`;
};
function setResourceMetric(valueId, barId, percent) {
  const value = Number.isFinite(Number(percent)) ? Math.max(0, Math.min(100, Number(percent))) : null;
  $(valueId).textContent = value === null ? "—" : `${value.toFixed(1)}%`;
  $(barId).style.width = `${value ?? 0}%`;
  $(barId).parentElement.dataset.level = value >= 90 ? "high" : value >= 75 ? "medium" : "normal";
}
function renderResources(data) {
  const memory = data.memory || {}, swap = data.swap || {}, disk = data.disk || {};
  setResourceMetric("resourceCpu", "resourceCpuBar", data.cpu_percent);
  $("resourceCpu").textContent = data.cpu_percent == null ? "Sampling…" : `${data.cpu_percent.toFixed(1)}%`;
  $("resourceLoad").textContent = Array.isArray(data.load_average) ? data.load_average.join(" · ") : "—";
  setResourceMetric("resourceMemory", "resourceMemoryBar", memory.percent);
  $("resourceMemory").textContent = memory.percent == null ? "—" : `${memory.percent.toFixed(1)}%`;
  $("resourceMemoryTotal").textContent = `${formatBytes(memory.total)} total`;
  $("resourceMemoryUsed").textContent = `Used ${formatBytes(memory.used)}`;
  $("resourceMemoryFree").textContent = `Available ${formatBytes(memory.available)}`;
  setResourceMetric("resourceSwap", "resourceSwapBar", swap.percent);
  $("resourceSwap").textContent = `${Number(swap.percent || 0).toFixed(1)}%`;
  $("resourceSwapTotal").textContent = `${formatBytes(swap.total)} total`;
  $("resourceSwapUsed").textContent = `Used ${formatBytes(swap.used)}`;
  $("resourceSwapFree").textContent = `Free ${formatBytes(Math.max(0, (swap.total || 0) - (swap.used || 0)))}`;
  setResourceMetric("resourceDisk", "resourceDiskBar", disk.percent);
  $("resourceDisk").textContent = disk.percent == null ? "—" : `${disk.percent.toFixed(1)}%`;
  $("resourceDiskTotal").textContent = `${formatBytes(disk.total)} total`;
  $("resourceDiskUsed").textContent = `Used ${formatBytes(disk.used)}`;
  $("resourceDiskFree").textContent = `Free ${formatBytes(disk.free)}`;
  $("resourceUptime").textContent = formatDuration(data.uptime_seconds);
  const runtime = data.ollama || {};
  $("ollamaStatus").classList.toggle("offline", !runtime.available);
  $("ollamaStatus").innerHTML = `<i></i>${runtime.available ? "Connected" : "Unavailable"}`;
  const models = runtime.models || []; const host = $("resourceModels"); host.innerHTML = "";
  if (!runtime.available) {
    host.append(el("div", "resource-empty", "Ollama metrics are unavailable. Check that Ollama is running and reachable."));
  } else if (!models.length) {
    host.append(el("div", "resource-empty", "No models are currently loaded. Start a model to see its runtime usage here."));
  } else {
    models.forEach(model => {
      const row = el("div", "resource-model");
      const identity = el("div", "resource-model-identity");
      const mark = el("span", "resource-model-mark"); mark.innerHTML = svg("cpu");
      const info = el("div", "resource-model-info"); info.append(el("strong", "", model.name || "Unnamed model"), el("span", "", `Model size ${formatBytes(model.size)}`));
      identity.append(mark, info);
      const stats = el("div", "resource-model-stats");
      stats.append(el("span", "", `Loaded size ${formatBytes(model.size)}`));
      if (model.size_vram > 0) stats.append(el("span", "", `GPU memory ${formatBytes(model.size_vram)}`));
      row.append(identity, stats); host.append(row);
    });
  }
  $("resourcesUpdated").textContent = `Updated ${new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit"})}`;
}
async function refreshResources() {
  if (resourceBusy || $("resourcesDialog").hidden || !$("resourcesDialog").open) return;
  resourceBusy = true; $("resourcesRefresh").classList.add("spinning"); $("resourcesError").hidden = true;
  try {
    const response = await fetch("/api/resources", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not retrieve resource metrics");
    renderResources(data);
  } catch (error) { $("resourcesError").textContent = error.message; $("resourcesError").hidden = false; }
  finally {
    resourceBusy = false; $("resourcesRefresh").classList.remove("spinning");
    if ($("resourcesDialog").open) resourceTimer = setTimeout(refreshResources, 3000);
  }
}
function openResources() {
  closeMenu(); closeGenerationPanel();
  if (!$ ("resourcesDialog").open) $("resourcesDialog").showModal();
  clearTimeout(resourceTimer); refreshResources();
}
$("resourcesBtn").onclick = openResources;
$("resourcesRefresh").onclick = () => { clearTimeout(resourceTimer); refreshResources(); };
$("resourcesClose").onclick = () => $("resourcesDialog").close();
$("resourcesDialog").addEventListener("click", e => { if (e.target === $("resourcesDialog")) $("resourcesDialog").close(); });
$("resourcesDialog").addEventListener("close", () => { clearTimeout(resourceTimer); resourceTimer = 0; });

function openSettings() {
  $("setSystem").value = settings.system;
  $("setTheme").value = settings.theme; $("accUser").textContent = state.user; $("pwForm").hidden = true;
  $("usersSection").hidden = !state.admin; if (state.admin) loadUsers();
  $("setFont").value = settings.fontSize;
  closeMenu(); $("settings").showModal();
}
[["setSystem", "system"], ["setFont", "fontSize"], ["setTheme", "theme"]].forEach(([id, key]) => {
  $(id).addEventListener("input", () => { settings[key] = $(id).value; saveSettings(); applyAppearance(); });
});
// Generation controls are mapped to fields supported by Ollama's current chat API.
const generationFields = [["genTemp", "temperature"], ["genCtx", "numCtx"], ["genTopP", "topP"], ["genMax", "maxTokens"], ["genThink", "think"]];
generationFields.forEach(([id, key]) => {
  $(id).value = settings[key] ?? "";
  $(id).addEventListener("input", () => { settings[key] = $(id).value; saveSettings(); });
  $(id).addEventListener("change", () => { settings[key] = $(id).value; saveSettings(); });
});

function closeGenerationPanel() {
  $("generationPanel").hidden = true;
  $("generationBtn").setAttribute("aria-expanded", "false");
}
$("generationBtn").onclick = e => {
  e.stopPropagation();
  const opening = $("generationPanel").hidden;
  closeMenu();
  $("generationPanel").hidden = !opening;
  $("generationBtn").setAttribute("aria-expanded", String(opening));
};
document.addEventListener("click", e => {
  if (!$("generationPanel").contains(e.target) && !$("generationBtn").contains(e.target)) closeGenerationPanel();
});
$("generationPanel").addEventListener("click", e => e.stopPropagation());
$("settings").addEventListener("click", e => { if (e.target === $("settings")) $("settings").close(); });
$("exportAll").onclick = () => {
  if (!state.chats.length) { toast("No chats to export."); return; }
  download(`simple-webui-chats-${stamp()}.json`, bundle(state.chats.filter(c => !c.temp)), "application/json");
};
$("deleteAll").onclick = async () => {
  if (!state.chats.length) return;
  if (!await askConfirm("Delete all chats?", `Are you sure you want to delete all ${state.chats.length} chats? This can't be undone.`, "Delete all")) return;
  if (state.busy) state.controller?.abort();
  state.chats = []; state.current = null; saveChats(); renderAll(); $("settings").close();
};

/* ---------------------------------------------------------------
   Input handling and wiring
---------------------------------------------------------------- */
function resizeInput() { const t = $("promptInput"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 200) + "px"; }
$("chatForm").addEventListener("submit", e => { e.preventDefault(); if (state.busy && !$("promptInput").value.trim() && !state.attachments.length) state.controller?.abort(); else sendMessage($("promptInput").value); });
$("promptInput").addEventListener("input", () => { resizeInput(); updateSend(); });
$("promptInput").addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage($("promptInput").value); }
});
$("newChat").onclick = newChat;
$("newChatTop").onclick = newChat;
$("tempChat").onclick = () => {
  const wasTemp = currentChat()?.temp;
  newChat();
  if (wasTemp) return;
  const chat = { id: crypto.randomUUID(), title: "Temporary chat", model: state.model, messages: [], updated: Date.now(), temp: true };
  state.chats.unshift(chat); state.current = chat.id; renderAll();
};
function openFolderDialog(folderId = null) {
  state.folderEditId = folderId;
  const folder = state.folders.find(f => f.id === folderId);
  $("folderDialogTitle").textContent = folder ? "Rename folder" : "New folder";
  $("folderName").value = folder?.name || "";
  $("folderDialog").showModal();
  requestAnimationFrame(() => { $("folderName").focus(); $("folderName").select(); });
}
function closeFolderDialog() { $("folderDialog").close(); state.folderEditId = null; }
$("folderDialogClose").onclick = closeFolderDialog;
$("folderCancel").onclick = closeFolderDialog;
$("folderForm").addEventListener("submit", async e => {
  e.preventDefault();
  const name = $("folderName").value.trim();
  if (!name) return;
  const existing = state.folders.find(f => f.id === state.folderEditId);
  if (existing) existing.name = name.slice(0, 48);
  else state.folders.push({ id: crypto.randomUUID(), name: name.slice(0, 48), collapsed: false });
  try { await saveFolders(); closeFolderDialog(); renderChatList(); }
  catch (err) { toast("Could not save folder: " + err.message); }
});
$("sidebarClose").onclick = () => toggleSidebar(false);
$("sidebarOpen").onclick = () => toggleSidebar(true);
$("backdrop").onclick = () => toggleSidebar(false);
$("searchInput").addEventListener("input", e => { state.query = e.target.value; renderChatList(); });
$("searchToggle").onclick = () => {
  const box = $("searchBox"), opening = box.hidden;
  box.hidden = !opening;
  $("searchToggle").setAttribute("aria-expanded", String(opening));
  if (opening) { $("searchInput").focus(); $("searchInput").select(); }
  else { $("searchInput").value = ""; state.query = ""; renderChatList(); }
};
$("modelBtn").onclick = showModelMenu;
$("exportBtn").onclick = showExportMenu;
$("chatTitle").onclick = showChatMenu;
$("chatTitle").addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showChatMenu(); } });
$("openSettings").onclick = openSettings;

document.addEventListener("keydown", e => {
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") { e.preventDefault(); toggleSidebar(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault(); toggleSidebar(true);
    $("searchBox").hidden = false;
    $("searchToggle").setAttribute("aria-expanded", "true");
    $("searchInput").focus(); $("searchInput").select();
  }
  else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "o") { e.preventDefault(); newChat(); }
  else if (e.key === "Escape") { if (!$("menu").hidden) closeMenu(); else if (state.busy) state.controller?.abort(); }
  else if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey) { e.preventDefault(); $("promptInput").focus(); }
});
window.addEventListener("resize", closeMenu);

/* ---------------------------------------------------------------
   Start
---------------------------------------------------------------- */
async function start() {
  try { await loadHistory(); }
  catch (e) { if (e.message !== "Sign in required.") toast(e.message); }
  state.current = state.chats.some(c => c.id === state.current) ? state.current : null;
  state.model = prefs.model || state.model || "";
  applyAppearance(); pickWelcome();
  applySidebar(); updateSend(); updateModelButton();
  renderAll(); resizeInput(); renderAttachments();
  await refreshModels();
}

/* ---------------------------------------------------------------
   Sign in / first-time setup
---------------------------------------------------------------- */
const _fetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const res = await _fetch(input, init);
  const url = typeof input === "string" ? input : input.url;
  if (res.status === 401 && url.startsWith("/api/") && !url.startsWith("/api/auth/")) showAuth("login");
  return res;
};
let authMode = "login";
function showAuth(mode, message) {
  if (!$("auth").hidden && authMode === mode && !message) return;          // already showing this form
  if (!$("auth").hidden && authMode === "setup" && mode === "login" && !message) return;  // never interrupt account setup
  authMode = mode;
  if (state.busy) state.controller?.abort();
  if (state.user) { document.dispatchEvent(new Event("webui:signedout")); state.chats = []; state.queue = []; state.folders = []; state.current = null; synced.clear(); state.user = ""; state.admin = false; renderAll(); }
  document.body.classList.add("locked");
  const setup = mode === "setup";
  $("authTitle").textContent = setup ? "Create your account" : "Welcome back";
  $("authText").textContent = setup ? "Choose a username and password. They are saved in config.json in the project folder and protect your chat history." : "Sign in to continue.";
  $("authConfirmRow").hidden = !setup; $("authPass2").required = setup;
  $("authPass").autocomplete = setup ? "new-password" : "current-password";
  $("authSubmit").textContent = setup ? "Create account" : "Sign in";
  $("authPass").value = ""; $("authPass2").value = "";
  authError(message);
  $("auth").hidden = false; $("authUser").focus();
}
function authError(text) { const e = $("authError"); e.textContent = text || ""; e.hidden = !text; }
$("authForm").addEventListener("submit", async e => {
  e.preventDefault(); authError("");
  const username = $("authUser").value.trim(), password = $("authPass").value;
  if (authMode === "setup") {
    if (password.length < 8) return authError("The password must be at least 8 characters.");
    if (password !== $("authPass2").value) return authError("The passwords don't match.");
  }
  $("authSubmit").disabled = true;
  try {
    const res = await _fetch("/api/auth/" + authMode, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong.");
    state.user = data.username; state.admin = !!data.admin; $("auth").hidden = true; document.body.classList.remove("locked");
    $("authPass").value = ""; $("authPass2").value = "";
    await start();
  } catch (err) { authError(err.message); }
  $("authSubmit").disabled = false;
});
$("logoutBtn").onclick = async () => {
  $("settings").close(); clearTimeout(syncTimer); await syncHistory();
  await _fetch("/api/auth/logout", { method: "POST" });
  document.dispatchEvent(new Event("webui:signedout"));
  state.chats = []; state.queue = []; state.folders = []; state.current = null; synced.clear(); state.user = ""; state.admin = false;
  renderAll(); $("authUser").value = ""; showAuth("login");
};
async function loadUsers() {
  const list = $("userList"); list.innerHTML = "";
  try {
    const res = await fetch("/api/users"), data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load users");
    data.users.forEach(u => {
      const li = el("li", "user-row");
      li.append(el("span", "user-name", u.username));
      if (u.admin) li.append(el("span", "badge", "Admin"));
      else if (u.username.toLowerCase() === state.user.toLowerCase()) li.append(el("span", "badge", "You"));
      if (!u.admin) {
        const rm = el("button", "mini del"); rm.type = "button"; rm.innerHTML = svg("trash"); rm.title = "Remove user"; rm.setAttribute("aria-label", "Remove " + u.username);
        rm.onclick = async () => {
          if (!await askConfirm(`Remove ${u.username}?`, "They will no longer be able to sign in. Their history folder stays on disk.", "Remove user")) return;
          const r = await fetch("/api/users/" + encodeURIComponent(u.username), { method: "DELETE" });
          if (!r.ok) { toast((await r.json().catch(() => ({}))).error || "Could not remove user"); return; }
          toast(`${u.username} removed`); loadUsers();
        };
        li.append(rm);
      }
      list.append(li);
    });
  } catch (e) { list.append(el("li", "user-row", e.message)); }
}
$("addUserBtn").onclick = async () => {
  const username = $("newUserName").value.trim(), password = $("newUserPass").value;
  if (!username || !password) { toast("Enter a username and password."); return; }
  const res = await fetch("/api/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { toast(data.error || "Could not add user"); return; }
  $("newUserName").value = ""; $("newUserPass").value = ""; toast(`${data.username} added`); loadUsers();
};
$("newUserPass").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $("addUserBtn").click(); } });
$("changePwBtn").onclick = () => { $("pwForm").hidden = !$("pwForm").hidden; $("pwCur").focus(); };
$("pwSave").onclick = async () => {
  const res = await fetch("/api/auth/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ current: $("pwCur").value, new: $("pwNew").value }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { toast(data.error || "Could not change password"); return; }
  $("pwCur").value = ""; $("pwNew").value = ""; $("pwForm").hidden = true; toast("Password changed");
};
$("themeBtn").onclick = () => { settings.theme = effectiveTheme() === "dark" ? "light" : "dark"; saveSettings(); applyAppearance(); };

/* Security: leaving the page signs you out. The server also drops any session whose page stops checking in. */
window.addEventListener("pagehide", () => {
  if (state.user) navigator.sendBeacon("/api/auth/logout", new Blob(["{}"], { type: "application/json" }));
});
window.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
setInterval(async () => {
  if (!state.user) return;
  try { const r = await _fetch("/api/auth/ping"); if (r.status === 401) showAuth("login", "You were signed out. Please sign in again."); } catch {}
}, 20000);

(async function boot() {
  applyAppearance();
  try {
    const st = await (await _fetch("/api/auth/status")).json();
    if (!st.configured) { showAuth("setup"); return; }
    if (st.authenticated) await _fetch("/api/auth/logout", { method: "POST" });   // a new page load always starts signed out
    showAuth("login");
  } catch { showAuth("login", "Cannot reach the server."); }
})();
