// Repo Viewer: Library, file tree, folder view, Markdown and Mermaid.
import { $, LS, MD_HEADS, body, decUri, encPath, esc, fmt, ic, loadScript, main, parent, splitFm } from './core.js';
import { hasLang, highlight, hlLang, icon, loadLang } from './types.js';
import { R, RD, blobUrl, cur, curDir, dH, fH, gh, ghLink, setView } from './state.js';
import { setCrumbs } from './route.js';
import { loadFile, needsLoad } from './repos.js';

export function renderTree() {
  const sub = d =>
    d.dirs
      .map(j => {
        const c = RD.dirs[j],
          o = RD.open.has(c.path);
        return `<li><div class="dr${curDir === c.path ? ' on' : ''}"><button class="tg" data-d="${j}" aria-expanded="${o}" aria-label="${o ? 'Collapse' : 'Expand'} ${esc(c.name)}">${ic(o ? 'i-down' : 'i-chev')}</button><a href="${dH(c.path)}">${ic('i-dir', 'dirc')}<span>${esc(c.name)}</span></a></div>${o ? `<ul>${sub(c)}</ul>` : ''}</li>`;
      })
      .join('') +
    d.files
      .map(
        i =>
          `<li><a href="${fH(RD.files[i])}" class="${cur && cur.i === i ? 'on' : ''}">${ic(icon(RD.files[i]))}<span>${esc(RD.files[i].name)}</span></a></li>`,
      )
      .join('');
  $('#tree').innerHTML = sub(RD.dirs[0]);
  const on = $('#tree a.on') || $('#tree .dr.on'),
    s = $('#side');
  if (on && (on.offsetTop < s.scrollTop || on.offsetTop > s.scrollTop + s.clientHeight - 40))
    s.scrollTop = on.offsetTop - s.clientHeight / 2;
}

export function expandTo(p) {
  while (p) {
    RD.open.add(p);
    p = parent(p);
  }
}
/* the repository's last 10 opened files, newest first */
const recentKey = () => 'gv-r-' + R.id;
export const recent = () =>
  LS.get(recentKey(), [])
    .map(p => RD.byPath.get(p))
    .filter(Boolean);
export const pushRecent = f =>
  LS.set(recentKey(), [f.path, ...LS.get(recentKey(), []).filter(p => p !== f.path)].slice(0, 10));

export function showDir(d, signal) {
  body.classList.add('prose');
  setView(null, d.path);
  expandTo(d.path);
  renderTree();
  const rows =
    d.dirs
      .map(
        j =>
          `<li><a href="${dH(RD.dirs[j].path)}">${ic('i-dir', 'dirc')}<span class="nm">${esc(RD.dirs[j].name)}</span></a></li>`,
      )
      .join('') +
    d.files
      .map(i => {
        const f = RD.files[i];
        return `<li><a href="${fH(f)}">${ic(icon(f))}<span class="nm">${esc(f.name)}</span><span class="sz">${fmt(f.size)}</span></a></li>`;
      })
      .join('');
  let head;
  if (!d.path) {
    const rec = recent();
    head = `<section class="card"><h1>${esc(R.name)}</h1><div class="meta">${R.sha ? esc(R.sha.slice(0, 7)) + ' · ' : ''}${RD.files.length.toLocaleString()} file${RD.files.length === 1 ? '' : 's'} · ${fmt(R.size)} · imported ${esc(new Date(R.at).toLocaleString('en-US'))}</div>
    <div class="tools">${ghLink('', 'GitHub', 1)}<button id="gedit" data-act="edit">Update…</button></div>
    ${rec.length ? `<div class="rdh">Recent files</div><div class="chips">${rec.map(f => `<a href="${fH(f)}" title="${esc(f.path)}">${esc(f.name)}</a>`).join('')}</div>` : ''}</section>`;
  } else
    head = `<div class="meta dm">${d.dirs.length + d.files.length} item${d.dirs.length + d.files.length === 1 ? '' : 's'}</div>`;
  setCrumbs(d.path, false);
  main.innerHTML = head + `<ul class="list">${rows || '<li class="note">Empty folder</li>'}</ul><div id="rd"></div>`;
  const rf = d.files.map(i => RD.files[i]).find(f => /^readme(\.md|\.markdown)?$/i.test(f.name));
  if (rf && rf.kind === 't') {
    const el = $('#rd');
    el.innerHTML = `<div class="rdh">${ic('i-md')}${esc(rf.name)}</div><article class="md"></article>`;
    const go = () => {
      if (!signal.aborted && rf.text != null) renderMd(el.lastChild, rf.text, rf.path);
    };
    needsLoad(rf) ? loadFile(rf).then(go, () => {}) : go();
  }
}
/* Markdown comes from other people's repositories, and a translation is model output: both are untrusted. So:
   - it is drawn in the shadow root of its <article class="md">: the app's stylesheet, its queries and its delegated
     clicks never meet it, and its nodes cannot shadow the app's ids or globals;
   - the article contains it (style.css): nothing inside can be positioned or painted outside the article's box;
   - only the tags and attributes below survive: no SVG or MathML, no style, no popover or dialog, no class except
     a code block's language;
   - every link and image URL is classified while the content is still inert (DOMPurify returns it in a document
     without a window), so nothing loads or navigates before its URL has been looked at */
