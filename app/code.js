// Repo Viewer: Go to definition, outline column.
import { closeLayer, openLayer } from './layers.js';
import { $, body, esc, main, parent, prefs, resolve, savePrefs, tick } from './core.js';
import { isMd } from './types.js';
import { R, RD, cur, fH } from './state.js';
import { goTo } from './route.js';
import { ensureTexts, needsLoad } from './repos.js';
import { FAMILIES, buildOutline, olFamily } from './outline.js';
import { openRefs } from './finder.js';
/* ---------- go to definition ---------- */
/* files whose outline entries are definitions to jump to (not keys, sections or CSS rules) */
const hasDefs = f => {
  const d = FAMILIES[olFamily(f.name)];
  return !!d && d.defs !== false;
};
/* RD is replaced together with R, so one index per RD is one per repository */
function getIndex() {
  if (RD.index) return RD.index;
  const r = R,
    rd = RD,
    map = new Map();
  return (RD.index = (async () => {
    const want = RD.files.filter(f => f.kind === 't' && !isMd(f.path) && f.size < 600000 && hasDefs(f));
    const tf = await ensureTexts(
      want,
      (d, n) => {
        const b = $('#pdef');
        if (b && b.disabled) b.textContent = `Downloading ${d}/${n}…`;
      },
      () => R !== r,
    );
    for (let k = 0; k < tf.length; k++) {
      if (R !== r) return null;
      if (k % 150 === 149) await tick();
      const f = tf[k];
      for (const it of buildOutline(f)) {
        const nm = it.name.split(/::|[.:#]/).pop();
        if (!nm || /\s/.test(nm)) continue;
        let a = map.get(nm);
        if (!a) map.set(nm, (a = []));
        if (a.length < 200) a.push({ f, line: it.line, kind: it.kind });
      }
    }
    /* files that could not be downloaded are tried again by the next lookup */
    if (want.some(needsLoad)) rd.index = null;
    return map;
  })());
}
/* the files an import of path p can mean, in the order they are tried */
const JS_SUFFIXES = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.d.ts', '/index.ts', '/index.tsx', '/index.js'],
  PY_SUFFIXES = ['.py', '/__init__.py'];
function importsOf(f) {
  if (f._imp) return f._imp;
  const s = new Set(),
    dir = parent(f.path),
    fam = olFamily(f.name);
  const add = (p, suffixes) => {
    const hit = suffixes.map(x => p + x).find(c => RD.byPath.has(c));
    if (hit) s.add(hit);
  };
  if (fam === 'js')
    for (const m of f.text.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g))
      add(resolve(dir, m[1]), JS_SUFFIXES);
  if (fam === 'py')
    for (const m of f.text.matchAll(/^\s*from\s+(\.+)([\w.]*)\s+import/gm)) {
      let b = dir;
      for (let k = 1; k < m[1].length; k++) b = parent(b);
      add((b ? b + '/' : '') + m[2].replace(/\./g, '/'), PY_SUFFIXES);
    }
  return (f._imp = s);
}
function rankDefs(list, from, line) {
  const imp = importsOf(from),
    dir = parent(from.path),
    fam = olFamily(from.name);
  const sc = d =>
    d.f === from ? 0 : imp.has(d.f.path) ? 1 : parent(d.f.path) === dir ? 2 : olFamily(d.f.name) === fam ? 3 : 4;
  return list
    .filter(d => !(d.f === from && d.line === line))
    .map(d => [sc(d), d])
    .sort((a, b) => a[0] - b[0] || a[1].f.path.length - b[1].f.path.length || a[1].line - b[1].line)
    .map(x => x[1]);
}
const pop = () => $('#defpop');
let HLW = null;
function hlWord(rg) {
  try {
    if (!window.Highlight || !CSS.highlights) return;
    if (!HLW) {
      HLW = new Highlight();
      CSS.highlights.set('defword', HLW);
    }
    HLW.clear();
    if (rg) HLW.add(rg);
  } catch (e) {}
}
/* the open popup's lookups stop when it closes or another opens */
let popCtl = new AbortController();
const closePop = () => closeLayer(pop());
function caretAt(x, y) {
  if (document.caretPositionFromPoint) {
    const c = document.caretPositionFromPoint(x, y);
    return c && { node: c.offsetNode, offset: c.offset };
  }
  if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y);
    return r && { node: r.startContainer, offset: r.startOffset };
  }
  return null;
}
function rangeIn(el, a, b) {
  const r = document.createRange(),
    w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n,
    o = 0,
    sa = 0,
    sb = 0;
  while ((n = w.nextNode())) {
    const L = n.data.length;
    if (!sa && a <= o + L) {
      r.setStart(n, a - o);
      sa = 1;
    }
    if (sa && b <= o + L) {
      r.setEnd(n, b - o);
      sb = 1;
      break;
    }
    o += L;
  }
  return sa && sb ? r : null;
}
main.addEventListener('click', onCodeTap);
function onCodeTap(e) {
  const t = e.target.closest('#body .lines .t');
  if (!t || !cur) return;
  const sel = getSelection();
  if (sel && !sel.isCollapsed) return;
  const c = caretAt(e.clientX, e.clientY);
  if (!c || !t.contains(c.node)) {
    closePop();
    return;
  }
  const pre = document.createRange();
  pre.setStart(t, 0);
  pre.setEnd(c.node, c.offset);
  const off = pre.toString().length,
    text = t.textContent,
    d = FAMILIES[olFamily(cur.name)] || {},
    wc = d.word || /[\w$]/;
  let a = off,
    b = off;
  while (a > 0 && wc.test(text[a - 1])) a--;
  while (b < text.length && wc.test(text[b])) b++;
  const word = text.slice(a, b);
  if (!word || /^[\d.]+$/.test(word) || (!d.digits && /^\d/.test(word))) {
    closePop();
    return;
  }
  const line = +t.previousElementSibling.textContent,
    rg = rangeIn(t, a, b);
  openPop(word, line, rg ? rg.getBoundingClientRect() : t.getBoundingClientRect(), rg);
}
function openPop(word, line, rect, rg) {
  popCtl.abort();
  popCtl = new AbortController();
  const p = pop(),
    from = cur,
    sig = popCtl.signal;
  p.innerHTML = `<div class="ph"><code>${esc(word)}</code><button class="px" aria-label="Close">×</button></div><div class="pa"><button id="pdef" class="btn pri" disabled>Indexing…</button><button id="pref" class="btn">Find references</button></div><ul class="pl"></ul>`;
  openLayer(p, () => {
    popCtl.abort();
    hlWord(null);
  });
  /* while open: a tap outside it (other than on another word) closes it, and so does scrolling before a list is shown */
  document.addEventListener(
    'pointerdown',
    e => {
      if (!p.contains(e.target) && !e.target.closest('#body .lines .t')) closePop();
    },
    { capture: true, signal: sig },
  );
  addEventListener(
    'scroll',
    () => {
      if (p.querySelector('.pl:empty')) closePop();
    },
    { passive: true, signal: sig },
  );
  hlWord(rg);
  const place = () => {
    const pw = p.offsetWidth,
      ph = p.offsetHeight,
      below = rect.bottom + 6 + ph < innerHeight;
    p.style.left = Math.max(8, Math.min(rect.left, innerWidth - pw - 8)) + 'px';
    p.style.top = (below ? rect.bottom + 6 : Math.max(36, rect.top - ph - 6)) + 'px';
  };
  place();
  p.querySelector('.px').onclick = closePop;
  $('#pref').onclick = () => {
    closePop();
    openRefs(word);
  };
  const btn = $('#pdef');
  getIndex().then(map => {
    if (sig.aborted || !map) return;
    const defs = rankDefs(map.get(word) || [], from, line);
    btn.disabled = !defs.length;
    btn.textContent = defs.length
      ? `Go to definition${defs.length > 1 ? ' (' + defs.length + ')' : ''}`
      : map.get(word)?.length
        ? 'This is the definition'
        : 'No definition found';
    btn.onclick = () => {
      if (defs.length === 1) return gotoDef(defs[0]);
      const ul = p.querySelector('.pl');
      ul.innerHTML = defs
        .slice(0, 60)
        .map(
          (d, k) =>
            `<li><button data-k="${k}"><span class="ok">${esc(d.kind)}</span><span class="pp">${esc(d.f.path)}<b>:${d.line}</b></span></button></li>`,
        )
        .join('');
      ul.onclick = ev => {
        const b = ev.target.closest('button[data-k]');
        if (b) gotoDef(defs[+b.dataset.k]);
      };
      place();
    };
  });
}
function gotoDef(d) {
  closePop();
  goTo(fH(d.f, d.line));
}
/* the outline items of the file shown (null when none), and the pending scroll-spy frame */
let OL = null,
  olRaf = 0;
