/* Chat export: PDF (print-ready), Word (.docx), Markdown, HTML, Text and JSON.
   Everything is generated in the browser with no outside libraries.
   Uses helpers from app.js: $, el, toast, currentChat, renderMarkdown, fallbackHighlight,
   guessCodeLanguage, messageFiles, fileSize, fileExt, countLines, who, slug, stamp, bundle, copyText. */
(function () {
  "use strict";
  const KEY = "ollama-chat-ui-export";
  const FORMATS = [
    { id: "pdf", name: "PDF", ext: "pdf", desc: "Downloads a PDF file straight to your computer. Any language works, and Latin text is searchable." },
    { id: "docx", name: "Word", ext: "docx", desc: "Editable .docx for Word, Pages, Google Docs and LibreOffice." },
    { id: "md", name: "Markdown", ext: "md", desc: "Notes apps, GitHub and Obsidian." },
    { id: "html", name: "Web page", ext: "html", desc: "One self-contained .html file." },
    { id: "txt", name: "Plain text", ext: "txt", desc: "Simple text that opens anywhere." },
    { id: "json", name: "JSON backup", ext: "json", desc: "Complete data you can import again." }
  ];
  let opts = Object.assign({ format: "pdf", page: "a4", cover: true, thinking: false, fileContents: false }, readJSON(KEY, {}));
  const save = () => localStorage.setItem(KEY, JSON.stringify(opts));
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const when = () => new Date().toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });

  /* ---------------------------------------------------------------- common model */
  function turnsOf(chat, o) {
    return chat.messages.map(m => {
      const think = (m.content.match(/<think>([\s\S]*?)(?:<\/think>|$)/) || [])[1] || "";
      let text = m.content.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "").trim();
      if ((text.match(/^```/gm) || []).length % 2) text += "\n```";
      return { role: m.role, label: who(m), text, thinking: o.thinking ? think.trim() : "", files: messageFiles(m) };
    });
  }
  const metaLine = (chat, n) => [chat.model && `Model: ${chat.model}`, `${n} message${n === 1 ? "" : "s"}`, `Exported ${when()}`].filter(Boolean).join("  ·  ");
  const fileLine = f => `${f.name} (${[f.kind === "image" ? "image" : null, fileSize(f.size || (f.text || "").length), f.kind === "text" ? countLines(f.text) + " lines" : null].filter(Boolean).join(", ")})`;

  /* ---------------------------------------------------------------- Markdown */
  function buildMarkdown(chat, o) {
    const turns = turnsOf(chat, o), q = s => String(s).replace(/"/g, '\\"');
    const out = ["---", `title: "${q(o.title)}"`, `date: ${new Date().toISOString()}`, chat.model ? `model: ${chat.model}` : null,
      `messages: ${turns.length}`, "generator: Simple WebUI", "---", "", `# ${o.title}`, "", `*${metaLine(chat, turns.length)}*`, ""].filter(x => x !== null);
    turns.forEach(t => {
      out.push("---", "", `## ${t.label}`, "");
      if (t.files.length) {
        out.push("**Attachments**", "", ...t.files.map(f => `- ${fileLine(f)}`), "");
        if (o.fileContents) t.files.filter(f => f.kind === "text").forEach(f => out.push(`<details><summary>${esc(f.name)}</summary>\n\n\`\`\`${fileExt(f.name)}\n${f.text}\n\`\`\`\n\n</details>`, ""));
      }
      if (t.thinking) out.push(...t.thinking.split("\n").map(l => "> " + l).join("\n").replace(/^/, "> **Thought process**\n>\n").split("\n"), "");
      if (t.text) out.push(t.text, "");
    });
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
  }

  /* ---------------------------------------------------------------- Plain text */
  function buildText(chat, o) {
    const turns = turnsOf(chat, o), bar = "=".repeat(Math.min(o.title.length, 72));
    const parts = [`${o.title}\n${bar}\n${metaLine(chat, turns.length)}\n`];
    turns.forEach(t => {
      let body = t.text;
      if (t.files.length) body = `[Attachments: ${t.files.map(fileLine).join("; ")}]\n` + body;
      if (o.fileContents) t.files.filter(f => f.kind === "text").forEach(f => { body += `\n\n--- ${f.name} ---\n${f.text}`; });
      if (t.thinking) body = `[Thought process]\n${t.thinking}\n[/Thought process]\n\n` + body;
      parts.push(`${t.label.toUpperCase()}\n${"-".repeat(t.label.length)}\n${body.trim()}\n`);
    });
    return parts.join("\n") + "\n";
  }

  /* ---------------------------------------------------------------- HTML / PDF */
  const DOC_CSS = `
:root{color-scheme:light}
*{box-sizing:border-box}
body{margin:0;background:#f4f4f2;color:#1b1b1b;font:15px/1.65 "Segoe UI",system-ui,-apple-system,Roboto,"Helvetica Neue",Arial,sans-serif}
.doc{max-width:860px;margin:32px auto;padding:56px 64px;background:#fff;border:1px solid #e3e3df;border-radius:6px}
.cover{padding-bottom:22px;margin-bottom:26px;border-bottom:2px solid #1b1b1b}
.cover h1{margin:0 0 8px;font:700 30px/1.2 Georgia,"Times New Roman",serif;letter-spacing:-.01em}
.meta{color:#6a6a66;font-size:13px}
.turn{margin:0 0 22px;break-inside:auto}
.role{margin:0 0 6px;font:700 11.5px/1 "Segoe UI",system-ui,Arial,sans-serif;letter-spacing:.09em;text-transform:uppercase;color:#6a6a66}
.turn.assistant .role{color:#2f5d8a}
.turn.user .body{padding:12px 16px;background:#f3f3f0;border-left:3px solid #b9b9b3;border-radius:4px;white-space:pre-wrap}
.turn.assistant .body{padding-left:2px}
.body>:first-child{margin-top:0}.body>:last-child{margin-bottom:0}
.body p{margin:0 0 .85em}
.body h1,.body h2,.body h3,.body h4{margin:1.3em 0 .5em;line-height:1.3;font-family:Georgia,"Times New Roman",serif;break-after:avoid}
.body h1{font-size:22px}.body h2{font-size:18.5px}.body h3{font-size:16px}.body h4{font-size:15px}
.body ul,.body ol{margin:0 0 .85em;padding-left:1.5em}
.body li{margin:.2em 0}
.body blockquote{margin:0 0 .85em;padding:2px 14px;border-left:3px solid #c9c9c3;color:#555}
.body a{color:#1d5fa8}
.body hr{border:0;border-top:1px solid #d9d9d4;margin:1.4em 0}
.body code{font:12.5px/1.5 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",Menlo,monospace;background:#f1f1ee;padding:1px 5px;border-radius:4px}
.codeblock{margin:0 0 1em;border:1px solid #dcdcd7;border-radius:6px;overflow:hidden;break-inside:avoid-page}
.codeblock .lang{padding:4px 12px;background:#ececE8;color:#6a6a66;font:11.5px/1.6 ui-monospace,Consolas,monospace;border-bottom:1px solid #dcdcd7}
.codeblock pre{margin:0;padding:12px 14px;background:#fafaf8;overflow:auto;white-space:pre-wrap;word-break:break-word}
.codeblock pre code{background:none;padding:0;font-size:12.5px;line-height:1.55}
.tok-keyword{color:#cf222e;font-weight:600}.tok-string{color:#0a3069}.tok-number{color:#0550ae}.tok-comment{color:#6e7781;font-style:italic}.tok-function{color:#8250df}
.body table{border-collapse:collapse;margin:0 0 1em;width:100%;font-size:13.5px}
.body th,.body td{border:1px solid #d3d3ce;padding:6px 10px;text-align:left;vertical-align:top}
.body th{background:#efefec}
.body tr{break-inside:avoid}
.body img{max-width:100%}
.files{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px}
.file{display:flex;align-items:center;gap:8px;padding:6px 10px;border:1px solid #d3d3ce;border-radius:8px;background:#fff;font-size:12.5px}
.file b{display:inline-block;padding:2px 6px;border-radius:5px;background:#ececE8;color:#555;font:600 10.5px ui-monospace,Consolas,monospace}
.file span{color:#6a6a66}
.file img{display:block;max-width:240px;max-height:160px;border-radius:6px}
details.think{margin:0 0 .9em;padding:8px 12px;border:1px dashed #c9c9c3;border-radius:6px;color:#666;font-size:13.5px}
details.think summary{cursor:pointer;font-weight:600}
.foot{margin-top:34px;padding-top:12px;border-top:1px solid #d9d9d4;color:#8a8a85;font-size:12px}
@media print{
  body{background:#fff;font-size:11pt}
  .doc{max-width:none;margin:0;padding:0;border:0;border-radius:0}
  .turn.user .body{background:#f3f3f0!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .codeblock pre,.codeblock .lang,.body th{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .body h1,.body h2,.body h3{break-after:avoid}
  details.think{display:block}
}`;

  function bodyHtml(text) {
    const box = document.createElement("div");
    box.innerHTML = window.Markdown ? Markdown.render(text, { notes: false }) : renderMarkdown(text);   // local renderer: same output online or offline
    box.querySelectorAll("pre").forEach(pre => {
      const code = pre.querySelector("code"); if (!code) return;
      const src = code.textContent;
      let lang = (code.className.match(/language-([\w+#-]+)/) || [])[1] || "";
      if (!lang) lang = guessCodeLanguage(src);
      const wrap = document.createElement("div"); wrap.className = "codeblock";
      const head = document.createElement("div"); head.className = "lang"; head.textContent = lang && lang !== "Code" ? lang : "code";
      const p2 = document.createElement("pre"), c2 = document.createElement("code");
      c2.innerHTML = lang && lang !== "Code" ? fallbackHighlight(src, lang) : esc(src);
      p2.append(c2); wrap.append(head, p2); pre.replaceWith(wrap);
    });
    box.querySelectorAll("a").forEach(a => { a.removeAttribute("target"); });
    return box.innerHTML;
  }
  function buildHtml(chat, o, forPrint, extraCss = "") {
    const turns = turnsOf(chat, o), page = o.page === "letter" ? "Letter" : "A4";
    const rows = turns.map(t => {
      const files = t.files.length ? `<div class="files">${t.files.map(f => f.kind === "image"
        ? `<div class="file"><img src="data:image/png;base64,${f.base64}" alt="${esc(f.name)}"></div>`
        : `<div class="file"><b>${esc(fileExt(f.name).toUpperCase().slice(0, 4))}</b>${esc(f.name)} <span>${esc(fileSize(f.size || (f.text || "").length))} · ${countLines(f.text)} lines</span></div>`).join("")}</div>` : "";
      const contents = o.fileContents ? t.files.filter(f => f.kind === "text").map(f => bodyHtml("```" + fileExt(f.name) + "\n" + f.text + "\n```")).join("") : "";
      const think = t.thinking ? `<details class="think" open><summary>Thought process</summary><div>${esc(t.thinking).replace(/\n/g, "<br>")}</div></details>` : "";
      const main = t.role === "user" ? `<div class="body" dir="auto">${esc(t.text)}</div>` : `<div class="body" dir="auto">${think}${bodyHtml(t.text)}</div>`;
      return `<section class="turn ${t.role}"><div class="role">${esc(t.label)}</div>${files}${t.role === "user" && !t.text ? "" : main}${contents}</section>`;
    }).join("\n");
    const cover = o.cover ? `<header class="cover"><h1>${esc(o.title)}</h1><div class="meta">${esc(metaLine(chat, turns.length))}</div></header>` : `<h1 style="font:700 22px Georgia,serif;margin:0 0 18px">${esc(o.title)}</h1>`;
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(o.title)}</title><meta name="generator" content="Simple WebUI">
<style>${DOC_CSS}
@page{size:${page};margin:18mm 16mm 20mm;@bottom-center{content:counter(page) " / " counter(pages);font:9pt "Segoe UI",Arial,sans-serif;color:#8a8a85}}
${extraCss}</style></head>
<body><main class="doc">${cover}
${rows}
<footer class="foot">Exported from Simple WebUI on ${esc(when())}</footer></main>${forPrint ? "<script>addEventListener('load',function(){setTimeout(function(){print()},250)})<\/script>" : ""}</body></html>`;
  }
  function printPdf(chat, o) {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    frame.srcdoc = buildHtml(chat, o, false);
    frame.onload = () => {
      const w = frame.contentWindow; if (!w) return;
      const prev = document.title; document.title = o.title;
      w.addEventListener("afterprint", () => { document.title = prev; setTimeout(() => frame.remove(), 500); });
      setTimeout(() => { try { w.focus(); w.print(); } catch (e) { toast("Could not open the print window."); frame.remove(); } }, 300);
      setTimeout(() => { document.title = prev; frame.remove(); }, 10 * 60 * 1000);
    };
    document.body.append(frame);
    toast("Choose “Save as PDF” as the destination in the print window.");
  }


  /* ---------------------------------------------------------------- direct PDF (no print window) */
  /* The document is laid out by the browser, drawn page by page, and written into a PDF file together with an
     invisible text layer so Latin text can be searched and copied. Works for any language (Arabic, CJK, emoji). */
  const WIN_ANSI = { "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8A, "‹": 0x8B, "Œ": 0x8C, "Ž": 0x8E, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9A, "›": 0x9B, "œ": 0x9C, "ž": 0x9E, "Ÿ": 0x9F };
  function winAnsiBytes(text) {
    const out = [];
    for (const ch of text) {
      const c = ch.codePointAt(0);
      if ((c >= 0x20 && c <= 0x7E) || (c >= 0xA0 && c <= 0xFF)) out.push(c);
      else if (WIN_ANSI[ch]) out.push(WIN_ANSI[ch]);
      else if (c === 0x20 || c === 0x09 || c === 0xA0) out.push(0x20);
    }
    return out;
  }
  const latin1 = str => { const u = new Uint8Array(str.length); for (let i = 0; i < str.length; i++) u[i] = str.charCodeAt(i) & 255; return u; };
  const pdfStr = bytes => "(" + bytes.map(b => b === 0x28 ? "\\(" : b === 0x29 ? "\\)" : b === 0x5C ? "\\\\" : b < 32 || b > 126 ? "\\" + b.toString(8).padStart(3, "0") : String.fromCharCode(b)).join("") + ")";
  const utf16Hex = str => "<FEFF" + [...str].map(ch => { const c = ch.codePointAt(0); if (c > 0xFFFF) { const v = c - 0x10000; return (0xD800 + (v >> 10)).toString(16).padStart(4, "0") + (0xDC00 + (v & 1023)).toString(16).padStart(4, "0"); } return c.toString(16).padStart(4, "0"); }).join("") + ">";
  const num = n => (Math.round(n * 100) / 100).toString();

  function assemblePdf(pages, title, wPt, hPt) {
    const chunks = [], offsets = []; let pos = 0;
    const push = b => { const u = typeof b === "string" ? latin1(b) : b; chunks.push(u); pos += u.length; };
    const begin = id => { offsets[id] = pos; push(`${id} 0 obj\n`); };
    const total = 6 + pages.length * 3;
    push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34, 0x0A, 0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    begin(1); push("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    begin(2); push(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${7 + i * 3} 0 R`).join(" ")}] >>\nendobj\n`);
    [["Helvetica", 3], ["Helvetica-Bold", 4], ["Courier", 5]].forEach(([n, id]) => { begin(id); push(`<< /Type /Font /Subtype /Type1 /BaseFont /${n} /Encoding /WinAnsiEncoding >>\nendobj\n`); });
    begin(6); push(`<< /Title ${utf16Hex(title)} /Producer (Simple WebUI) /Creator (Simple WebUI) >>\nendobj\n`);
    pages.forEach((pg, i) => {
      const pid = 7 + i * 3, cid = pid + 1, iid = pid + 2;
      begin(pid); push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(wPt)} ${num(hPt)}] /Contents ${cid} 0 R /Resources << /XObject << /Im0 ${iid} 0 R >> /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> >>\nendobj\n`);
      const content = latin1(pg.content);
      begin(cid); push(`<< /Length ${content.length} >>\nstream\n`); push(content); push("\nendstream\nendobj\n");
      begin(iid); push(`<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpeg.length} >>\nstream\n`); push(pg.jpeg); push("\nendstream\nendobj\n");
    });
    const xref = pos;
    push(`xref\n0 ${total + 1}\n0000000000 65535 f \n` + Array.from({ length: total }, (_, k) => String(offsets[k + 1]).padStart(10, "0") + " 00000 n \n").join(""));
    push(`trailer\n<< /Size ${total + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(chunks, { type: "application/pdf" });
  }
  const dataUrlBytes = url => { const bin = atob(url.split(",")[1]), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

  async function buildPdfBlob(chat, o, onProgress) {
    const A = o.page === "letter" ? { w: 816, h: 1056 } : { w: 794, h: 1123 };
    const M = { t: 56, b: 70, l: 60, r: 60 }, contentW = A.w - M.l - M.r, usable = A.h - M.t - M.b, S = 2;
    const css = `body{background:#fff;font-size:14.5px}.doc{max-width:none;margin:0;padding:0;border:0;border-radius:0;background:#fff}.foot{display:none}`;
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${contentW}px;height:1000px;border:0;visibility:hidden`;
    frame.srcdoc = buildHtml(chat, o, false, css);
    document.body.append(frame);
    try {
      await new Promise((res, rej) => { frame.onload = res; setTimeout(() => rej(new Error("The document did not load.")), 15000); });
      const d = frame.contentDocument, w = frame.contentWindow;
      if (d.fonts && d.fonts.ready) await d.fonts.ready;
      const total = Math.ceil(Math.max(d.documentElement.scrollHeight, d.body.scrollHeight));

      /* ---- rectangles that a page break must not cut through ---- */
      const keep = [];
      const walker = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
      const range = d.createRange(); const textNodes = []; let n;
      while ((n = walker.nextNode())) {
        textNodes.push(n); range.selectNodeContents(n);
        for (const r of range.getClientRects()) if (r.height > 0) keep.push([r.top, r.bottom]);
      }
      d.querySelectorAll("img,tr,hr,.file").forEach(e => { const r = e.getBoundingClientRect(); keep.push([r.top, r.bottom]); });
      d.querySelectorAll(".role,h1,h2,h3,h4,.lang").forEach(e => { const r = e.getBoundingClientRect(); keep.push([r.top, r.bottom + 34]); });
      const breaks = [0]; let start = 0;
      while (total - start > usable) {
        let y = start + usable;
        for (let guard = 0; guard < 400; guard++) {
          const hit = keep.filter(k => k[0] < y - 0.5 && k[1] > y + 0.5);
          if (!hit.length) break;
          y = Math.min(...hit.map(k => k[0]));
        }
        if (y < start + usable * 0.35) y = start + usable;       // a very tall block: cut where the page ends
        breaks.push(Math.floor(y)); start = Math.floor(y);
      }
      breaks.push(total);

      /* ---- invisible text layer ---- */
      const runs = [];
      const chars = textNodes.reduce((s, t) => s + t.nodeValue.length, 0);
      if (chars < 90000) {
        const mc = document.createElement("canvas").getContext("2d");
        for (const t of textNodes) {
          const el0 = t.parentElement; if (!el0) continue;
          const cs = w.getComputedStyle(el0); if (cs.visibility === "hidden" || cs.display === "none") continue;
          const size = parseFloat(cs.fontSize) || 14, bold = parseInt(cs.fontWeight, 10) >= 600, mono = /mono|consol|courier/i.test(cs.fontFamily);
          const text = t.nodeValue; let cur = null;
          for (let i = 0; i < text.length; i++) {
            const c = text[i]; range.setStart(t, i); range.setEnd(t, i + 1);
            const rs = range.getClientRects(); if (!rs.length || rs[0].width === 0) continue;
            const r = rs[0];
            if (cur && Math.abs(r.top - cur.top) < size * 0.5 && r.left >= cur.right - 2) { cur.text += c; cur.right = Math.max(cur.right, r.right); }
            else { if (cur) runs.push(cur); cur = { text: c, left: r.left, right: r.right, top: r.top, size, bold, mono }; }
          }
          if (cur) runs.push(cur);
        }
        runs.forEach(r => { const f = `${r.bold ? "bold " : ""}${r.size}px Helvetica, Arial, "Liberation Sans", sans-serif`; mc.font = f; r.measure = r.mono ? r.text.length * r.size * 0.6 : mc.measureText(r.text).width; });
      }

      /* ---- draw each page ---- */
      const pages = [];
      for (let p = 0; p < breaks.length - 1; p++) {
        const y0 = breaks[p], h = breaks[p + 1] - y0; onProgress && onProgress(p + 1, breaks.length - 1);
        const xml = new XMLSerializer().serializeToString(d.documentElement);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${contentW}" height="${h}"><foreignObject x="0" y="${-y0}" width="${contentW}" height="${total}">${xml}</foreignObject></svg>`;
        const img = new Image();
        await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("Could not draw the page.")); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); });
        const cv = document.createElement("canvas"); cv.width = A.w * S; cv.height = A.h * S;
        const cx = cv.getContext("2d");
        cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
        cx.drawImage(img, M.l * S, M.t * S, contentW * S, h * S);
        cx.fillStyle = "#8a8a85"; cx.font = `${11 * S}px "Segoe UI", Arial, sans-serif`;
        cx.textAlign = "center"; cx.fillText(`${p + 1} / ${breaks.length - 1}`, cv.width / 2, (A.h - 34) * S);
        cx.textAlign = "left"; const ft = o.title.length > 70 ? o.title.slice(0, 69) + "…" : o.title; cx.fillText(ft, M.l * S, (A.h - 34) * S);
        let jpeg; try { jpeg = dataUrlBytes(cv.toDataURL("image/jpeg", 0.9)); } catch (e) { throw new Error("This browser does not allow drawing the page."); }
        const pt = 0.75;
        let content = `q ${num(A.w * pt)} 0 0 ${num(A.h * pt)} 0 0 cm /Im0 Do Q\nBT 3 Tr\n`;
        runs.filter(r => r.top >= y0 - 1 && r.top < y0 + h).forEach(r => {
          const bytes = winAnsiBytes(r.text); if (!bytes.length || !r.measure) return;
          const scale = Math.max(40, Math.min(250, (r.right - r.left) / r.measure * 100));
          const x = (M.l + r.left) * pt, y = (A.h - (M.t + (r.top - y0) + r.size * 0.82)) * pt;
          content += `/${r.mono ? "F3" : r.bold ? "F2" : "F1"} ${num(r.size * pt)} Tf ${num(scale)} Tz 1 0 0 1 ${num(x)} ${num(y)} Tm ${pdfStr(bytes)} Tj\n`;
        });
        content += "ET\n";
        pages.push({ content, jpeg, w: cv.width, h: cv.height });
      }
      return assemblePdf(pages, o.title, A.w * 0.75, A.h * 0.75);
    } finally { frame.remove(); }
  }

  /* ---------------------------------------------------------------- DOCX */
  const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zipStore(files, mime) {
    const enc = new TextEncoder(), parts = [], central = []; let offset = 0;
    const u16 = n => [n & 255, (n >> 8) & 255], u32 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.data), crc = crc32(data), size = data.length;
      const local = new Uint8Array([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0)]);
      parts.push(local, name, data); central.push({ name, crc, size, offset }); offset += local.length + name.length + size;
    }
    const start = offset;
    for (const c of central) {
      const h = new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c.crc), ...u32(c.size), ...u32(c.size), ...u16(c.name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(c.offset)]);
      parts.push(h, c.name); offset += h.length + c.name.length;
    }
    parts.push(new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(central.length), ...u16(central.length), ...u32(offset - start), ...u32(start), ...u16(0)]));
    return new Blob(parts, { type: mime });
  }

  const X = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
  const isRtl = s => /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(s);
  const wr = (text, rpr = "") => {
    const lines = String(text).replace(/\t/g, "    ").split("\n");
    const inner = lines.map((l, i) => (i ? "<w:br/>" : "") + `<w:t xml:space="preserve">${X(l)}</w:t>`).join("");
    return `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ""}${inner}</w:r>`;
  };
  function inlineRuns(text, base = "") {
    const out = []; const re = /(\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\n]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\))/g; let last = 0, m;
    const rtl = isRtl(text) ? "<w:rtl/>" : "";
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(wr(text.slice(last, m.index), base + rtl));
      if (m[2] || m[3]) out.push(wr(m[2] || m[3], base + "<w:b/>" + rtl));
      else if (m[4]) out.push(wr(m[4], base + "<w:i/>" + rtl));
      else if (m[5]) out.push(wr(m[5], base + '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/><w:shd w:val="clear" w:color="auto" w:fill="F1F1EE"/>'));
      else out.push(wr(m[6], base + '<w:color w:val="1D5FA8"/><w:u w:val="single"/>' + rtl) + wr(` (${m[7]})`, base + '<w:color w:val="6A6A66"/>'));
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(wr(text.slice(last), base + rtl));
    return out.join("") || wr("", base);
  }
  const para = (runs, style, extra = "", text = "") => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${extra}${isRtl(text) ? "<w:bidi/><w:jc w:val=\"left\"/>" : ""}</w:pPr>${runs}</w:p>`;

  const TOK_COLOR = { keyword: "CF222E", string: "0A3069", number: "0550AE", comment: "6E7781", function: "8250DF" };
  function codeRuns(src, lang) {
    const html = lang && lang !== "Code" ? fallbackHighlight(src, lang) : esc(src);
    const dec = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
    const font = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/>';
    let out = "", last = 0, m; const re = /<span class="tok-(\w+)">([\s\S]*?)<\/span>/g;
    while ((m = re.exec(html))) {
      if (m.index > last) out += wr(dec(html.slice(last, m.index).replace(/<[^>]+>/g, "")), font);
      const c = TOK_COLOR[m[1]]; out += wr(dec(m[2].replace(/<[^>]+>/g, "")), font + (c ? `<w:color w:val="${c}"/>` : "") + (m[1] === "keyword" ? "<w:b/>" : "") + (m[1] === "comment" ? "<w:i/>" : ""));
      last = m.index + m[0].length;
    }
    if (last < html.length) out += wr(dec(html.slice(last).replace(/<[^>]+>/g, "")), font);
    return out;
  }

  function parseBlocks(md) {
    const lines = md.replace(/\r\n?/g, "\n").split("\n"), out = []; let i = 0;
    const isRow = l => l.includes("|") && l.trim().length > 1, isSep = l => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
    const startsBlock = l => /^\s*(```|~~~|#{1,6}\s|>|[-*+]\s|\d+[.)]\s|(-{3,}|\*{3,}|_{3,})\s*$)/.test(l);
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) { i++; continue; }
      let m = l.match(/^\s*(```|~~~)\s*([\w+#-]*)/);
      if (m) { const buf = []; i++; while (i < lines.length && !/^\s*(```|~~~)\s*$/.test(lines[i])) buf.push(lines[i++]); i++; out.push({ t: "code", lang: m[2], text: buf.join("\n") }); continue; }
      if ((m = l.match(/^\s*(#{1,6})\s+(.*?)\s*#*\s*$/))) { out.push({ t: "h", n: Math.min(m[1].length, 4), text: m[2] }); i++; continue; }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { out.push({ t: "hr" }); i++; continue; }
      if (isRow(l) && i + 1 < lines.length && isSep(lines[i + 1])) {
        const cells = r => r.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
        const rows = [cells(l)]; i += 2; while (i < lines.length && isRow(lines[i])) rows.push(cells(lines[i++]));
        out.push({ t: "table", rows }); continue;
      }
      if (/^\s*>/.test(l)) { const buf = []; while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, "")); out.push({ t: "quote", text: buf.join("\n") }); continue; }
      if ((m = l.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/))) {
        const items = [], ordered = /\d/.test(m[2]);
        while (i < lines.length && (m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/))) {
          let text = m[3]; const task = text.match(/^\[([ xX])\]\s+(.*)$/); if (task) text = (task[1] === " " ? "\u2610 " : "\u2612 ") + task[2];
          items.push({ level: Math.min(3, Math.floor(m[1].replace(/\t/g, "  ").length / 2)), text }); i++;
        }
        out.push({ t: "list", ordered, items }); continue;
      }
      const buf = [l]; i++;
      while (i < lines.length && lines[i].trim() && !startsBlock(lines[i]) && !(isRow(lines[i]) && i + 1 < lines.length && isSep(lines[i + 1]))) buf.push(lines[i++]);
      out.push({ t: "p", text: buf.join("\n") });
    }
    return out;
  }

  function buildDocx(chat, o) {
    const turns = turnsOf(chat, o), nums = []; let numId = 2;
    const body = [];
    const lineRuns = (text, base) => text.split("\n").map(s => inlineRuns(s, base)).join("<w:r><w:br/></w:r>");
    const blocksXml = md => parseBlocks(md).forEach(b => {
      if (b.t === "h") body.push(para(inlineRuns(b.text), "Heading" + b.n, "", b.text));
      else if (b.t === "p") body.push(para(lineRuns(b.text, ""), "", "", b.text));
      else if (b.t === "hr") body.push(`<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C9C9C3"/></w:pBdr></w:pPr></w:p>`);
      else if (b.t === "quote") body.push(para(lineRuns(b.text, '<w:color w:val="555555"/>'), "Quote", "", b.text));
      else if (b.t === "code") {
        if (b.lang) body.push(para(wr(b.lang, '<w:color w:val="6A6A66"/><w:sz w:val="17"/>'), "CodeLabel"));
        body.push(para(codeRuns(b.text, b.lang || guessCodeLanguage(b.text)), "Code"));
      } else if (b.t === "list") {
        const id = b.ordered ? numId++ : 1; if (b.ordered) nums.push(id);
        b.items.forEach(it => body.push(para(inlineRuns(it.text), "ListParagraph", `<w:numPr><w:ilvl w:val="${it.level}"/><w:numId w:val="${id}"/></w:numPr>`, it.text)));
      } else if (b.t === "table") {
        const cols = Math.max(...b.rows.map(r => r.length)), w = Math.floor(9000 / cols);
        const cell = (t, head) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="EFEFEC"/>' : ""}</w:tcPr>${para(inlineRuns(t || "", head ? "<w:b/>" : ""), "TableText", "", t || "")}</w:tc>`;
        body.push(`<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(s => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="C9C9C3"/>`).join("")}</w:tblBorders><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${Array(cols).fill(`<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${b.rows.map((r, ri) => `<w:tr>${Array.from({ length: cols }, (_, ci) => cell(r[ci], ri === 0)).join("")}</w:tr>`).join("")}</w:tbl>`);
        body.push(para("", "TableGap"));
      }
    });

    if (o.cover) {
      body.push(para(wr(o.title), "Title", "", o.title), para(wr(metaLine(chat, turns.length)), "Meta"),
        `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="12" w:space="1" w:color="1B1B1B"/></w:pBdr><w:spacing w:after="240"/></w:pPr></w:p>`);
    } else body.push(para(wr(o.title), "Heading1", "", o.title));
    turns.forEach(t => {
      body.push(para(wr(t.label.toUpperCase()), t.role === "user" ? "RoleUser" : "RoleAssistant"));
      if (t.files.length) {
        body.push(para(wr("Attachments", "<w:b/>"), "Meta"));
        t.files.forEach(f => body.push(para(wr(fileLine(f)), "ListParagraph", '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')));
        if (o.fileContents) t.files.filter(f => f.kind === "text").forEach(f => { body.push(para(wr(f.name, '<w:color w:val="6A6A66"/><w:sz w:val="17"/>'), "CodeLabel"), para(codeRuns(f.text, fileExt(f.name)), "Code")); });
      }
      if (t.thinking) body.push(para(wr("Thought process: " + t.thinking.replace(/\s+/g, " "), '<w:i/><w:color w:val="666666"/>'), "Quote"));
      if (t.text) blocksXml(t.text);
    });

    const pg = o.page === "letter" ? { w: 12240, h: 15840 } : { w: 11906, h: 16838 };
    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const sect = `<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="${pg.w}" w:h="${pg.h}"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>`;
    const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body.join("")}${sect}</w:body></w:document>`;

    const font = (n, sz, extra = "") => `<w:rPr><w:rFonts w:ascii="${n}" w:hAnsi="${n}" w:cs="${n}"/>${extra}<w:sz w:val="${sz}"/></w:rPr>`;
    const style = (id, name, ppr, rpr, based = "Normal") => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${based}"/><w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NS}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
${style("Title", "Title", '<w:spacing w:after="80"/>', '<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/><w:b/><w:sz w:val="56"/><w:color w:val="1B1B1B"/>')}
${style("Meta", "Meta", '<w:spacing w:after="80"/>', '<w:color w:val="6A6A66"/><w:sz w:val="19"/>')}
${[[1, 34], [2, 29], [3, 26], [4, 23]].map(([n, sz]) => style("Heading" + n, "heading " + n, `<w:keepNext/><w:spacing w:before="${n === 1 ? 320 : 240}" w:after="100"/><w:outlineLvl w:val="${n - 1}"/>`, `<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/><w:b/><w:sz w:val="${sz}"/><w:color w:val="1B1B1B"/>`)).join("\n")}
${style("RoleUser", "Role User", '<w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="2" w:color="B9B9B3"/></w:pBdr><w:spacing w:before="320" w:after="120"/>', '<w:b/><w:spacing w:val="30"/><w:sz w:val="18"/><w:color w:val="6A6A66"/>')}
${style("RoleAssistant", "Role Assistant", '<w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="2" w:color="9DB7D1"/></w:pBdr><w:spacing w:before="320" w:after="120"/>', '<w:b/><w:spacing w:val="30"/><w:sz w:val="18"/><w:color w:val="2F5D8A"/>')}
${style("Code", "Code", '<w:keepLines/><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="DCDCD7"/><w:left w:val="single" w:sz="4" w:space="6" w:color="DCDCD7"/><w:bottom w:val="single" w:sz="4" w:space="4" w:color="DCDCD7"/><w:right w:val="single" w:sz="4" w:space="6" w:color="DCDCD7"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="FAFAF8"/><w:spacing w:before="0" w:after="160" w:line="260" w:lineRule="auto"/><w:ind w:left="120" w:right="120"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/>')}
${style("CodeLabel", "Code Label", '<w:keepNext/><w:spacing w:before="80" w:after="20"/><w:ind w:left="120"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="17"/><w:color w:val="6A6A66"/>')}
${style("Quote", "Quote", '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="C9C9C3"/></w:pBdr><w:ind w:left="300"/>', '<w:color w:val="555555"/>')}
${style("ListParagraph", "List Paragraph", '<w:spacing w:after="60"/><w:contextualSpacing/>', "")}
${style("TableText", "Table Text", '<w:spacing w:after="0" w:line="260" w:lineRule="auto"/>', '<w:sz w:val="20"/>')}
${style("TableGap", "Table Gap", '<w:spacing w:after="60"/>', '<w:sz w:val="8"/>')}
${style("Footer", "footer", '<w:tabs><w:tab w:val="right" w:pos="9638"/></w:tabs><w:spacing w:after="0"/>', '<w:sz w:val="17"/><w:color w:val="8A8A85"/>')}
</w:styles>`;

    const lvl = (n, fmt, txt, font2) => `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${txt}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${360 + n * 360}" w:hanging="300"/></w:pPr>${font2 || ""}</w:lvl>`;
    const bullets = ["\u2022", "\u25E6", "\u25AA", "\u2022"];
    const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${NS}>
