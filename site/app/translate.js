// Repo Viewer: Markdown translation with the user's Anthropic key, saved per language, model and effort.
import { $, IDB, MODELS, SECRETS, curModel, esc, prefs, savePrefs, splitFm } from './core.js';
import { R } from './state.js';
import { openSettings } from './repos.js';
import { renderMd } from './views.js';
import { claudeStream } from './claude.js';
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
/* split Markdown into parts of about max characters, at headings or blank lines and never inside a fenced block,
   except that a block too long for one answer is closed and opened again with its own fence lines */
function chunkMd(t, max = 6000) {
  const out = [];
  let buf = [],
    len = 0,
    fence = null;
  for (const l of t.split('\n')) {
    const isF = /^\s*(```|~~~)/.test(l);
    if (fence && !isF && len > max * 2) {
      out.push(buf.concat(fence.close).join('\n'));
      buf = [fence.open];
      len = fence.open.length + 1;
    }
    if (
      !fence &&
      buf.length &&
      (isF
        ? len > max /* a long block starts a part of its own */
        : (len > max * 0.5 && /^#{1,6}\s/.test(l)) || (len > max && !l.trim()) || len > max * 2)
    ) {
      out.push(buf.join('\n'));
      buf = [];
      len = 0;
    }
    if (isF) fence = fence ? null : { open: l, close: l.match(/^\s*(`+|~+)/)[0] };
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
  max_tokens: 'This part was too long for one answer, so its translation was cut off and not saved.',
};
const cleanTr = t => {
  t = (t || '').replace(/^\s*=====BEGIN=====[^\n]*\n?/, '').replace(/\n?=====END=====\s*$/, '');
  const m = t.match(/^\s*```(?:markdown|md)?\n([\s\S]*?)\n```\s*$/);
  return m ? m[1] : t;
};
const EFFORTS = ['low', 'medium', 'high'];
/* ' ✓' when all n parts are done, ' (k/n)' part way, '' for none */
const progress = (k, n) => (k === n ? ' ✓' : k ? ` (${k}/${n})` : '');
const prompt = (L, i, n, path, chunk) =>
  `Translate the Markdown between the markers into ${L[2]}.\nOutput ONLY the translated Markdown: no preface, no notes, no markers, no code fence around the whole answer.\nRules:\n- Keep the Markdown structure exactly: headings, lists, tables, links, images, HTML tags and blank lines.\n- Do not translate fenced code blocks, inline code, URLs, link targets, file paths, commands or identifiers.\n- Keep product names and established technical terms in their usual form.\n- This is part ${i + 1} of ${n} of the file "${path}". Translate only this part.\n\n=====BEGIN=====\n${chunk}\n=====END=====`;
/* saved translations of a file, one record per language and setting ("<model>|<effort>"):
   "<repo>|<commit>|<path>|<lang>|<model>|<effort>" → { n: parts, out: translated parts, used, at }.
   Older versions also kept a copy under "…|<lang>"; those count as made with other settings. */
async function savedOf(pre, n) {
  const recs = [];
  for (const [k, v] of await IDB.scan(pre, 'tr').catch(() => [])) {
    const [lg, model, eff] = k.slice(pre.length).split('|');
    if (v?.n === n && v.out?.length) recs.push({ lg, setting: model ? model + '|' + eff : '', v });
  }
  return recs;
}
/* the translate view of Markdown file f in bd. signal: aborts when the body is drawn again or the view ends;
   fallback: called instead when nothing is saved for the language */
