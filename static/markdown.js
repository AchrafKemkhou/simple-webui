/* Small Markdown renderer. No dependencies and no innerHTML of user text:
   everything is escaped, only tags generated here are emitted, and link
   targets are limited to http(s) and mailto.
   Markdown.render(text, { exists: title => bool })  ->  HTML string
   Markdown.links(text)                               ->  titles used as [[wikilinks]] */
(function () {
  "use strict";
  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const SAFE_URL = /^(?:https?:\/\/|mailto:)/i;
  const WIKI = /!?\[\[([^\[\]|#\n]+?)(?:#([^\[\]|\n]*))?(?:\|([^\[\]\n]*))?\]\]/g;

  /* ----------------------------------------------------------- inline */
  function inline(src, opts) {
    const stash = [];
    const hold = html => "\u0000" + (stash.push(html) - 1) + "\u0000";
    let s = src.replace(/\u0000/g, "");

    // code spans first, so nothing inside them is touched
    s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, __, code) => hold("<code>" + esc(code.trim()) + "</code>"));
    s = esc(s);

    // [[wikilinks]] and ![[embeds]] (shown as links)
    if (opts.notes !== false) s = s.replace(/!?\[\[([^\[\]|#\n]+?)(?:#([^\[\]|\n]*))?(?:\|([^\[\]\n]*))?\]\]/g, (_, title, heading, alias) => {
      const t = title.trim(), shown = (alias || (heading ? t + " › " + heading : t)).trim();
      const missing = opts.exists && !opts.exists(t.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"'));
      return hold(`<a href="#" class="wikilink${missing ? " missing" : ""}" data-note="${t}">${shown}</a>`);
    });

    // images (only inline data: images are shown; others become links) and links
    s = s.replace(/!\[([^\]\n]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt, url) => {
      const u = url.replace(/&amp;/g, "&");
      if (/^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(u)) return hold(`<img src="${esc(u)}" alt="${alt}">`);
      return SAFE_URL.test(u) ? hold(`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${alt || esc(u)}</a>`) : alt;
    });
    s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, text, url) => {
      const u = url.replace(/&amp;/g, "&");
      return SAFE_URL.test(u) ? hold(`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${emphasis(text)}</a>`) : text;
    });
    s = s.replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, (_, url) => hold(`<a href="${esc(url.replace(/&amp;/g, "&"))}" target="_blank" rel="noopener noreferrer">${url}</a>`));
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<>"]+)/g, (_, pre, url) => {
      const trail = (url.match(/[.,;:!?)\]]+$/) || [""])[0];
      const clean = url.slice(0, url.length - trail.length);
      return pre + hold(`<a href="${esc(clean.replace(/&amp;/g, "&"))}" target="_blank" rel="noopener noreferrer">${clean}</a>`) + trail;
    });

    s = emphasis(s);
    // #tags
    if (opts.notes !== false) s = s.replace(/(^|[\s(])#([A-Za-z][\w/-]*)/g, (_, pre, tag) => pre + hold(`<span class="tag">#${tag}</span>`));
    s = s.replace(/\n/g, "<br>");
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => stash[+i]);
  }
  function emphasis(s) {
    return s
      .replace(/\*\*\*([^*\n]+?)\*\*\*/g, "<strong><em>$1</em></strong>")
      .replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^\w_])__([^_\n]+?)__(?![\w_])/g, "$1<strong>$2</strong>")
      .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\*)/g, "$1<em>$2</em>")
      .replace(/(^|[^\w_])_(?!\s)([^_\n]+?)_(?![\w_])/g, "$1<em>$2</em>")
      .replace(/~~([^~\n]+?)~~/g, "<del>$1</del>")
      .replace(/==([^=\n]+?)==/g, "<mark>$1</mark>");
  }

  /* ------------------------------------------------------------ blocks */
  const RE = {
    fence: /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/,
    heading: /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/,
    hr: /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/,
    quote: /^\s{0,3}>/,
    list: /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/,
    tableSep: /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/
  };
  const indentOf = l => l.match(/^\s*/)[0].replace(/\t/g, "    ").length;
  const startsBlock = l => RE.fence.test(l) || RE.heading.test(l) || RE.hr.test(l) || RE.quote.test(l) || RE.list.test(l);

  function splitRow(line) {
    let t = line.trim();
    if (t.startsWith("|")) t = t.slice(1);
    if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
    return t.split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, "|"));
  }

  function blocks(lines, opts) {
    const out = []; let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }

      let m = line.match(RE.fence);
      if (m) {
        const mark = m[1], lang = m[2], buf = []; i++;
        const close = new RegExp("^\\s{0,3}" + (mark[0] === "`" ? "`" : "~") + "{" + mark.length + ",}\\s*$");
        while (i < lines.length && !close.test(lines[i])) buf.push(lines[i++]);
        i++;                                              // closing fence (or end of text while streaming)
        const code = buf.join("\n");
        const html = window.Highlight && typeof Highlight.render === "function" ? Highlight.render(code, lang) : esc(code);
        out.push(`<pre><code${lang ? ` class="language-${esc(lang)}"` : ""}>${html}</code></pre>`);
        continue;
      }
      if ((m = line.match(RE.heading))) { out.push(`<h${m[1].length}>${inline(m[2], opts)}</h${m[1].length}>`); i++; continue; }
      if (RE.hr.test(line)) { out.push("<hr>"); i++; continue; }

      if (RE.quote.test(line)) {
        const buf = [];
        while (i < lines.length && RE.quote.test(lines[i])) buf.push(lines[i++].replace(/^\s{0,3}>\s?/, ""));
        const callout = buf[0].match(/^\[!(\w+)\][+-]?\s*(.*)$/);
        if (callout) {
          const kind = callout[1].toLowerCase(), title = callout[2] || kind.charAt(0).toUpperCase() + kind.slice(1);
          out.push(`<div class="callout callout-${esc(kind)}"><div class="callout-title">${inline(title, opts)}</div>${blocks(buf.slice(1), opts)}</div>`);
        } else out.push(`<blockquote>${blocks(buf, opts)}</blockquote>`);
        continue;
      }

      if (line.includes("|") && i + 1 < lines.length && RE.tableSep.test(lines[i + 1]) && lines[i + 1].includes("-")) {
        const head = splitRow(line), aligns = splitRow(lines[i + 1]).map(c => c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : c.startsWith(":") ? "left" : "");
        i += 2; const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes("|")) rows.push(splitRow(lines[i++]));
        const cell = (tag, t, k) => `<${tag}${aligns[k] ? ` style="text-align:${aligns[k]}"` : ""}>${inline(t || "", opts)}</${tag}>`;
        out.push(`<table><thead><tr>${head.map((h, k) => cell("th", h, k)).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${head.map((_, k) => cell("td", r[k], k)).join("")}</tr>`).join("")}</tbody></table>`);
        continue;
      }

      if ((m = line.match(RE.list))) {
        const base = indentOf(line), ordered = /\d/.test(m[2]), items = [];
        let cur = null;
        while (i < lines.length) {
          const l = lines[i].replace(/^\t+/, t => "    ".repeat(t.length));
          if (!l.trim()) {
            let j = i + 1; while (j < lines.length && !lines[j].trim()) j++;
            if (j < lines.length && cur && (indentOf(lines[j]) > base || (RE.list.test(lines[j]) && indentOf(lines[j]) >= base))) { cur.push(""); i++; continue; }
            break;
          }
          const lm = l.match(RE.list), ind = indentOf(l);
          if (lm && ind <= base + 1 && ind >= base - 1 && /\d/.test(lm[2]) === ordered) { cur = [lm[3]]; cur.strip = base + lm[2].length + 1; items.push(cur); i++; continue; }
          if (ind > base && cur) { cur.push(l.slice(Math.min(ind, cur.strip))); i++; continue; }
          if (cur && !lm && !startsBlock(l)) { cur.push(l); i++; continue; }   // lazy continuation
          break;
        }
        const tag = ordered ? "ol" : "ul", start = ordered && parseInt(m[2], 10) !== 1 ? ` start="${parseInt(m[2], 10)}"` : "";
        const html = items.map(it => {
          let first = it[0], task = "";
          const t = first.match(/^\[([ xX])\]\s+(.*)$/);
          if (t) { task = `<input type="checkbox" disabled${t[1] !== " " ? " checked" : ""}> `; first = t[2]; }
          const inner = blocks([first, ...it.slice(1)], opts);
          const tight = inner.replace(/^<p>([\s\S]*?)<\/p>/, "$1");
          const body = (it.length === 1 || !/\n\s*\n/.test(it.join("\n"))) ? tight : inner;
          return `<li${t ? ' class="task"' : ""}>${task}${body}</li>`;
        }).join("");
        out.push(`<${tag}${start}>${html}</${tag}>`);
        continue;
      }

      const para = [];
      while (i < lines.length && lines[i].trim() && (para.length === 0 || !startsBlock(lines[i]))) {
        if (para.length && lines[i].includes("|") && i + 1 < lines.length && RE.tableSep.test(lines[i + 1]) && lines[i + 1].includes("-")) break;
        para.push(lines[i++]);
      }
      out.push("<p>" + inline(para.join("\n"), opts) + "</p>");
    }
    return out.join("");
  }

  function render(text, opts) {
    return blocks(String(text).replace(/\r\n?/g, "\n").split("\n"), opts || {});
  }

  /* titles linked with [[wikilinks]], ignoring code */
  function links(text) {
    const clean = String(text).replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g, "").replace(/`[^`\n]*`/g, "");
    const found = [], seen = new Set();
    for (const m of clean.matchAll(WIKI)) {
      const t = m[1].trim();
      if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); found.push(t); }
    }
    return found;
  }

  window.Markdown = { render, links, escape: esc };
})();