const MD_PURIFY = {
  ALLOWED_TAGS: [
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'p',
    'br',
    'hr',
    'blockquote',
    'pre',
    'code',
    'em',
    'strong',
    'b',
    'i',
    'u',
    'del',
    's',
    'ins',
    'sub',
    'sup',
    'kbd',
    'samp',
    'var',
    'mark',
    'abbr',
    'cite',
    'q',
    'small',
    'span',
    'div',
    'ul',
    'ol',
    'li',
    'dl',
    'dt',
    'dd',
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'th',
    'td',
    'caption',
    'figure',
    'figcaption',
    'a',
    'img',
    'details',
    'summary',
    'input',
  ],
  ALLOWED_ATTR: [
    'href',
    'src',
    'alt',
    'title',
    'align',
    'valign',
    'width',
    'height',
    'colspan',
    'rowspan',
    'start',
    'type',
    'checked',
    'disabled',
    'open',
    'lang',
    'dir',
    'class',
    'id',
    'name',
  ],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  /* ids and names only become anchors inside the shadow root, which takes no part in named access, so one called
     "reset" or "title" is kept rather than dropped */
  SANITIZE_DOM: false,
  RETURN_DOM_FRAGMENT: true,
};
/* the stylesheets of every shadow root: Markdown and syntax colours, the latter also the document's (the code view).
   They are live, so what was drawn before they are filled is styled when they are; a sheet that cannot be fetched
   stays empty. Filled once at start-up, without holding up the first page */
const MD_SHEET = new CSSStyleSheet(),
  HL_SHEET = new CSSStyleSheet();
export function loadMdStyles() {
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, HL_SHEET];
  for (const [sh, u] of [
    [MD_SHEET, 'app/md.css'],
    [HL_SHEET, 'app/hl.css'],
  ])
    fetch(u)
      .then(r => (r.ok ? r.text() : Promise.reject(Error(u))))
      .then(t => sh.replace(t))
      .catch(() => {});
}
/* the base URL for Markdown at dir, for classify() */
const REPO = 'https://repo.invalid',
  repoBase = dir => REPO + '/' + (dir ? encPath(dir) + '/' : '');
/* a URL in Markdown at base: a file or folder of the repository { path }, a web page { web }, an e-mail address or
   phone number { mail }, or null for anything else (javascript:, data:, a custom scheme, unparsable). The repository
   is a made-up https origin, so the browser's own URL parser decides what is relative: "//host", "http:host" and
   "\\host" name another host, while "https:x" is a path in the repository, as it would be on the page */
function classify(raw, base) {
  let u;
  try {
    u = new URL(raw, base);
  } catch (e) {
    return null;
  }
  if (u.origin === REPO)
    return {
      path: u.pathname.slice(1).split('/').map(decUri).join('/').replace(/\/+$/, ''),
    };
  if (u.protocol === 'https:' || u.protocol === 'http:') return { web: u.href };
  if (u.protocol === 'mailto:' || u.protocol === 'tel:') return { mail: u.href };
  return null;
}
/* a link that opens in a new tab and sends no referrer (an HTML or an SVG <a>) */
const newTab = (a, href) => {
  a.setAttribute('href', href);
  a.setAttribute('target', '_blank');
  a.setAttribute('rel', 'noopener noreferrer');
};
/* a "#…" link in rendered Markdown (data-to: the name, lower-cased) scrolls to the heading or anchor of that name;
   the app's own links start with "#" too, so only those are taken */
