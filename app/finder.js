// Repo Viewer: Search: file names and contents.
/* ---------- finder ---------- */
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
function openFinder() {
  if (!R || body.classList.contains('lib')) return;
  refScope = null;
  paintScope();
  $('#finder').hidden = false;
  q.select();
  q.focus();
  search();
}
const closeFinder = () => {
  $('#finder').hidden = true;
  gen++;
};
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
const item = (f, extra = '') =>
  `<li><a href="${fH(f)}"${extra}><b>${esc(f.name)}</b><small>${esc(parent(f.path) || '/')}</small>`;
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
    paint(rec.map(f => item(f) + '</a></li>').join(''));
    return;
  }
  const out = [];
  for (const f of RD.files) {
    const p = f.path.toLowerCase(),
      n = f.name.toLowerCase();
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
      .map(([, f]) => item(f) + '</a></li>')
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
  const lo = needle.toLowerCase(),
    hits = [],
    sc = refScope && !scopeAll ? refScope.test : null;
  let tf = RD.files.filter(f => f.kind === 't' && (!sc || sc(f)));
  stat.textContent = 'Searching…';
  if (tf.some(needsLoad)) {
    await ensureTexts(
      tf,
      (d, n) => {
        if (g === gen) stat.textContent = `Downloading files ${d}/${n}…`;
      },
      () => g !== gen,
    );
    if (g !== gen) return;
    tf = tf.filter(f => f.kind === 't' && f.text != null);
  }
  const wch = 'A-Za-z0-9_$' + (/-/.test(needle) ? '\\-' : ''),
    wre = wordOnly && new RegExp(`(^|[^${wch}])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^${wch}])`);
  const find = line => {
    if (wre) {
      const m = wre.exec(line);
      return m ? m.index + m[1].length : -1;
    }
    return line.toLowerCase().indexOf(lo);
  };
  for (let k = 0; k < tf.length && hits.length < 300; k++) {
    const f = tf[k];
    if (k % 400 === 399) {
      await new Promise(r => setTimeout(r));
      if (g !== gen) return;
    }
    if (wre ? !f.text.includes(needle) : !f.text.toLowerCase().includes(lo)) continue;
    const ls = f.text.split('\n');
    for (let i = 0; i < ls.length && hits.length < 300; i++) {
      const c = find(ls[i]);
      if (c >= 0) hits.push([f, i + 1, ls[i], c]);
    }
  }
  if (g !== gen) return;
  stat.textContent = hits.length + (hits.length >= 300 ? '+' : '') + ' found' + (wre ? ' (whole word)' : '');
  paint(
    hits
      .map(([f, ln, line, k]) => {
        const a = Math.max(0, k - 50),
          seg = line.slice(a, k + lo.length + 90),
          j = k - a;
        return (
          item(f, ` data-line="${ln}"`) +
          `<code>${ln}: ${esc(seg.slice(0, j).trimStart())}<mark>${esc(seg.slice(j, j + lo.length))}</mark>${esc(seg.slice(j + lo.length))}</code></a></li>`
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
res.addEventListener('click', e => {
  const a = e.target.closest('a');
  if (!a) return;
  pendingLine = +a.dataset.line || 0;
  closeFinder();
  if (location.hash === a.getAttribute('href')) {
    e.preventDefault();
    route();
  }
});
q.addEventListener('keydown', e => {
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
$('#th').addEventListener('click', () => {
  const before = effTheme();
  prefs.theme = THEMES[(THEMES.indexOf(curTheme()) + 1) % 3];
  savePrefs();
  applyTheme();
  paintTheme();
  toast('Theme: ' + TNAME[curTheme()] + (curTheme() === 'auto' ? ` (following system: ${effTheme()})` : ''));
  if (effTheme() === before) return;
  redrawMmd();
});
function redrawMmd() {
  if (document.querySelector('.mmd') && $('#finder').hidden) {
    const y = scrollY;
    pendingLine = 0;
    route();
    setTimeout(() => scrollTo(0, y), 60);
  }
}
paintTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  paintTheme();
  if (curTheme() === 'auto') redrawMmd();
});
new MutationObserver(paintTheme).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
$('#olsx').addEventListener('click', () => ($('#olsheet').hidden = true));
$('#olsheet').addEventListener('click', e => {
  if (e.target.id === 'olsheet') $('#olsheet').hidden = true;
});
$('#ax').addEventListener('click', closeAdd);
$('#addsheet').addEventListener('click', e => {
  if (e.target.id === 'addsheet') closeAdd();
});
main.addEventListener('click', onCodeTap);
document.addEventListener(
  'pointerdown',
  e => {
    const p = pop();
    if (p && !p.hidden && !p.contains(e.target) && !e.target.closest('#body .lines .t')) closePop();
  },
  true,
);
addEventListener(
  'scroll',
  () => {
    const p = pop();
    if (p && !p.hidden && p.querySelector('.pl:empty')) closePop();
  },
  { passive: true },
);
$('#sb').addEventListener('click', openFinder);
$('#nb').addEventListener('click', () => navGo(-1));
$('#nf').addEventListener('click', () => navGo(1));
$('#fx').addEventListener('click', closeFinder);
$('#finder').addEventListener('click', e => {
  if (e.target.id === 'finder') closeFinder();
});
addEventListener('keydown', e => {
  if (e.key === 'Escape' && !pop().hidden) {
    closePop();
    return;
  }
  if (e.key === 'Escape' && !$('#olsheet').hidden) {
    $('#olsheet').hidden = true;
    return;
  }
  if (e.key === 'Escape' && !$('#addsheet').hidden) {
    closeAdd();
    return;
  }
  if (
    e.altKey &&
    (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
    !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)
  ) {
    e.preventDefault();
    navGo(e.key === 'ArrowLeft' ? -1 : 1);
  } else if (e.key === 'Escape') {
    closeFinder();
    body.classList.remove('nav');
  } else if ((e.key === '/' || e.key === 't') && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
    e.preventDefault();
    openFinder();
  }
});
