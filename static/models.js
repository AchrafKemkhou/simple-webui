/* Model hub: browse the Ollama library, download models with live progress, manage installed models.
   Uses helpers from app.js ($, el, svg, toast, state, refreshModels, setModel). */
(function () {
  "use strict";
  let library = null, installed = [], tab = "discover", cap = "all", sort = "popular", query = "", shown = 48;
  const pulls = new Map();                 // target -> progress state
  const picked = new Map();                // model name -> chosen size tag ("" = latest)
  const PAGE = 48;
  const CAP_LABEL = { tools: "Tools", vision: "Vision", thinking: "Thinking", code: "Code", embedding: "Embedding" };
  const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/;

  const fmt = b => !b ? "0 MB" : b >= 1e9 ? (b / 1e9).toFixed(b >= 1e10 ? 0 : 1) + " GB" : b >= 1e6 ? Math.round(b / 1e6) + " MB" : Math.max(1, Math.round(b / 1e3)) + " KB";
  const withTag = n => n.includes(":") ? n : n + ":latest";
  const isInstalled = n => installed.some(m => withTag(m.name) === withTag(n));
  const target = (name, size) => size ? `${name}:${size}` : name;
  const isOpen = () => !$("hub").hidden;

  async function getJSON(url) {
    const res = await fetch(url); let data = {}; try { data = await res.json(); } catch {}
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  /* ------------------------------------------------------------ data */
  async function loadLibrary(refresh) {
    $("hubSource").textContent = "Loading the model list…";
    try { library = await getJSON("/api/library" + (refresh ? "?refresh=1" : "")); }
    catch (e) { library = { models: [], source: "builtin", error: e.message }; }
    renderSource(); renderGrid();
  }
  async function loadInstalled() {
    try { installed = (await getJSON("/api/installed")).models || []; } catch { installed = []; }
    $("hubInstalledCount").textContent = installed.length || "";
    if (isOpen()) { renderGrid(); renderInstalled(); }
  }
  function renderSource() {
    const box = $("hubSource"); box.textContent = "";
    if (!library) return;
    if (library.source === "live") {
      const when = library.fetched ? new Date(library.fetched * 1000).toLocaleString() : "";
      box.append(el("span", "src-live", "Live from ollama.com"), el("span", "", when ? " · updated " + when : ""));
    } else {
      box.append(el("span", "src-built", "Built-in list"),
        el("span", "", library.error ? " · " + library.error + " Showing the built-in list. You can still download any model by name." : " · live list is turned off."));
    }
  }

  /* ------------------------------------------------------------ discover */
  function visibleModels() {
    const q = query.trim().toLowerCase();
    let list = (library?.models || []).filter(m =>
      (cap === "all" || (m.capabilities || []).includes(cap) || (cap === "code" && /cod(e|er)/i.test(m.name))) &&
      (!q || m.name.toLowerCase().includes(q) || (m.description || "").toLowerCase().includes(q)));
    if (sort === "name") list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }
  function renderGrid() {
    const grid = $("hubGrid"); if (!grid) return; grid.innerHTML = "";
    const list = visibleModels();
    list.slice(0, shown).forEach(m => grid.append(buildCard(m)));
    $("hubMore").hidden = list.length <= shown;
    if (!list.length) grid.append(el("div", "hub-empty", library ? "No models match your search. You can still download one by name above." : "Loading…"));
    renderActive();
  }
  function buildCard(m) {
    const card = el("article", "model-card"); card.dataset.name = m.name;
    const head = el("div", "mc-head");
    head.append(el("h3", "mc-name", m.name));
    const caps = el("div", "mc-caps");
    (m.capabilities || []).forEach(c => caps.append(el("span", "cap cap-" + c, CAP_LABEL[c] || c)));
    head.append(caps); card.append(head);
    card.append(el("p", "mc-desc", m.description || "No description available."));
    const sizes = m.sizes || [], cur = picked.get(m.name) || "";
    if (sizes.length) {
      const row = el("div", "mc-sizes");
      ["", ...sizes].forEach(sz => {
        const b = el("button", "size-chip" + (sz === cur ? " active" : "") + (isInstalled(target(m.name, sz)) ? " has" : ""), sz || "latest"); b.type = "button";
        b.onclick = () => { picked.set(m.name, sz); card.replaceWith(buildCard(m)); };
        row.append(b);
      });
      card.append(row);
    }
    const foot = el("div", "mc-foot");
    const meta = [m.pulls && m.pulls + " pulls", m.updated && "updated " + m.updated].filter(Boolean).join(" · ");
    foot.append(el("span", "mc-meta", meta));
    foot.append(actionFor(target(m.name, cur)));
    card.append(foot);
    return card;
  }
  function actionFor(t) {
    const box = el("div", "mc-action"), st = pulls.get(t);
    if (st && st.active) { const b = el("button", "btn small", Math.round(pct(st)) + "%…"); b.disabled = true; box.append(b); return box; }
    if (isInstalled(t)) {
      box.append(el("span", "badge ok", "Installed"));
      const use = el("button", "btn small", "Use"); use.type = "button"; use.onclick = () => { setModel(withTag(t) === t ? t : (installed.find(m => withTag(m.name) === withTag(t)) || { name: t }).name); toast(`Using ${t}`); };
      box.append(use);
    } else {
      const b = el("button", "btn small primary", "Download"); b.type = "button"; b.onclick = () => pull(t); box.append(b);
    }
    return box;
  }

  /* ------------------------------------------------------------ downloads */
  const pct = st => st.total ? Math.min(100, st.completed / st.total * 100) : 0;
  async function pull(name) {
    name = name.trim();
    if (!NAME_RE.test(name)) { toast("Enter a valid model name, for example llama3.2:3b."); return; }
    const old = pulls.get(name); if (old && old.active) { toast(`${name} is already downloading.`); return; }
    const st = { name, active: true, status: "Starting…", layers: new Map(), total: 0, completed: 0, samples: [], error: "", controller: new AbortController(), success: false };
    pulls.set(name, st); refresh(); dock();
    try {
      const res = await fetch("/api/pull", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: name }), signal: st.controller.signal });
      if (!res.ok) { let e = "Download failed"; try { e = (await res.json()).error || e; } catch {} throw new Error(e); }
      const reader = res.body.getReader(), dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
          let j; try { j = JSON.parse(line); } catch { continue; }
          if (j.error) throw new Error(j.error);
          onLine(st, j);
        }
      }
      if (!st.success) throw new Error("The download stopped early. Start it again to resume where it left off.");
      st.active = false; st.status = "Done";
      await Promise.all([loadInstalled(), typeof refreshModels === "function" ? refreshModels() : null]);
      toast(`Downloaded ${name}`, "Use it", () => { const m = installed.find(x => withTag(x.name) === withTag(name)); if (m) setModel(m.name); });
    } catch (e) {
      st.active = false; st.error = e.name === "AbortError" ? "Cancelled. Start again to resume." : e.message;
      if (e.name !== "AbortError") toast(`Download failed: ${e.message}`);
    }
    refresh(); dock();
  }
  function onLine(st, j) {
    st.status = j.status || st.status;
    if (j.digest && j.total) st.layers.set(j.digest, { total: j.total, completed: j.completed || 0 });
    let t = 0, c = 0; st.layers.forEach(l => { t += l.total; c += l.completed; });
    st.total = t; st.completed = c;
    const now = Date.now(); st.samples.push([now, c]); st.samples = st.samples.filter(s => now - s[0] < 5000);
    if (j.status === "success") st.success = true;
    schedule();
  }
  let timer = 0;
  function schedule() { if (!timer) timer = setTimeout(() => { timer = 0; refresh(); dock(); }, 250); }
  function speed(st) {
    const s = st.samples; if (s.length < 2) return "";
    const dt = (s.at(-1)[0] - s[0][0]) / 1000, dc = s.at(-1)[1] - s[0][1];
    return dt > 0.5 && dc > 0 ? fmt(dc / dt) + "/s" : "";
  }
  function refresh() {
    renderActive();
    document.querySelectorAll(".model-card").forEach(card => {
      const m = (library?.models || []).find(x => x.name === card.dataset.name); if (!m) return;
      const old = card.querySelector(".mc-action"); if (old) old.replaceWith(actionFor(target(m.name, picked.get(m.name) || "")));
    });
  }
  function renderActive() {
    const box = $("hubActive"); if (!box) return; box.innerHTML = "";
    [...pulls.values()].filter(st => st.active || st.error).forEach(st => {
      const row = el("div", "dl-row" + (st.error ? " err" : ""));
      const info = el("div", "dl-info");
      info.append(el("strong", "", st.name));
      if (st.error) info.append(el("span", "dl-status", st.error));
      else {
        const parts = [st.status.replace(/^pulling [0-9a-f]{6,}.*/i, "downloading"), st.total && `${fmt(st.completed)} / ${fmt(st.total)}`, speed(st)].filter(Boolean);
        info.append(el("span", "dl-status", parts.join(" · ")));
      }
      row.append(info);
      if (st.active) {
        const bar = el("div", "dl-bar"), fill = el("div", "dl-fill"); fill.style.width = pct(st) + "%"; bar.append(fill);
        const x = el("button", "btn small", "Cancel"); x.type = "button"; x.onclick = () => st.controller.abort();
        row.append(bar, el("span", "dl-pct", Math.round(pct(st)) + "%"), x);
      } else {
        const retry = el("button", "btn small", "Retry"); retry.type = "button"; retry.onclick = () => pull(st.name);
        const dismiss = el("button", "icon-btn", ""); dismiss.innerHTML = svg("close"); dismiss.title = "Dismiss"; dismiss.setAttribute("aria-label", "Dismiss");
        dismiss.onclick = () => { pulls.delete(st.name); refresh(); };
        row.append(retry, dismiss);
      }
      box.append(row);
    });
  }
  /* small pill shown while a download runs and the panel is closed */
  let pill = null;
  function dock() {
    const act = [...pulls.values()].filter(s => s.active);
    if (!act.length || isOpen()) { if (pill) pill.hidden = true; return; }
    if (!pill) { pill = el("button", "dl-pill"); pill.type = "button"; pill.onclick = open; document.body.append(pill); }
    const s = act[0]; pill.hidden = false;
    pill.textContent = `Downloading ${s.name} · ${Math.round(pct(s))}%` + (act.length > 1 ? ` (+${act.length - 1})` : "");
  }

  /* ------------------------------------------------------------ installed */
  function renderInstalled() {
    const box = $("hubInstalled"); box.innerHTML = "";
    if (!installed.length) { box.append(el("div", "hub-empty", "No models installed yet. Use Discover to download one.")); return; }
    [...installed].sort((a, b) => (b.modified_at || "").localeCompare(a.modified_at || "")).forEach(m => {
      const row = el("div", "inst-row");
      const info = el("div", "inst-info");
      info.append(el("strong", "", m.name));
      info.append(el("span", "inst-meta", [fmt(m.size), m.parameter_size, m.quantization_level, m.family].filter(Boolean).join(" · ")));
      const acts = el("div", "inst-actions");
      if (m.name === state.model) acts.append(el("span", "badge ok", "In use"));
      else { const use = el("button", "btn small", "Use"); use.type = "button"; use.onclick = () => { setModel(m.name); renderInstalled(); toast(`Using ${m.name}`); }; acts.append(use); }
      if (state.admin) {
        const del = el("button", "btn small danger", "Delete"); del.type = "button";
        del.onclick = async () => {
          if (!(await askConfirm("Delete model?", `${m.name} will be removed from this computer (${fmt(m.size)}). You can download it again later.`, "Delete"))) return;
          try {
            const res = await fetch("/api/models/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: m.name }) });
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Request failed");
            toast(`${m.name} deleted`); await Promise.all([loadInstalled(), refreshModels()]);
          } catch (e) { toast("Could not delete: " + e.message); }
        };
        acts.append(del);
      }
      row.append(info, acts); box.append(row);
    });
    if (!state.admin) box.append(el("p", "hint", "Only the admin can delete models."));
  }

  /* ------------------------------------------------------------ open / close / tabs */
  function showTab(t) {
    tab = t;
    $("hubTabDiscover").classList.toggle("active", t === "discover"); $("hubTabInstalled").classList.toggle("active", t === "installed");
    $("hubTabDiscover").setAttribute("aria-selected", t === "discover"); $("hubTabInstalled").setAttribute("aria-selected", t === "installed");
    $("hubDiscover").hidden = t !== "discover"; $("hubInstalledPane").hidden = t !== "installed";
    if (t === "installed") { renderInstalled(); loadInstalled(); }
  }
  function open(startTab) {
    $("hub").hidden = false; document.body.classList.add("hub-open"); dock();
    showTab(startTab === "installed" ? "installed" : "discover");
    loadInstalled(); if (!library) loadLibrary(false); else { renderSource(); renderGrid(); }
    setTimeout(() => $("hubSearch").focus(), 50);
  }
  function close() { $("hub").hidden = true; document.body.classList.remove("hub-open"); dock(); }

  $("hubClose").onclick = close;
  $("hubTabDiscover").onclick = () => showTab("discover");
  $("hubTabInstalled").onclick = () => showTab("installed");
  $("hubRefresh").onclick = () => { loadLibrary(true); loadInstalled(); };
  $("hubSearch").addEventListener("input", e => { query = e.target.value; shown = PAGE; renderGrid(); });
  $("hubSort").addEventListener("change", e => { sort = e.target.value; renderGrid(); });
  $("hubChips").addEventListener("click", e => {
    const b = e.target.closest(".chip"); if (!b) return;
    cap = b.dataset.cap; shown = PAGE; document.querySelectorAll("#hubChips .chip").forEach(c => c.classList.toggle("active", c === b)); renderGrid();
  });
  $("hubMore").onclick = () => { shown += PAGE; renderGrid(); };
  $("hubPullForm").addEventListener("submit", e => { e.preventDefault(); const v = $("hubPullName").value.trim(); if (v) { pull(v); $("hubPullName").value = ""; } });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && isOpen() && !document.querySelector("dialog[open]")) { e.preventDefault(); close(); }
  });
  document.addEventListener("webui:signedout", () => {
    pulls.forEach(st => st.controller.abort()); pulls.clear(); library = null; installed = []; close();
  });

  window.ModelHub = { open, close, pull };
})();
