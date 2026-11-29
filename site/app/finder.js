// Search: file names and contents.
import { closeLayer, openLayer } from './layers.js';
import { $, body, esc, extOf, parent, tick } from './core.js';
import { R, RD, cur, fH } from './state.js';
import { goTo } from './route.js';
import { ensureTexts } from './repos.js';
import { recent } from './views.js';
import { FAMILIES, olFamily } from './outline.js';
let mode = 'name',
  sel = 0,
  gen = 0,
  tmr,
  wordOnly = false,
  refScope = null,
  scopeAll = false;
const q = $('#q'),
  res = $('#res'),
  stat = $('#fstat');
export function openFinder() {
  if (!R || body.classList.contains('lib')) return;
  refScope = null;
  paintScope();
  showFinder();
  q.select();
  q.focus();
  search();
}
/* closing it drops searches still running */
const showFinder = () => openLayer($('#finder'), () => gen++);
const closeFinder = () => closeLayer($('#finder'));
function setMode(m) {
  mode = m;
  $('#fw').hidden = m !== 'text';
  paintScope();
  $('#ql').textContent = m === 'name' ? 'FIND' : 'GREP';
  document.querySelectorAll('.tabs button[data-m]').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === m));
  q.placeholder = m === 'name' ? 'File name (space-separated words)' : 'Search contents (2+ characters)';
  q.focus();
  search();
}
const item = (f, line = 0, inner = '') =>
  `<li><a href="${fH(f, line)}"><b>${esc(f.name)}</b><small>${esc(parent(f.path) || '/')}</small>${inner}</a></li>`;
function paint(html) {
  res.innerHTML = html;
  sel = 0;
  res.querySelector('a')?.classList.add('sel');
}
function search() {
  clearTimeout(tmr);
  tmr = setTimeout(mode === 'name' ? nameSearch : textSearch, mode === 'name' ? 0 : 250);
}
function nameSearch() {
  const t = q.value.toLowerCase().split(/\s+/).filter(Boolean);
  if (!t.length) {
    const rec = recent();
    stat.textContent = rec.length ? 'recent' : '';
    paint(rec.map(f => item(f)).join(''));
    return;
  }
  const out = [];
  for (const f of RD.files) {
    const p = (f._lp ??= f.path.toLowerCase()),
      n = (f._ln ??= f.name.toLowerCase());
    if (!t.every(x => p.includes(x))) continue;
    let s = -p.length * 0.01;
    for (const x of t) {
      if (n.includes(x)) s += 10;
      if (n.startsWith(x)) s += 5;
    }
    out.push([s, f]);
  }
  out.sort((a, b) => b[0] - a[0]);
  stat.textContent = out.length.toLocaleString() + ' found';
  paint(
    out
      .slice(0, 100)
      .map(([, f]) => item(f))
      .join(''),
  );
}
async function textSearch() {
  const needle = q.value.trim(),
    g = ++gen;
  if (needle.length < 2) {
    stat.textContent = '';
    paint('');
    return;
  }
  const hits = [],
    sc = refScope && !scopeAll ? refScope.test : null;
  stat.textContent = 'Searching…';
  const {
    texts: tf,
    failed,
    error,
  } = await ensureTexts(
    RD.files.filter(f => f.kind === 't' && (!sc || sc(f))),
    (d, n) => {
      if (g === gen) stat.textContent = `Downloading files ${d}/${n}…`;
    },
    () => g !== gen,
  );
  if (g !== gen) return;
  const wch = 'A-Za-z0-9_$' + (/-/.test(needle) ? '\\-' : ''),
    lit = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    wre = wordOnly && new RegExp(`(^|[^${wch}])${lit}(?=$|[^${wch}])`),
    ire = new RegExp(lit, 'i');
  /* column of the first match in a line, or -1 */
  const find = line => {
    if (wre) {
      const m = wre.exec(line);
      return m ? m.index + m[1].length : -1;
    }
    return line.search(ire);
  };
  for (let k = 0; k < tf.length && hits.length < 300; k++) {
    const f = tf[k];
    if (k % 400 === 399) {
      await tick();
      if (g !== gen) return;
    }
    if (wre ? !f.text.includes(needle) : !ire.test(f.text)) continue;
    const ls = f.text.split('\n');
    for (let i = 0; i < ls.length && hits.length < 300; i++) {
      const c = find(ls[i]);
      if (c >= 0) hits.push([f, i + 1, ls[i], c]);
    }
  }
  if (g !== gen) return;
  stat.textContent = hits.length + (hits.length >= 300 ? '+' : '') + ' found' + (wre ? ' (whole word)' : '');
  /* files that could not be downloaded were not searched: say so, so a short list is not taken for all there is */
  if (failed)
    stat.textContent += ` · ${failed.toLocaleString()} file${failed > 1 ? 's' : ''} not searched. ${error?.message || ''}`;
  paint(
    hits
      .map(([f, ln, line, k]) => {
        const a = Math.max(0, k - 50),
          seg = line.slice(a, k + needle.length + 90),
          j = k - a;
        return item(
          f,
          ln,
          `<code>${ln}: ${esc(seg.slice(0, j).trimStart())}<mark>${esc(seg.slice(j, j + needle.length))}</mark>${esc(seg.slice(j + needle.length))}</code>`,
        );
      })
      .join(''),
  );
}
q.addEventListener('input', search);
document.querySelectorAll('.tabs button[data-m]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.m)));
$('#fsc').addEventListener('click', () => {
  scopeAll = !scopeAll;
  paintScope();
  q.focus();
  search();
});
$('#fw').addEventListener('click', () => {
  wordOnly = !wordOnly;
  $('#fw').setAttribute('aria-pressed', wordOnly);
  q.focus();
  search();
});
/* results are links (a content hit's address ends in its line); a click goes through goTo(), so a hit for the
   address already shown shows it again; a modified click opens a new tab */
res.addEventListener('click', e => {
  const a = e.target.closest('a');
  if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  closeFinder();
  goTo(a.getAttribute('href'));
});
q.addEventListener('keydown', e => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return;
  const as = [...res.querySelectorAll('a')];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    as[sel]?.classList.remove('sel');
    sel = Math.max(0, Math.min(as.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1)));
    as[sel]?.classList.add('sel');
    as[sel]?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter' && as[sel]) {
    e.preventDefault();
    as[sel].click();
  }
});
function scopeFor(f) {
  const fam = olFamily(f.name),
    e = extOf(f.name);
  if (fam) {
    const related = FAMILIES[fam].ext.includes(' ');
    return { label: e ? (related ? `.${e} + related` : '.' + e) : f.name, test: g => olFamily(g.name) === fam };
  }
  return e ? { label: '.' + e, test: g => extOf(g.name) === e } : { label: f.name, test: g => g.name === f.name };
}
function paintScope() {
  const b = $('#fsc');
  b.hidden = !refScope || mode !== 'text';
  if (refScope) {
    b.textContent = scopeAll ? 'All files' : refScope.label;
    b.setAttribute('aria-pressed', !scopeAll);
    b.title = scopeAll
      ? 'Searching all files — tap to limit to ' + refScope.label
      : 'Only ' + refScope.label + ' files — tap to search all files';
  }
}
export function openRefs(word) {
  if (!R) return;
  refScope = scopeFor(cur);
  scopeAll = false;
  wordOnly = true;
  $('#fw').setAttribute('aria-pressed', 'true');
  q.value = word;
  showFinder();
  setMode('text');
}
