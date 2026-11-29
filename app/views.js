// Repo Viewer: Library, file tree, folder view, Markdown and Mermaid.
import { $, LS, body, decUri, esc, fmt, ic, loadScript, main, parent, resolve, splitFm } from './core.js';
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
/* Markdown comes from other people's repositories. Besides DOMPurify's defaults, drop <style> (it could restyle the
   app or read attribute values) and <form>; drop style attributes and popovers, which could lay a link or a fake
   screen over the whole app (GitHub drops style too; tables align with the align attribute); drop data-* attributes
   (the app's own buttons use them, e.g. data-act); and prefix id/name with "user-content-" so a README cannot shadow
   the app's elements such as #skey */
const MD_PURIFY = {
  FORBID_TAGS: ['style', 'form'],
  FORBID_ATTR: ['style', 'popover', 'popovertarget', 'popovertargetaction'],
  ALLOW_DATA_ATTR: false,
  SANITIZE_NAMED_PROPS: true,
};
export function renderMd(el, text, path) {
  if (!window.marked || !window.DOMPurify) {
    el.innerHTML = `<pre>${esc(text)}</pre>`;
    return;
  }
  const [, rest, fm] = splitFm(text);
  el.innerHTML =
    (fm ? `<pre class="fm"><code>${esc(fm)}</code></pre>` : '') +
    DOMPurify.sanitize(marked.parse(rest, { gfm: true }), MD_PURIFY);
  el.querySelectorAll('blockquote>p:first-child').forEach(p => {
    const m =
      p.firstChild &&
      p.firstChild.nodeType === 3 &&
      p.firstChild.textContent.match(/^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/);
    if (!m) return;
    p.firstChild.textContent = p.firstChild.textContent.slice(m[0].length);
    const b = document.createElement('b');
    b.className = 'al';
    b.textContent = m[1];
    p.prepend(b);
    p.closest('blockquote').classList.add('al-' + m[1].toLowerCase());
  });
  const dir = parent(path),
    /* no prototype, so a heading named "constructor" or "toString" is not taken as seen */
    seen = Object.create(null),
    newTab = a => {
      a.target = '_blank';
      a.rel = 'noopener';
    };
  el.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach(h => {
    let s = h.textContent
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s/g, '-');
    if (s in seen) s += '-' + ++seen[s];
    else seen[s] = 0;
    h.dataset.anchor = s;
  });
  el.querySelectorAll('a[href]').forEach(a => {
    const href = a.getAttribute('href');
    /* absolute, including protocol-relative "//host/…" */
    if (/^(https?:)?\/\//i.test(href)) {
      newTab(a);
      return;
    }
    if (href.startsWith('#')) {
      a.addEventListener('click', e => {
        e.preventDefault();
        const k = decUri(href.slice(1));
        const t = [...el.querySelectorAll('[data-anchor]')].find(h => h.dataset.anchor === k.toLowerCase());
        t && t.scrollIntoView({ behavior: 'smooth' });
      });
      return;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return;
    const p = resolve(dir, href.split(/[?#]/)[0]),
      f = RD.byPath.get(p);
    if (f) a.href = fH(f);
    else if (RD.dirIdx.has(p)) a.href = dH(p);
    else if (R.full) {
      a.href = gh(p);
      newTab(a);
    } else a.removeAttribute('href');
  });
  for (const img of el.querySelectorAll('img')) {
    const src = img.getAttribute('src') || '';
    if (src.startsWith('data:')) continue;
    const f = /^([a-z]+:)?\/\//i.test(src) ? null : RD.byPath.get(resolve(dir, src.split(/[?#]/)[0]));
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
    if (/^https:/i.test(src)) {
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      continue;
    }
    const s = document.createElement('span');
    s.className = 'rimg';
    s.textContent = 'image: ' + (img.alt || src.split('/').pop() || 'external');
    img.replaceWith(s);
  }
  renderMermaid(el);
  if (window.hljs)
    el.querySelectorAll('pre code').forEach(c => {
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
  let n = 0;
  for (const d of main.querySelectorAll('.mmd')) {
    const src = mmdSrc.get(d);
    if (src == null) continue;
    const pre = document.createElement('pre'),
      code = pre.appendChild(document.createElement('code'));
    code.className = 'language-mermaid';
    code.textContent = src;
    d.replaceWith(pre);
    n++;
  }
  if (n) renderMermaid(main);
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