export async function trView(f, bd, signal, fallback) {
  /* changing the language or model draws the view again with a fresh signal */
  const again = new AbortController(),
    sig = AbortSignal.any([signal, again.signal]);
  const [fm, src] = splitFm(f.text),
    chunks = chunkMd(src),
    n = chunks.length,
    lang = prefs.lang,
    L = LANGS.find(x => x[0] === lang) || LANGS[0],
    M = curModel(),
    eff = prefs.effort,
    setting = M[0] + '|' + eff,
    settings = `${M[1]} · ${eff}`,
    pre = [R.id, R.sha || R.at, f.path, ''].join('|'),
    key = pre + lang + '|' + setting;
  const recs = await savedOf(pre, n);
  if (sig.aborted) return;
  /* a record from an older version (no setting in its key) made with these settings counts as this setting's */
  let mine =
    recs.find(r => r.lg === lang && r.setting === setting) ||
    recs.find(r => r.lg === lang && !r.setting && r.v.used === settings);
  /* without one for these settings, show the latest of the language */
  const other = mine ? null : recs.filter(r => r.lg === lang).sort((a, b) => (b.v.at || 0) - (a.v.at || 0))[0]?.v;
  let out = mine ? mine.v.out : [];
  if (fallback && !out.length && !other) return fallback();
  bd.innerHTML = `<div class="trbar"><span id="trsel"></span><button id="trgo"></button><span id="trs" role="status"></span></div><article class="md"></article>`;
  const sel = $('#trsel'),
    art = bd.lastChild,
    go = $('#trgo'),
    st = $('#trs');
  let partial = '',
    tm = 0,
    ctrl = null,
    err = '',
    fresh = false;
  const done = (lg, s) => recs.find(r => r.lg === lg && r.setting === s)?.v.out.length || 0;
  const paintSelects = () => {
    sel.innerHTML = `<label class="vh" for="tl">Language</label><select id="tl">${LANGS.map(
      ([c, nm]) =>
        `<option value="${c}"${c === lang ? ' selected' : ''}>${esc(nm)}${recs.some(r => r.lg === c && r.v.out.length === n) ? ' ✓' : ''}</option>`,
    ).join('')}</select><label class="vh" for="tme">Model and effort</label><select id="tme">${MODELS.map(
      ([id, nm]) =>
        `<optgroup label="${esc(nm)}">${EFFORTS.map(
          e =>
            `<option value="${id}|${e}"${id === M[0] && e === eff ? ' selected' : ''}>${esc(nm)} · ${e}${progress(done(lang, id + '|' + e), n)}</option>`,
        ).join('')}</optgroup>`,
    ).join('')}</select>`;
  };
  const shown = () =>
    out.length || partial ? out.concat(partial ? [partial] : []) : other && !ctrl ? other.out : null;
  const paint = () => {
    const sh = shown();
    f._tr = sh ? fm + sh.join('\n') : '';
    art.classList.toggle('orig', !sh);
    art.classList.toggle('alt', !!sh && !out.length && !partial);
    renderMd(art, fm + (sh ? sh.join('\n') : src), f.path);
  };
  const buttonText = k => {
    if (ctrl) return 'Stop';
    if (!SECRETS.get('anthropic')) return 'Set API key';
    if (k === n) return 'Retranslate';
    if (k) return `Continue (${k}/${n})`;
    return err.startsWith('Interrupted') ? 'Continue' : 'Start translation';
  };
  const statusText = k => {
    if (err) return err;
    if (ctrl)
      return `${fresh ? 'Retranslating' : 'Translating'}${n > 1 ? ` part ${Math.min(k + 1, n)} of ${n}` : ''} · ${settings}…`;
    if (k === n) return `${L[1]} · ${settings} · saved`;
    if (k) return `${k} of ${n} parts done · ${settings}`;
    if (other)
      return `Showing the saved translation made with ${other.used || 'other settings'} — none yet with ${settings}`;
    return 'Not translated yet — showing the original';
  };
  const status = () => {
    const k = out.length;
    st.classList.toggle('busy', !!ctrl);
    go.classList.toggle('pri', !!ctrl || k !== n);
    go.textContent = buttonText(k);
    go.title = !ctrl && k === n ? 'Translate again from scratch with the current settings' : '';
    st.textContent = statusText(k);
  };
  paintSelects();
  paint();
  status();
  addEventListener('secrets', status, { signal: sig });
  sel.addEventListener('change', e => {
    if (e.target.id === 'tl') prefs.lang = e.target.value;
    else [prefs.model, prefs.effort] = e.target.value.split('|');
    savePrefs();
    again.abort();
    trView(f, bd, signal);
  });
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
      live = AbortSignal.any([sig, my.signal]);
    paint();
    status();
    let wentAway = document.hidden;
    const onVis = () => {
      if (document.hidden) wentAway = true;
    };
    document.addEventListener('visibilitychange', onVis);
    try {
      while (out.length < n && !live.aborted) {
        const i = out.length;
        partial = '';
        const r = await claudeStream(prompt(L, i, n, f.path, chunks[i]), {
          signal: live,
          model: M[0],
          effort: eff,
          onText: ({ text }) => {
            partial = cleanTr(text);
            if (!tm)
              tm = setTimeout(() => {
                tm = 0;
                if (!live.aborted) paint();
              }, 400);
          },
        });
        out.push(cleanTr(r.text));
        partial = '';
        const v = { n, out: out.slice(), used: settings, at: Date.now() };
        await IDB.put(key, v, 'tr').catch(() => {});
        if (mine) mine.v = v;
        else recs.push((mine = { lg: lang, setting, v }));
        if (sig.aborted) continue;
        paintSelects();
        paint();
        status();
      }
    } catch (e) {
      partial = '';
      if (!live.aborted)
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
