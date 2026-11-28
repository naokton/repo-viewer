// Repo Viewer: File view: source, Markdown preview, translation, image.
import { $, LS, applyFs, body, copy, esc, fmt, main, parent, prefs, savePrefs } from './core.js';
import { isMd, langOf, loadLang } from './types.js';
import { R, blobUrl, ghLink, navPush, setView } from './state.js';
import { navPaint, setCrumbs } from './route.js';
import { loadFile, needsLoad } from './repos.js';
import { expandTo, renderMd, renderTree, splitLines } from './views.js';
import { markLine, setupOutline } from './code.js';
import { trView } from './translate.js';
/* signal: aborts when the next view starts; o: see route(), plus line: the line the address points at */
export async function showFile(f, signal, o = {}) {
  setView(f, null);
  setCrumbs(f.path, true);
  if (needsLoad(f)) {
    main.innerHTML = `<p class="note">Loading ${esc(f.name)}…</p>`;
    try {
      await loadFile(f);
    } catch (e) {
      if (!signal.aborted)
        main.innerHTML = `<div class="card note">Could not load this file (${esc(e.message)}). ${ghLink(f.path, 'Open on GitHub')}</div>`;
      return;
    }
    if (signal.aborted) return;
  }
  if (o.push !== false) navPush(f.path, o.line);
  navPaint();
  expandTo(parent(f.path));
  renderTree();
  LS.set('gv-r-' + R.id, [f.path, ...LS.get('gv-r-' + R.id, []).filter(p => p !== f.path)].slice(0, 10));
  const md = isMd(f.path) && f.kind === 't',
    t = f.kind === 't';
  const lines = t ? f.text.split('\n').length - (f.text.endsWith('\n') ? 1 : 0) : 0;
  main.innerHTML = `
  <div class="tools">${md ? `<span class="seg" role="group" aria-label="View"><button data-v="preview">Preview</button><button data-v="source">Source</button><button data-v="translate">Translate</button></span>` : ''}${t ? `<button id="bol" aria-pressed="false">Outline</button>` : ''}${t ? `<button id="bw" aria-pressed="${prefs.wrap}">Wrap</button><button id="bm" aria-label="Smaller text">A−</button><button id="bp" aria-label="Larger text">A+</button><button id="bc">Copy</button>` : ''}<button id="bpath">Path</button>${ghLink(f.path, 'GitHub')}<span class="tm">${t ? lines.toLocaleString() + ' lines · ' : ''}${fmt(f.size)}</span></div><div class="fv"><div id="body"></div><nav id="ol" aria-label="Outline"></nav></div>`;
  const bd = $('#body');
  $('#bpath').addEventListener('click', () => copy(f.path, 'Path copied'));
  body.classList.remove('prose');
  if (f.kind === 'b') {
    bd.innerHTML = '<div class="card note">Binary file, not shown.</div>';
    return;
  }
  if (f.kind === 'i') {
    bd.innerHTML = `<img class="pv" alt="${esc(f.name)}" src="${blobUrl(f)}">`;
    return;
  }
  /* line: shown in Source view, then forgotten; shown: the mode on screen; drawn: aborts the body drawn last */
  let line = o.line || 0,
    shown = '',
    drawn = null;
  /* clicked: the Translate button was just pressed, so translate even with nothing saved yet */
  const draw = (clicked = false) => {
    const mode = !md || line ? 'source' : prefs.md,
      pv = mode !== 'source';
    /* each drawing of the body has its own signal, so leaving Translate stops the translation */
    drawn?.abort();
    drawn = new AbortController();
    const sig = AbortSignal.any([signal, drawn.signal]);
    shown = mode;
    main.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', x.dataset.v === mode));
    for (const id of ['#bw', '#bm', '#bp']) {
      const x = $(id);
      x.disabled = pv;
      x.title = pv ? 'Source view only' : '';
    }
    body.classList.toggle('prose', pv);
    if (mode === 'translate') {
      trView(
        f,
        bd,
        sig,
        clicked
          ? null
          : () => {
              prefs.md = 'preview';
              savePrefs();
              draw();
            },
      );
      return;
    }
    if (pv) {
      bd.innerHTML = '<article class="md"></article>';
      renderMd(bd.firstChild, f.text, f.path);
      return;
    }
    const lang = langOf(f.name),
      big = f.text.length >= 300000;
    if (lang && !big && !hljs.getLanguage(lang) && !f._lf) {
      bd.innerHTML = '<p class="note">Loading…</p>';
      loadLang(lang).then(() => {
        f._lf = 1;
        if (!sig.aborted) draw();
      });
      return;
    }
    let html;
    try {
      html = lang && !big ? hljs.highlight(f.text, { language: lang, ignoreIllegals: true }).value : esc(f.text);
    } catch (e) {
      html = esc(f.text);
    }
    const rows = splitLines(html);
    if (f.text.endsWith('\n') && rows.length > 1) rows.pop();
    bd.innerHTML = `<div class="code${prefs.wrap ? ' wrapped' : ''}"><div class="lines hljs">${rows.map((l, k) => `<span class="n">${k + 1}</span><span class="t">${l}</span>`).join('')}</div></div>`;
    if (line) {
      const n = markLine(line);
      if (n) window.scrollTo({ top: n.getBoundingClientRect().top + scrollY - innerHeight / 3 });
      line = 0;
    }
  };
  draw();
  setupOutline(f);
  if (o.y != null) requestAnimationFrame(() => scrollTo(0, o.y));
  main.querySelectorAll('.seg button').forEach(x =>
    x.addEventListener('click', () => {
      if (x.dataset.v === shown) return;
      prefs.md = x.dataset.v;
      savePrefs();
      draw(x.dataset.v === 'translate');
    }),
  );
  $('#bw').addEventListener('click', e => {
    prefs.wrap = !prefs.wrap;
    savePrefs();
    e.currentTarget.setAttribute('aria-pressed', prefs.wrap);
    bd.querySelector('.code')?.classList.toggle('wrapped', prefs.wrap);
  });
  const fs = d => {
    prefs.fs = Math.min(22, Math.max(10, prefs.fs + d));
    savePrefs();
    applyFs();
  };
  $('#bm').addEventListener('click', () => fs(-1));
  $('#bp').addEventListener('click', () => fs(1));
  $('#bc').addEventListener('click', () => {
    const tr = md && prefs.md === 'translate' && f._tr;
    copy(tr || f.text, tr ? 'Translation copied' : 'Contents copied');
  });
}