const olWide = () => matchMedia('(min-width:1000px)').matches;
export function clearOL() {
  OL = null;
  body.classList.remove('olon');
}
function olList(host, items, q, onPick) {
  const qq = q.trim().toLowerCase(),
    all = items.map((it, k) => ({ ...it, k })),
    vis = qq ? all.filter(it => it.name.toLowerCase().includes(qq)) : all;
  host.innerHTML = vis.length
    ? vis
        .map(
          it =>
            `<li><button data-k="${it.k}" style="padding-left:${8 + (qq ? 0 : it.depth) * 12}px"><span class="ok">${esc(it.kind)}</span><span class="onm">${esc(it.name)}</span></button></li>`,
        )
        .join('')
    : `<li class="note">${items.length ? 'No matches' : 'No outline for this file'}</li>`;
  host.onclick = e => {
    const b = e.target.closest('button[data-k]');
    if (b) onPick(items[+b.dataset.k]);
  };
}
/* the code view is a grid of two spans per line: the number, then the text */
const lineEl = (g, line) => g.children[(line - 1) * 2];
/* highlight one line of the code view; returns its number cell */
export function markLine(line) {
  const g = main.querySelector('#body .lines'),
    n = g && lineEl(g, line);
  if (!n) return null;
  g.querySelectorAll('.hl').forEach(x => x.classList.remove('hl'));
  n.classList.add('hl');
  n.nextElementSibling.classList.add('hl');
  return n;
}
/* the headings of the Markdown shown, inside its article's shadow root */
const mdHeads = () => [...(main.querySelector('#body .md')?.shadowRoot?.querySelectorAll('h1,h2,h3,h4,h5,h6') || [])];
/* the heading on the page for each outline item of a Markdown file, or null. The outline comes from the source,
   whose headings the page does not always show one for one (an HTML <h1> logo, a heading inside a quote or list,
   a translation), so when the counts differ, items are matched to headings of the same level and text, in order */