function onAnchor(e) {
  const a = e.target.closest('a[data-to]');
  if (!a) return;
  e.preventDefault();
  const k = a.dataset.to,
    t = [...this.querySelectorAll('[data-anchor]')].find(h => h.dataset.anchor === k || h.dataset.id === k);
  t && t.scrollIntoView({ behavior: 'smooth' });
}
/* the shadow root of article el, holding text rendered as Markdown (front matter shown as a block). path: the
   file's path, for its relative links and images */
export function renderMd(el, text, path) {
  let root = el.shadowRoot;
  if (!root) {
    root = el.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [MD_SHEET, HL_SHEET];
    root.addEventListener('click', onAnchor);
  }

  if (!window.marked || !window.DOMPurify) {
    root.innerHTML = `<pre>${esc(text)}</pre>`;
    return;
  }
  const [, rest, fm] = splitFm(text),
    frag = DOMPurify.sanitize(marked.parse(rest, { gfm: true }), MD_PURIFY),
    base = repoBase(parent(path));
  /* class: only a code block's language; inputs: only task-list checkboxes, which cannot be ticked; id and name:
     kept only as anchors for "#…" links */
  for (const x of frag.querySelectorAll('[class],[id],[name],input')) {
    const lang = x.localName === 'code' && (x.getAttribute('class') || '').match(/(?:^|\s)(language-[\w+#.-]+)/);
    x.removeAttribute('class');
    if (lang) x.className = lang[1];
    const anchor = x.getAttribute('id') || x.getAttribute('name');
    x.removeAttribute('id');
    x.removeAttribute('name');
    if (anchor) x.dataset.anchor = anchor.toLowerCase();
    if (x.localName === 'input') {
      if ((x.getAttribute('type') || '').toLowerCase() !== 'checkbox') x.remove();
      else x.disabled = true;
    }
  }
  frag.querySelectorAll('blockquote>p:first-child').forEach(p => {
    const m =
      p.firstChild &&
      p.firstChild.nodeType === 3 &&
      p.firstChild.textContent.match(/^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/);
    if (!m) return;
    p.firstChild.textContent = p.firstChild.textContent.slice(m[0].length);
    const b = p.ownerDocument.createElement('b');
    b.className = 'al';
    b.textContent = m[1];
    p.prepend(b);
    p.closest('blockquote').classList.add('al-' + m[1].toLowerCase());
  });
  /* no prototype, so a heading named "constructor" or "toString" is not taken as seen */
  const seen = Object.create(null);
  frag.querySelectorAll(MD_HEADS).forEach(h => {
    let s = h.textContent
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s/g, '-');
    if (s in seen) s += '-' + ++seen[s];
    else seen[s] = 0;
    /* a heading's own id stays an anchor too */
    if (h.dataset.anchor && h.dataset.anchor !== s) h.dataset.id = h.dataset.anchor;
    h.dataset.anchor = s;
  });
  for (const a of frag.querySelectorAll('a')) {
    const href = a.getAttribute('href');
    a.removeAttribute('href');
    if (href == null) continue;
    if (href.startsWith('#')) {
      a.href = href;
      a.dataset.to = decUri(href.slice(1)).toLowerCase();
      continue;
    }
    const c = classify(href, base);
    if (!c) continue;
    if (c.web) {
      newTab(a, c.web);
      continue;
    }
    if (c.mail) {
      a.href = c.mail;
      a.rel = 'noreferrer';
      continue;
    }
    const f = RD.byPath.get(c.path);
    if (f) a.href = fH(f);
    else if (RD.dirIdx.has(c.path)) a.href = dH(c.path);
    else if (R.full) newTab(a, gh(c.path));
  }
  /* an image shows a file of the repository, a data: URL or an https image; anything else becomes a note */
  for (const img of frag.querySelectorAll('img')) {
    const src = img.getAttribute('src') || '';
    img.removeAttribute('src');
    if (/^data:image\//i.test(src)) {
      img.src = src;
      continue;
    }
    const c = classify(src, base),
      f = c && c.path != null ? RD.byPath.get(c.path) : null;
    if (f && f.kind === 'i') {
      if (f.bytes) img.src = blobUrl(f);
      else
        loadFile(f).then(
          () => {
            if (f.bytes && img.isConnected) img.src = blobUrl(f);
          },
          () => {},
        );
      continue;
    }
    if (c && c.web && c.web.startsWith('https:')) {
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.src = c.web;
      continue;
    }
    const s = img.ownerDocument.createElement('span');
    s.className = 'rimg';
    s.textContent = 'image: ' + (img.alt || src.split('/').pop() || 'external');
    img.replaceWith(s);
  }
  root.innerHTML = fm ? `<pre class="fm"><code>${esc(fm)}</code></pre>` : '';
  root.append(frag);
  renderMermaid(root);
  if (window.hljs)
    root.querySelectorAll('pre code').forEach(c => {
      if (c.closest('.fm')) return;
      const lang = ((c.className.match(/language-(\S+)/) || [])[1] || '').toLowerCase();
      if (!lang || lang === 'mermaid') return;
      const g = hlLang(lang);
      if (!g) return;
      const hl = () => {
        if (!c.isConnected) return;
        const html = highlight(c.textContent, g);
        if (html == null) return;
        c.innerHTML = html;
        c.classList.add('hljs');
      };
      if (hasLang(g)) hl();
      else loadLang(g).then(ok => ok && hl());
    });
}
let mmdN = 0;
/* rendered SVGs by theme colours and source, the oldest dropped past 50 */
const mmdCache = new Map();
/* each drawn diagram keeps its source, so a theme change can redraw it in place */
const mmdSrc = new WeakMap();
export function rethemeMermaid() {
  for (const art of main.querySelectorAll('article.md')) {
    const root = art.shadowRoot;
    if (!root) continue;
    let n = 0;
    for (const d of root.querySelectorAll('.mmd')) {
      const src = mmdSrc.get(d);
      if (src == null) continue;
      const pre = document.createElement('pre'),
        code = pre.appendChild(document.createElement('code'));
      code.className = 'language-mermaid';
      code.textContent = src;
      d.replaceWith(pre);
      n++;
    }
    if (n) renderMermaid(root);
  }
}
const loadMermaid = () =>
  loadScript('lib/mermaid.min.js').then(() => window.mermaid || Promise.reject(Error('missing')));
function themeColors() {
  const p = document.createElement('span');
  p.style.display = 'none';
  document.body.appendChild(p);
  const c = Object.fromEntries(
    ['bg', 'fg', 'strong', 'subtle', 'hi', 'faded', 'salient'].map(n => {
      p.style.color = `var(--${n})`;
      return [n, getComputedStyle(p).color];
    }),
  );
  p.remove();
  return c;
}
/* give a drawn diagram its natural width and a viewBox tight around the drawing; CSS fits it to the column
   until it is tapped (.fit) */
function fitBox(sv) {
  const mw = parseFloat(sv.style.maxWidth);
  sv.style.removeProperty('max-width');
  sv.removeAttribute('height');
  if (mw) sv.setAttribute('width', mw);
  try {
    const b = sv.getBBox();
    if (!b || b.width < 1 || b.height < 1) return;
    const p = 8,
      vb = [b.x - p, b.y - p, b.width + 2 * p, b.height + 2 * p].map(v => Math.round(v * 10) / 10);
    sv.setAttribute('viewBox', vb.join(' '));
    sv.setAttribute('width', vb[2]);
  } catch (e) {}
}
/* a diagram's links ("click A href …"): a web page opens in a new tab, anything else is no link at all, so a diagram
   can neither navigate the app nor move it to another of its addresses */
const XLINK = 'http://www.w3.org/1999/xlink';
function safeLinks(d) {
  for (const a of d.querySelectorAll('a')) {
    const raw = a.getAttribute('href') ?? a.getAttributeNS(XLINK, 'href'),
      c = raw == null ? null : classify(raw, repoBase(''));
    a.removeAttribute('href');
    a.removeAttributeNS(XLINK, 'href');
    a.removeAttribute('target');
    if (c && c.web) newTab(a, c.web);
  }
}
async function renderMermaid(el) {
  const blocks = [...el.querySelectorAll('pre>code.language-mermaid')];
  if (!blocks.length) return;
  let m;
  try {
    m = await loadMermaid();
  } catch (e) {
    return;
  }
  try {
    await Promise.race([
      Promise.all([document.fonts.load('400 14px "Roboto Mono"'), document.fonts.load('700 14px "Roboto Mono"')]).then(
        () => document.fonts.ready,
      ),
      new Promise(r => setTimeout(r, 2500)),
    ]);
  } catch (e) {}
  const c = themeColors(),
    key = JSON.stringify(c);
  m.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    /* settings a diagram's own %%{init}%% cannot change: mermaid draws in the app's document before the SVG is
       moved into the shadow root, so a diagram must not bring its own CSS or theme */
    secure: [
      'secure',
      'securityLevel',
      'startOnLoad',
      'maxTextSize',
      'maxEdges',
      'suppressErrorRendering',
      'theme',
      'themeCSS',
      'themeVariables',
      'fontFamily',
      'altFontFamily',
      'htmlLabels',
      'dompurifyConfig',
    ],
    theme: 'base',
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    fontFamily: 'Roboto Mono, ui-monospace, monospace',
    themeVariables: {
      darkMode: false,
      background: c.bg,
      fontSize: '14px',
      primaryColor: c.hi,
      primaryTextColor: c.strong,
      primaryBorderColor: c.salient,
      lineColor: c.faded,
      secondaryColor: c.subtle,
      tertiaryColor: c.bg,
      textColor: c.fg,
      mainBkg: c.hi,
      nodeBorder: c.salient,
      clusterBkg: c.bg,
      clusterBorder: c.faded,
      titleColor: c.strong,
      edgeLabelBackground: c.bg,
      actorBkg: c.hi,
      actorBorder: c.salient,
      actorTextColor: c.strong,
      actorLineColor: c.faded,
      signalColor: c.fg,
      signalTextColor: c.fg,
      labelBoxBkgColor: c.subtle,
      labelBoxBorderColor: c.faded,
      labelTextColor: c.fg,
      loopTextColor: c.fg,
      noteBkgColor: c.subtle,
      noteTextColor: c.fg,
      noteBorderColor: c.faded,
      activationBkgColor: c.subtle,
      activationBorderColor: c.faded,
      sequenceNumberColor: c.bg,
    },
  });
  for (const code of blocks) {
    const pre = code.parentNode;
    if (!pre || !pre.isConnected) continue;
    const src = code.textContent,
      k = key + '\n' + src;
    let svg = mmdCache.get(k);
    if (!svg) {
      const id = 'mmd' + ++mmdN;
      try {
        svg = (await m.render(id, src)).svg;
        mmdCache.set(k, svg);
        if (mmdCache.size > 50) mmdCache.delete(mmdCache.keys().next().value);
      } catch (e) {
        document.getElementById(id)?.remove();
        document.getElementById('d' + id)?.remove();
        if (pre.isConnected && !pre.previousElementSibling?.classList.contains('mmd-err')) {
          const n = document.createElement('div');
          n.className = 'mmd-err';
          n.textContent = 'Mermaid: ' + String((e && e.message) || e).split('\n')[0];
          pre.before(n);
        }
        continue;
      }
    }
    if (!pre.isConnected) continue;
    const d = document.createElement('div');
    d.className = 'mmd fit';
    d.title = 'Tap to zoom';
    d.innerHTML = svg;
    safeLinks(d);
    const sv = d.querySelector('svg');
    mmdSrc.set(d, src);
    d.addEventListener('click', () => d.classList.toggle('fit'));
    pre.replaceWith(d);
    if (sv) fitBox(sv);
  }
}
export function splitLines(html) {
  const out = [],
    st = [],
    re = /<(\/?)span([^>]*)>/g;
  for (const line of html.split('\n')) {
    const pre = st.join('');
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(line))) m[1] ? st.pop() : st.push(`<span${m[2]}>`);
    out.push(pre + line + '</span>'.repeat(st.length));
  }
  return out;
}
