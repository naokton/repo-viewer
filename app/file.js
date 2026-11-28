// Repo Viewer: File view and Markdown translation.
import { isMd, langOf, loadLang } from './types.js';
import {
  $,
  IDB,
  LS,
  MODELS,
  SECRETS,
  applyFs,
  body,
  copy,
  curModel,
  esc,
  fmt,
  main,
  parent,
  prefs,
  savePrefs,
  splitFm,
} from './core.js';
import { R, blobUrl, ghLink, navPush, setView } from './state.js';
import { setCrumbs } from './route.js';
import { loadFile, needsLoad, openSettings } from './repos.js';
import { expandTo, renderMd, renderTree, splitLines } from './views.js';
import { markLine, setupOutline } from './code.js';
import { claudeStream } from './claude.js';
/* signal: aborts when the next view starts; o: see route() */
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
  if (o.push !== false) navPush(f.path);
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
const LANGS = [
  ['ja', '日本語', 'Japanese'],
  ['en', 'English', 'English'],
  ['zh-CN', '简体中文', 'Simplified Chinese'],
  ['zh-TW', '繁體中文', 'Traditional Chinese'],
  ['ko', '한국어', 'Korean'],
  ['es', 'Español', 'Spanish'],
  ['fr', 'Français', 'French'],
  ['de', 'Deutsch', 'German'],
];
function chunkMd(t, max = 6000) {
  const out = [];
  let buf = [],
    len = 0,
    fence = false;
  for (const l of t.split('\n')) {
    const isF = /^\s*(```|~~~)/.test(l);
    if (
      !fence &&
      !isF &&
      buf.length &&
      ((len > max * 0.5 && /^#{1,6}\s/.test(l)) || (len > max && !l.trim()) || len > max * 2)
    ) {
      out.push(buf.join('\n'));
      buf = [];
      len = 0;
    }
    if (isF) fence = !fence;
    buf.push(l);
    len += l.length + 1;
  }
  if (buf.length) out.push(buf.join('\n'));
  return out.length ? out : [''];
}
const TR_ERR = {
  rate_limited: 'Rate limited. Try again in a little while.',
  bad_key: 'Your API key was rejected — check it in Settings.',
  overloaded: 'Claude is overloaded. Try again shortly.',
};
const cleanTr = t => {
  t = (t || '').replace(/^\s*=====BEGIN=====[^\n]*\n?/, '').replace(/\n?=====END=====\s*$/, '');
  const m = t.match(/^\s*```(?:markdown|md)?\n([\s\S]*?)\n```\s*$/);
  return m ? m[1] : t;
};
/* signal: aborts when the body is drawn again or the view ends */
async function trView(f, bd, signal, fallback) {
  /* changing the language or model draws the translate view again with a fresh signal */
  const again = new AbortController(),
    sig = AbortSignal.any([signal, again.signal]);
  const [fm, src] = splitFm(f.text),
    chunks = chunkMd(src),
    n = chunks.length,
    lang = prefs.lang || 'ja',
    L = LANGS.find(x => x[0] === lang) || LANGS[0],
    M = curModel(),
    eff = prefs.effort || 'medium';
  const base = [R.id, R.sha || R.at, f.path, lang].join('|'),
    key = base + '|' + M[0] + '|' + eff,
    settings = `${M[1]} · ${eff}`;
  /* every saved translation of this file in one read: "<pre><lang>" (latest of a language) and
     "<pre><lang>|<model>|<effort>" (one per setting) */
  const pre = [R.id, R.sha || R.at, f.path, ''].join('|');
  let recs = new Map();
  try {
    recs = new Map(await IDB.scan(pre, 'tr'));
  } catch (e) {}
  if (sig.aborted) return;
  const fits = v => v && v.n === n && v.out && v.out.length;
  let out = [],
    used = '',
    other = null;
  const v = recs.get(key),
    w = recs.get(base);
  if (fits(v)) {
    out = v.out;
    used = v.used || settings;
  } else if (fits(w)) {
    if ((w.used || '') === settings) {
      out = w.out;
      used = w.used;
      const rec = { n, out: w.out.slice(), used: w.used };
      recs.set(key, rec);
      IDB.put(key, rec, 'tr').catch(() => {});
    } // record saved before per-setting keys existed
    else other = w;
  }
  if (fallback && !out.length && !other) {
    fallback();
    return;
  }
  const saved = {},
    langDone = {};
  for (const [k, v] of recs) {
    const parts = k.slice(pre.length).split('|');
    if (parts.length !== 3 || !fits(v)) continue;
    const [lg, md, ef] = parts,
      ok = v.out.length === n;
    (saved[lg] = saved[lg] || {})[md + '|' + ef] = ok ? '✓' : `(${v.out.length}/${n})`;
    if (ok) langDone[lg] = 1;
  }
  const EFF = ['low', 'medium', 'high'],
    mine = saved[lang] || {};
  const langSel = `<select id="tl">${LANGS.map(([c, nm]) => `<option value="${c}"${c === lang ? ' selected' : ''}>${esc(nm)}${langDone[c] ? ' ✓' : ''}</option>`).join('')}</select>`;
  const comboSel = `<select id="tme">${MODELS.map(
    ([id, nm]) =>
      `<optgroup label="${esc(nm)}">${EFF.map(e => {
        const k = id + '|' + e,
          m = mine[k];
        return `<option value="${k}"${id === M[0] && e === eff ? ' selected' : ''}>${esc(nm)} · ${e}${m ? ' ' + m : ''}</option>`;
      }).join('')}</optgroup>`,
  ).join('')}</select>`;
  bd.innerHTML = `<div class="trbar"><label class="vh" for="tl">Language</label>${langSel}<label class="vh" for="tme">Model and effort</label>${comboSel}<button id="trgo"></button><span id="trs" role="status"></span></div><article class="md"></article>`;
  const art = bd.lastChild,
    go = $('#trgo'),
    st = $('#trs');
  let partial = '',
    tm = 0,
    ctrl = null,
    err = '',
    fresh = false;
  const shown = () =>
    out.length || partial ? out.concat(partial ? [partial] : []) : other && !ctrl ? other.out : null;
  const paint = () => {
    const sh = shown();
    f._tr = sh ? fm + sh.join('\n') : '';
    art.classList.toggle('orig', !sh);
    art.classList.toggle('alt', !!sh && !out.length && !partial);
    renderMd(art, fm + (sh ? sh.join('\n') : src), f.path);
  };
  const status = () => {
    const k = out.length,
      done = k === n;
    st.classList.toggle('busy', !!ctrl);
    go.classList.toggle('sec', !ctrl && done);
    go.textContent = ctrl
      ? 'Stop'
      : !SECRETS.get('anthropic')
        ? 'Set API key'
        : done
          ? 'Retranslate'
          : k
            ? `Continue (${k}/${n})`
            : err && /^Interrupted/.test(err)
              ? 'Continue'
              : 'Start translation';
    go.title = done && !ctrl ? 'Translate again from scratch with the current settings' : '';
    st.textContent =
      err ||
      (ctrl
        ? `${fresh ? 'Retranslating' : 'Translating'}${n > 1 ? ` part ${Math.min(k + 1, n)} of ${n}` : ''} · ${settings}…`
        : done
          ? `${L[1]} · ${used} · saved`
          : k
            ? `${k} of ${n} parts done · ${settings}`
            : other
              ? `Showing the saved translation made with ${other.used || 'other settings'} — none yet with ${settings}`
              : 'Not translated yet — showing the original');
  };
  const mark = () => {
    const k = out.length,
      o = bd.querySelector(`#tme option[value="${CSS.escape(M[0] + '|' + eff)}"]`);
    if (o) o.textContent = `${M[1]} · ${eff}${k === n ? ' ✓' : k ? ` (${k}/${n})` : ''}`;
    const lo = bd.querySelector(`#tl option[value="${CSS.escape(lang)}"]`);
    if (lo && k === n) lo.textContent = L[1] + ' ✓';
  };
  paint();
  status();
  const reopen = upd => e => {
    again.abort();
    upd(e.target.value);
    savePrefs();
    trView(f, bd, signal);
  };
  addEventListener('secrets', status, { signal: sig });
  $('#tl').addEventListener(
    'change',
    reopen(v => (prefs.lang = v)),
  );
  $('#tme').addEventListener(
    'change',
    reopen(v => {
      const [m, e] = v.split('|');
      prefs.model = m;
      prefs.effort = e;
    }),
  );
  async function run() {
    if (!SECRETS.get('anthropic')) {
      openSettings('Add your Anthropic API key to translate.');
      return;
    }
    fresh = out.length === n;
    const prev = out;
    if (fresh) out = [];
    err = '';
    ctrl = new AbortController();
    const my = ctrl,
      run = AbortSignal.any([sig, my.signal]);
    paint();
    status();
    let wentAway = document.hidden;
    const onVis = () => {
      if (document.hidden) wentAway = true;
    };
    document.addEventListener('visibilitychange', onVis);
    try {
      while (out.length < n && !run.aborted) {
        const i = out.length;
        partial = '';
        const prompt = `Translate the Markdown between the markers into ${L[2]}.\nOutput ONLY the translated Markdown: no preface, no notes, no markers, no code fence around the whole answer.\nRules:\n- Keep the Markdown structure exactly: headings, lists, tables, links, images, HTML tags and blank lines.\n- Do not translate fenced code blocks, inline code, URLs, link targets, file paths, commands or identifiers.\n- Keep product names and established technical terms in their usual form.\n- This is part ${i + 1} of ${n} of the file "${f.path}". Translate only this part.\n\n=====BEGIN=====\n${chunks[i]}\n=====END=====`;
        const o = {
          signal: run,
          model: M[0],
          effort: eff,
          onText: ({ text }) => {
            partial = cleanTr(text);
            if (!tm)
              tm = setTimeout(() => {
                tm = 0;
                if (!run.aborted) paint();
              }, 400);
          },
        };
        const r = await claudeStream(prompt, o);
        used = M[1] + ' · ' + eff;
        out.push(cleanTr(r.text));
        partial = '';
        const rec = { n, out: out.slice(), used };
        try {
          await IDB.op('tr', 'readwrite', s => (s.put(rec, key), s.put(rec, base)));
        } catch (e) {}
        if (sig.aborted) continue;
        mark();
        paint();
        status();
      }
    } catch (e) {
      partial = '';
      if (!run.aborted)
        err =
          (wentAway || document.hidden) && e?.code !== 'rate_limited'
            ? `Interrupted while the app was in the background — ${out.length} of ${n} part${n === 1 ? '' : 's'} saved. Tap Continue to resume.`
            : TR_ERR[e?.code] || 'Translation failed' + (e?.message ? ': ' + e.message : '');
    } finally {
      document.removeEventListener('visibilitychange', onVis);
      if (fresh && !out.length) out = prev;
      if (ctrl === my) ctrl = null;
      if (!sig.aborted) {
        clearTimeout(tm);
        tm = 0;
        paint();
        status();
      }
    }
  }
  go.addEventListener('click', () => {
    if (ctrl) ctrl.abort();
    else run();
  });
}
