// Repo Viewer: File view and Markdown translation.
async function showFile(f) {
  if (needsLoad(f)) {
    clearOL();
    cur = f;
    curDir = null;
    setCrumbs(f.path, true);
    main.innerHTML = `<p class="note">Loading ${esc(f.name)}…</p>`;
    try {
      await loadFile(f);
    } catch (e) {
      if (cur === f)
        main.innerHTML = `<div class="card note">Could not load this file (${esc(e.message)}). ${R.full ? `<a href="${gh(f.path)}" target="_blank" rel="noopener">Open on GitHub ↗</a>` : ''}</div>`;
      return;
    }
    if (cur !== f) return;
  }
  showFileNow(f);
}
function showFileNow(f) {
  if (TR) {
    TR.abort();
    TR = null;
  }
  clearOL();
  cur = f;
  curDir = null;
  navPush(f.path);
  expandTo(parent(f.path));
  renderTree();
  LS.set('gv-r-' + R.id, [f.path, ...LS.get('gv-r-' + R.id, []).filter(p => p !== f.path)].slice(0, 10));
  const md = isMd(f.path) && f.kind === 't',
    t = f.kind === 't';
  const lines = t ? f.text.split('\n').length - (f.text.endsWith('\n') ? 1 : 0) : 0;
  setCrumbs(f.path, true);
  main.innerHTML = `
  <div class="tools">${md ? `<span class="seg" role="group" aria-label="View"><button data-v="preview">Preview</button><button data-v="source">Source</button><button data-v="translate">Translate</button></span>` : ''}${t ? `<button id="bol" aria-pressed="false">Outline</button>` : ''}${t ? `<button id="bw" aria-pressed="${prefs.wrap}">Wrap</button><button id="bm" aria-label="Smaller text">A−</button><button id="bp" aria-label="Larger text">A+</button><button id="bc">Copy</button>` : ''}<button id="bpath">Path</button>${R.full ? `<a href="${gh(f.path)}" target="_blank" rel="noopener">GitHub ↗</a>` : ''}<span class="tm">${t ? lines.toLocaleString() + ' lines · ' : ''}${fmt(f.size)}</span></div><div class="fv"><div id="body"></div><nav id="ol" aria-label="Outline"></nav></div>`;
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
  const draw = () => {
    const mode = !md || pendingLine ? 'source' : prefs.md,
      pv = mode !== 'source';
    main.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', x.dataset.v === mode));
    for (const id of ['#bw', '#bm', '#bp']) {
      const x = $(id);
      if (x) {
        x.disabled = pv;
        x.title = pv ? 'Source view only' : '';
      }
    }
    body.classList.toggle('prose', pv);
    if (mode !== 'translate' && TR) {
      TR.abort();
      TR = null;
    }
    if (mode === 'translate') {
      const clicked = startTr;
      startTr = false;
      trView(
        f,
        bd,
        false,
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
    const lang = langOf(f.name);
    if (lang && !hljs.getLanguage(lang) && !f._lf) {
      bd.innerHTML = '<p class="note">Loading…</p>';
      loadLang(lang).then(() => {
        f._lf = 1;
        if (cur === f) draw();
      });
      return;
    }
    let html;
    try {
      html =
        lang && f.text.length < 300000
          ? hljs.highlight(f.text, { language: lang, ignoreIllegals: true }).value
          : esc(f.text);
    } catch (e) {
      html = esc(f.text);
    }
    const rows = splitLines(html);
    if (f.text.endsWith('\n') && rows.length > 1) rows.pop();
    bd.innerHTML = `<div class="code${prefs.wrap ? ' wrapped' : ''}"><div class="lines hljs">${rows.map((l, k) => `<span class="n">${k + 1}</span><span class="t">${l}</span>`).join('')}</div></div>`;
    if (pendingLine) {
      const g = bd.querySelector('.lines'),
        n = g.children[(pendingLine - 1) * 2];
      if (n) {
        n.classList.add('hl');
        n.nextElementSibling.classList.add('hl');
        window.scrollTo({ top: n.getBoundingClientRect().top + scrollY - innerHeight / 3 });
      }
      pendingLine = 0;
    }
  };
  draw();
  setupOutline(f);
  if (pendingY != null) {
    const y = pendingY;
    pendingY = null;
    requestAnimationFrame(() => scrollTo(0, y));
  }
  main.querySelectorAll('.seg button').forEach(x =>
    x.addEventListener('click', () => {
      if (x.dataset.v === 'translate' && prefs.md === 'translate' && TR) return;
      startTr = x.dataset.v === 'translate';
      prefs.md = x.dataset.v;
      savePrefs();
      draw();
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
    document.documentElement.style.setProperty('--fs', prefs.fs + 'px');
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
const splitFm = t => {
  const m = t.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/);
  return m ? [m[0], t.slice(m[0].length)] : ['', t];
};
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
const cleanTr = t => {
  t = (t || '').replace(/^\s*=====BEGIN=====[^\n]*\n?/, '').replace(/\n?=====END=====\s*$/, '');
  const m = t.match(/^\s*```(?:markdown|md)?\n([\s\S]*?)\n```\s*$/);
  return m ? m[1] : t;
};
async function trView(f, bd, start, fallback) {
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
  let out = [],
    used = '',
    other = null;
  try {
    const v = await IDB.get(key, 'tr');
    if (v && v.n === n && v.out.length) {
      out = v.out;
      used = v.used || settings;
    } else {
      const w = await IDB.get(base, 'tr');
      if (w && w.n === n && w.out.length) {
        if ((w.used || '') === settings) {
          out = w.out;
          used = w.used;
          try {
            await IDB.put(key, { n, out: w.out.slice(), used: w.used }, 'tr');
          } catch (e) {}
        } // record saved before per-setting keys existed
        else other = w;
      }
    }
  } catch (e) {}
  if (cur !== f || prefs.md !== 'translate') return;
  if (fallback && !out.length && !other) {
    fallback();
    return;
  }
  const saved = {},
    langDone = {},
    pre = [R.id, R.sha || R.at, f.path, ''].join('|');
  try {
    for (const [k, v] of await IDB.scan(pre, 'tr')) {
      const parts = k.slice(pre.length).split('|');
      if (parts.length !== 3 || !v || v.n !== n || !v.out || !v.out.length) continue;
      const [lg, md, ef] = parts,
        ok = v.out.length === n;
      (saved[lg] = saved[lg] || {})[md + '|' + ef] = ok ? '✓' : `(${v.out.length}/${n})`;
      if (ok) langDone[lg] = 1;
    }
  } catch (e) {}
  if (cur !== f || prefs.md !== 'translate') return;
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
    if (ctrl) ctrl.abort();
    upd(e.target.value);
    savePrefs();
    trView(f, bd, false);
  };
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
    const my = ctrl;
    TR = my;
    paint();
    status();
    let wentAway = document.hidden;
    const onVis = () => {
      if (document.hidden) wentAway = true;
    };
    document.addEventListener('visibilitychange', onVis);
    try {
      while (out.length < n && !my.signal.aborted) {
        const i = out.length;
        partial = '';
        const prompt = `Translate the Markdown between the markers into ${L[2]}.\nOutput ONLY the translated Markdown: no preface, no notes, no markers, no code fence around the whole answer.\nRules:\n- Keep the Markdown structure exactly: headings, lists, tables, links, images, HTML tags and blank lines.\n- Do not translate fenced code blocks, inline code, URLs, link targets, file paths, commands or identifiers.\n- Keep product names and established technical terms in their usual form.\n- This is part ${i + 1} of ${n} of the file "${f.path}". Translate only this part.\n\n=====BEGIN=====\n${chunks[i]}\n=====END=====`;
        const o = {
          signal: my.signal,
          model: M[0],
          effort: eff,
          onText: ({ text }) => {
            partial = cleanTr(text);
            if (!tm)
              tm = setTimeout(() => {
                tm = 0;
                if (TR === my) paint();
              }, 400);
          },
        };
        const r = await claudeStream(prompt, o);
        used = M[1] + ' · ' + eff;
        out.push(cleanTr(r.text));
        partial = '';
        const rec = { n, out: out.slice(), used };
        try {
          await IDB.put(key, rec, 'tr');
          await IDB.put(base, rec, 'tr');
        } catch (e) {}
        mark();
        if (TR === my) {
          paint();
          status();
        }
      }
    } catch (e) {
      partial = '';
      if (!my.signal.aborted)
        err =
          (wentAway || document.hidden) && !(e && e.code === 'rate_limited')
            ? `Interrupted while the app was in the background — ${out.length} of ${n} part${n === 1 ? '' : 's'} saved. Tap Continue to resume.`
            : e && e.code === 'rate_limited'
              ? 'Rate limited. Try again in a little while.'
              : e && e.code === 'bad_key'
                ? 'Your API key was rejected — check it in Settings.'
                : e && e.code === 'overloaded'
                  ? 'Claude is overloaded. Try again shortly.'
                  : 'Translation failed' + (e && e.message ? ': ' + e.message : '');
    } finally {
      document.removeEventListener('visibilitychange', onVis);
      if (fresh && !out.length) out = prev;
      if (TR === my) TR = null;
      if (ctrl === my) ctrl = null;
      if (cur === f && prefs.md === 'translate' && art.isConnected) {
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
  if (start && out.length < n) run();
}