let mdEls = null;
const normHead = s => s.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
function mdHeadEls() {
  const hs = mdHeads();
  if (mdEls && mdEls.items === OL && mdEls.n === hs.length && mdEls.first === hs[0]) return mdEls.els;
  let j = 0;
  const els =
    hs.length === OL.length
      ? hs
      : OL.map(it => {
          const want = normHead(it.name);
          for (let x = j; x < hs.length; x++)
            if (hs[x].localName === it.kind && normHead(hs[x].textContent) === want) {
              j = x + 1;
              return hs[x];
            }
          return null;
        });
  mdEls = { items: OL, n: hs.length, first: hs[0], els };
  return els;
}
function olJump(it) {
  const top = y =>
    scrollTo({
      top: y + scrollY - 36,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  if (main.querySelector('#body .lines')) {
    const n = markLine(it.line);
    if (n) top(n.getBoundingClientRect().top);
    return;
  }
  const h = it.hi != null && mdHeadEls()[it.hi];
  if (h) top(h.getBoundingClientRect().top - 6);
}
function olTargets() {
  if (!OL) return [];
  const g = main.querySelector('#body .lines');
  if (g) return OL.map(it => lineEl(g, it.line));
  const hs = mdHeadEls();
  return OL.map(it => (it.hi != null ? hs[it.hi] : null));
}
function olSpy() {
  olRaf = 0;
  if (!OL || !body.classList.contains('olon')) return;
  const t = olTargets(),
    lim = 60;
  let lo = 0,
    hi = t.length - 1,
    at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1,
      el = t[mid];
    if (!el) {
      hi = mid - 1;
      continue;
    }
    if (el.getBoundingClientRect().top <= lim) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const col = $('#ol'),
    b = at < 0 ? null : col.querySelector(`button[data-k="${at}"]`);
  if (b && b.classList.contains('cur')) return;
  col.querySelectorAll('.cur').forEach(x => x.classList.remove('cur'));
  if (!b) return;
  b.classList.add('cur');
  const hh = col.querySelector('.olhead')?.offsetHeight || 0,
    br = b.getBoundingClientRect(),
    cr = col.getBoundingClientRect();
  if (br.top < cr.top + hh + 4 || br.bottom > cr.bottom) col.scrollTop += br.top - cr.top - hh - (cr.height - hh) / 3;
}
addEventListener(
  'scroll',
  () => {
    if (!olRaf) olRaf = requestAnimationFrame(olSpy);
  },
  { passive: true },
);
function paintOLState() {
  if (!OL) return;
  const on = olWide() && prefs.ol !== false;
  body.classList.toggle('olon', on);
  const b = $('#bol');
  if (b) b.setAttribute('aria-pressed', on);
  if (on) olSpy();
}
addEventListener('resize', paintOLState);
export function setupOutline(f) {
  const b = $('#bol'),
    items = buildOutline(f);
  OL = items;
  const col = $('#ol');
  col.innerHTML = `<div class="olhead"><div class="olh"><b>Outline</b><span>${items.length}</span></div><input class="olq" placeholder="Filter" aria-label="Filter outline" autocapitalize="off" spellcheck="false"></div><ul class="oll"></ul>`;
  const ul = col.querySelector('.oll'),
    qi = col.querySelector('.olq');
  olList(ul, items, '', olJump);
  qi.addEventListener('input', () => olList(ul, items, qi.value, olJump));
  b.addEventListener('click', () => {
    if (olWide()) {
      prefs.ol = prefs.ol === false;
      savePrefs();
      paintOLState();
    } else openOLSheet();
  });
  paintOLState();
}
function openOLSheet() {
  if (!OL) return;
  const sh = $('#olsheet'),
    ul = $('#olsl'),
    qi = $('#olsq');
  qi.value = '';
  const pick = it => {
    closeLayer(sh);
    olJump(it);
  };
  olList(ul, OL, '', pick);
  qi.oninput = () => olList(ul, OL, qi.value, pick);
  $('#olsn').textContent = OL.length;
  openLayer(sh);
}
