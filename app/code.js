// Repo Viewer: Go to definition, references, outline column, syntax highlighting languages.
/* ---------- go to definition ---------- */
function getIndex() {
  if (RD.index && RD.index.r === R) return RD.index.p;
  const r = R,
    map = new Map();
  RD.index = { r, ready: false, map };
  RD.index.p = (async () => {
    let tf = RD.files.filter(f => f.kind === 't' && !isMd(f.path) && f.size < 600000 && olFamily(f.name));
    if (tf.some(needsLoad)) {
      await ensureTexts(
        tf,
        (d, n) => {
          RD.index.prog = `${d}/${n}`;
          const b = $('#pdef');
          if (b && b.disabled) b.textContent = `Downloading ${d}/${n}…`;
        },
        () => R !== r,
      );
      tf = tf.filter(f => f.kind === 't' && f.text != null);
    }
    for (let k = 0; k < tf.length; k++) {
      if (R !== r) return null;
      if (k % 150 === 149) await new Promise(res => setTimeout(res));
      const f = tf[k];
      for (const it of buildOutline(f)) {
        if (/^(key|section|rule|@)$/.test(it.kind)) continue;
        const nm = it.name.split(/::|[.:#]/).pop();
        if (!nm || /\s/.test(nm)) continue;
        let a = map.get(nm);
        if (!a) map.set(nm, (a = []));
        if (a.length < 200) a.push({ f, line: it.line, kind: it.kind });
      }
    }
    RD.index.ready = true;
    return map;
  })();
  return RD.index.p;
}
function importsOf(f) {
  if (f._imp) return f._imp;
  const s = new Set(),
    dir = parent(f.path),
    fam = olFamily(f.name);
  if (fam === 'js')
    for (const m of f.text.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const p = resolve(dir, m[1]);
      for (const c of [
        p,
        p + '.ts',
        p + '.tsx',
        p + '.js',
        p + '.jsx',
        p + '.mjs',
        p + '.cjs',
        p + '.d.ts',
        p + '/index.ts',
        p + '/index.tsx',
        p + '/index.js',
      ])
        if (RD.byPath.has(c)) {
          s.add(c);
          break;
        }
    }
  if (fam === 'py')
    for (const m of f.text.matchAll(/^\s*from\s+(\.+)([\w.]*)\s+import/gm)) {
      let b = dir;
      for (let k = 1; k < m[1].length; k++) b = parent(b);
      const p = (b ? b + '/' : '') + m[2].replace(/\./g, '/');
      for (const c of [p + '.py', p + '/__init__.py'])
        if (RD.byPath.has(c)) {
          s.add(c);
          break;
        }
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
function closePop() {
  const p = pop();
  hlWord(null);
  if (p && !p.hidden) p.hidden = true;
}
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
function onCodeTap(e) {
  const t = e.target.closest('#body .lines .t');
  if (!t || !cur) {
    return;
  }
  const sel = getSelection();
  if (sel && !sel.isCollapsed) return;
  const c = caretAt(e.clientX, e.clientY);
  if (!c || !t.contains(c.node)) {
    closePop();
    return;
  }
  let off = 0;
  const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    if (n === c.node) {
      off += c.offset;
      break;
    }
    off += n.data.length;
  }
  const text = t.textContent,
    fam = olFamily(cur.name),
    wc = fam === 'lisp' ? /[^\s()'"`,;\[\]{}#]/ : /^(css|sh|make)$/.test(fam || '') ? /[\w$-]/ : /[\w$]/;
  let a = off,
    b = off;
  while (a > 0 && wc.test(text[a - 1])) a--;
  while (b < text.length && wc.test(text[b])) b++;
  const word = text.slice(a, b);
  if (!word || /^[\d.]+$/.test(word) || (fam !== 'lisp' && /^\d/.test(word))) {
    closePop();
    return;
  }
  const line = ([...t.parentNode.children].indexOf(t) + 1) / 2,
    rg = rangeIn(t, a, b);
  openPop(word, line, rg ? rg.getBoundingClientRect() : t.getBoundingClientRect(), rg);
}
function openPop(word, line, rect, rg) {
  const p = pop(),
    from = cur;
  p.innerHTML = `<div class="ph"><code>${esc(word)}</code><button class="px" aria-label="Close">×</button></div><div class="pa"><button id="pdef" class="btn pri" disabled>Indexing…</button><button id="pref" class="btn">Find references</button></div><ul class="pl"></ul>`;
  p.hidden = false;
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
    if (p.hidden || cur !== from || !map) return;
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
  navSaveY();
  if (d.f === cur) {
    navPush(d.f.path, true);
    olJump({ line: d.line });
    navPaint();
    return;
  }
  pendingLine = d.line;
  location.hash = fH(d.f);
}
function scopeFor(f) {
  const fam = olFamily(f.name),
    e = extOf(f.name);
  if (fam) {
    const ex = Object.keys(OL_EXT).filter(k => OL_EXT[k] === fam);
    return { label: e ? (ex.length > 1 ? `.${e} + related` : '.' + e) : f.name, test: g => olFamily(g.name) === fam };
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
function openRefs(word) {
  if (!R) return;
  refScope = scopeFor(cur);
  scopeAll = false;
  wordOnly = true;
  $('#fw').setAttribute('aria-pressed', 'true');
  q.value = word;
  $('#finder').hidden = false;
  setMode('text');
}

const olWide = () => matchMedia('(min-width:1000px)').matches;
function clearOL() {
  OL = null;
  body.classList.remove('olon');
  $('#olsheet').hidden = true;
}
function olList(host, items, q, onPick) {
  const qq = q.trim().toLowerCase(),
    vis = qq ? items.filter(it => it.name.toLowerCase().includes(qq)) : items;
  host.innerHTML = vis.length
    ? vis
        .map(
          it =>
            `<li><button data-k="${items.indexOf(it)}" style="padding-left:${8 + (qq ? 0 : it.depth) * 12}px"><span class="ok">${esc(it.kind)}</span><span class="onm">${esc(it.name)}</span></button></li>`,
        )
        .join('')
    : `<li class="note">${items.length ? 'No matches' : 'No outline for this file'}</li>`;
  host.onclick = e => {
    const b = e.target.closest('button[data-k]');
    if (b) onPick(items[+b.dataset.k]);
  };
}
function olJump(it) {
  const top = y =>
    scrollTo({
      top: y + scrollY - 36,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  const g = main.querySelector('#body .lines');
  if (g) {
    const n = g.children[(it.line - 1) * 2];
    if (!n) return;
    g.querySelectorAll('.hl').forEach(x => x.classList.remove('hl'));
    n.classList.add('hl');
    n.nextElementSibling.classList.add('hl');
    top(n.getBoundingClientRect().top);
    return;
  }
  if (it.hi != null) {
    const h = main.querySelectorAll('#body .md h1,#body .md h2,#body .md h3,#body .md h4,#body .md h5,#body .md h6')[
      it.hi
    ];
    if (h) top(h.getBoundingClientRect().top - 6);
  }
}
function olTargets() {
  if (!OL) return [];
  const g = main.querySelector('#body .lines');
  if (g) return OL.items.map(it => g.children[(it.line - 1) * 2]);
  const hs = [
    ...main.querySelectorAll('#body .md h1,#body .md h2,#body .md h3,#body .md h4,#body .md h5,#body .md h6'),
  ];
  return OL.items.map(it => (it.hi != null ? hs[it.hi] : null));
}
function olSpy() {
  olRaf = 0;
  if (!OL || !body.classList.contains('olon')) return;
  const t = olTargets(),
    lim = 60;
  let lo = 0,
    hi = t.length - 1,
    cur = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1,
      el = t[mid];
    if (!el) {
      hi = mid - 1;
      continue;
    }
    if (el.getBoundingClientRect().top <= lim) {
      cur = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const col = $('#ol');
  col.querySelectorAll('.cur').forEach(b => b.classList.remove('cur'));
  if (cur < 0) return;
  const b = col.querySelector(`button[data-k="${cur}"]`);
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
function setupOutline(f) {
  const b = $('#bol');
  if (!b || f.kind !== 't') return;
  const items = buildOutline(f);
  OL = { f, items };
  const col = $('#ol');
  col.innerHTML = `<div class="olhead"><div class="olh"><b>Outline</b><span>${items.length}</span></div><input class="olq" placeholder="Filter" aria-label="Filter outline" autocapitalize="off" spellcheck="false"></div><ul class="oll"></ul>`;
  const ul = col.querySelector('.oll'),
    qi = col.querySelector('.olq'),
    pick = it => olJump(it);
  olList(ul, items, '', pick);
  qi.addEventListener('input', () => olList(ul, items, qi.value, pick));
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
    sh.hidden = true;
    setTimeout(() => olJump(it), 30);
  };
  olList(ul, OL.items, '', pick);
  qi.oninput = () => olList(ul, OL.items, qi.value, pick);
  $('#olsn').textContent = OL.items.length;
  sh.hidden = false;
}
const LMAP = {
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  yml: 'yaml',
  h: 'c',
  hpp: 'cpp',
  cc: 'cpp',
  kt: 'kotlin',
  rs: 'rust',
  py: 'python',
  rb: 'ruby',
  sh: 'bash',
  zsh: 'bash',
  toml: 'ini',
  tf: 'ini',
  hcl: 'ini',
  vue: 'xml',
  svelte: 'xml',
  jsonc: 'json',
  plist: 'xml',
};
const XLANG = {
  el: 'lisp',
  elisp: 'lisp',
  'emacs-lisp': 'lisp',
  lisp: 'lisp',
  lsp: 'lisp',
  cl: 'lisp',
  scm: 'scheme',
  ss: 'scheme',
  rkt: 'scheme',
  scheme: 'scheme',
  clj: 'clojure',
  cljs: 'clojure',
  cljc: 'clojure',
  edn: 'clojure',
  clojure: 'clojure',
  dockerfile: 'dockerfile',
  docker: 'dockerfile',
  ex: 'elixir',
  exs: 'elixir',
  elixir: 'elixir',
  erl: 'erlang',
  hrl: 'erlang',
  erlang: 'erlang',
  hs: 'haskell',
  haskell: 'haskell',
  scala: 'scala',
  sc: 'scala',
  dart: 'dart',
  ps1: 'powershell',
  psm1: 'powershell',
  powershell: 'powershell',
  pwsh: 'powershell',
  ml: 'ocaml',
  mli: 'ocaml',
  ocaml: 'ocaml',
  fs: 'fsharp',
  fsx: 'fsharp',
  fsharp: 'fsharp',
  jl: 'julia',
  julia: 'julia',
  nim: 'nim',
  tex: 'latex',
  latex: 'latex',
  proto: 'protobuf',
  protobuf: 'protobuf',
  cmake: 'cmake',
  vim: 'vim',
  groovy: 'groovy',
  gradle: 'groovy',
  tcl: 'tcl',
  elm: 'elm',
  nix: 'nix',
};
const langP = new Map();
function loadLang(n) {
  if (window.hljs && hljs.getLanguage(n)) return Promise.resolve(true);
  if (!langP.has(n))
    langP.set(
      n,
      new Promise(res => {
        const sc = document.createElement('script');
        sc.src = `lib/languages/${n}.min.js`;
        sc.onload = () => res(!!(window.hljs && hljs.getLanguage(n)));
        sc.onerror = () => {
          langP.delete(n);
          sc.remove();
          res(false);
        };
        document.head.appendChild(sc);
      }),
    );
  return langP.get(n);
}
function langOf(name) {
  if (!window.hljs) return null;
  const l = name.toLowerCase();
  const k =
    l === 'dockerfile' || l.startsWith('dockerfile.') || l.endsWith('.dockerfile')
      ? 'dockerfile'
      : l === 'makefile' || l === 'gnumakefile'
        ? 'makefile'
        : l === '.emacs' || l === '_emacs' || l === 'cask'
          ? 'lisp'
          : l === 'cmakelists.txt'
            ? 'cmake'
            : l === '.vimrc' || l === '_vimrc'
              ? 'vim'
              : null;
  const e = extOf(l),
    g = k || LMAP[e] || XLANG[e] || e;
  return g && (hljs.getLanguage(g) || Object.values(XLANG).includes(g)) ? g : null;
}