<w:abstractNum w:abstractNumId="0">${bullets.map((b, n) => lvl(n, "bullet", b, '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/></w:rPr>')).join("")}</w:abstractNum>
<w:abstractNum w:abstractNumId="1">${[0, 1, 2, 3].map(n => lvl(n, n % 2 ? "lowerLetter" : "decimal", `%${n + 1}.`)).join("")}</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
${nums.map(id => `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join("")}
</w:numbering>`;

    const fld = (instr) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr>${wr(o.title.length > 60 ? o.title.slice(0, 59) + "…" : o.title)}<w:r><w:tab/></w:r>${wr("Page ")}${fld("PAGE")}${wr(" of ")}${fld("NUMPAGES")}</w:p></w:ftr>`;
    const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const files = [
      { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>` },
      { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>` },
      { name: "word/_rels/document.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>` },
      { name: "word/document.xml", data: document }, { name: "word/styles.xml", data: styles },
      { name: "word/numbering.xml", data: numbering }, { name: "word/footer1.xml", data: footer },
      { name: "docProps/core.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${X(o.title)}</dc:title><dc:creator>Simple WebUI</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>` },
      { name: "docProps/app.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Simple WebUI</Application></Properties>` }
    ];
    return zipStore(files, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  }

  /* ---------------------------------------------------------------- run an export */
  function saveBlob(name, blob) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function runExport(chat, o) {
    const fmt = FORMATS.find(f => f.id === o.format) || FORMATS[0];
    const base = `${slug(o.title)}-${stamp()}`;
    if (fmt.id === "pdf") {
      toast("Creating your PDF…");
      try { saveBlob(base + ".pdf", await buildPdfBlob(chat, o, (n, t) => { if (t > 3 && n % 5 === 0) toast(`Creating your PDF… page ${n} of ${t}`); })); toast("PDF exported"); }
      catch (e) { console.error(e); toast("Couldn't create the PDF file directly, so the print window opened. Choose Save as PDF there."); printPdf(chat, o); }
      return;
    }
    else if (fmt.id === "docx") saveBlob(base + ".docx", buildDocx(chat, o));
    else if (fmt.id === "md") saveBlob(base + ".md", new Blob([buildMarkdown(chat, o)], { type: "text/markdown;charset=utf-8" }));
    else if (fmt.id === "html") saveBlob(base + ".html", new Blob([buildHtml(chat, o, false)], { type: "text/html;charset=utf-8" }));
    else if (fmt.id === "txt") saveBlob(base + ".txt", new Blob([buildText(chat, o)], { type: "text/plain;charset=utf-8" }));
    else saveBlob(base + ".json", new Blob([bundle([chat])], { type: "application/json" }));
    toast(`${fmt.name} exported`);
  }

  /* ---------------------------------------------------------------- dialog */
  function syncDialog() {
    document.querySelectorAll("#exportFormats .fmt").forEach(b => { const on = b.dataset.id === opts.format; b.classList.toggle("active", on); b.setAttribute("aria-checked", on); });
    const f = opts.format;
    $("optPageRow").hidden = !(f === "pdf" || f === "docx"); $("optCoverRow").hidden = !["pdf", "docx", "html"].includes(f);
    $("optThinkingRow").hidden = f === "json"; $("optFilesRow").hidden = f === "json";
    $("exportPage").value = opts.page; $("exportCover").checked = opts.cover; $("exportThinking").checked = opts.thinking; $("exportFiles").checked = opts.fileContents;
    const fmt = FORMATS.find(x => x.id === f); $("exportGo").textContent = "Export " + fmt.name; $("exportPrint").hidden = f !== "pdf";
    $("exportFmtDesc").textContent = fmt.desc;
  }
  function open() {
    const chat = currentChat();
    if (!chat || !chat.messages.length) { toast("Nothing to export yet."); return; }
    closeMenu();
    const list = $("exportFormats");
    if (!list.children.length) FORMATS.forEach(f => {
      const b = el("button", "fmt"); b.type = "button"; b.dataset.id = f.id; b.setAttribute("role", "radio");
      b.append(el("span", "fmt-ext", "." + f.ext), el("span", "fmt-name", f.name));
      b.onclick = () => { opts.format = f.id; save(); syncDialog(); };
      list.append(b);
    });
    $("exportTitle").value = chat.title.replace(/\s+/g, " ").trim();
    syncDialog(); $("exportDialog").showModal();
  }
  $("exportPage").addEventListener("change", e => { opts.page = e.target.value; save(); });
  $("exportCover").addEventListener("change", e => { opts.cover = e.target.checked; save(); });
  $("exportThinking").addEventListener("change", e => { opts.thinking = e.target.checked; save(); });
  $("exportFiles").addEventListener("change", e => { opts.fileContents = e.target.checked; save(); });
  $("exportPrint").onclick = () => {
    const chat = currentChat(); if (!chat) return;
    const o = { ...opts, title: $("exportTitle").value.trim() || chat.title };
    $("exportDialog").close(); setTimeout(() => printPdf(chat, o), 60);
  };
  $("exportCancel").onclick = () => $("exportDialog").close();
  $("exportClose").onclick = () => $("exportDialog").close();
  $("exportCopy").onclick = async () => {
    const chat = currentChat(); if (!chat) return;
    const ok = await copyText(buildMarkdown(chat, { ...opts, title: $("exportTitle").value.trim() || chat.title }));
    toast(ok ? "Chat copied as Markdown" : "Copy failed");
  };
  $("exportForm").addEventListener("submit", e => {
    e.preventDefault();
    const chat = currentChat(); if (!chat) return;
    const o = { ...opts, title: $("exportTitle").value.trim() || chat.title };
    $("exportDialog").close();
    setTimeout(() => runExport(chat, o), 60);
  });
  $("exportBtn").onclick = open;

  window.ChatExport = { buildPdfBlob, open, buildMarkdown, buildHtml, buildDocx, buildText, parseBlocks };
})();
