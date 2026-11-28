// Repo Viewer: Shared helpers, preferences, theme, keys, on-device storage, addresses, history.
const $ = s => document.querySelector(s),
  main = $('#main'),
  body = document.body;
const esc = s =>
  String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const LS = {
  get(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch (e) {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (e) {}
  },
};
let BUILDID = null;
const bidText = () => (BUILDID ? ' · #' + BUILDID : '');
const buildLine = () => {
  setTimeout(paintBuild);
  return `<p class="build">Repo Viewer<span class="bid">${bidText()}</span></p>`;
};
/* build ID: a short hash of the page and its scripts, so a stale cached copy is easy to spot */
async function paintBuild() {
  if (BUILDID === null) {
    BUILDID = '';
    try {
      const urls = [
        'index.html',
        ...[...document.scripts].map(x => x.getAttribute('src')).filter(x => x && x.startsWith('app/')),
      ];
      const parts = await Promise.all(
        urls.map(u =>
          fetch(u, { cache: 'no-store' }).then(r => {
            if (!r.ok) throw Error(u);
            return r.arrayBuffer();
          }),
        ),
      );
      if (!/^\s*<!DOCTYPE html/i.test(UTF8.decode(parts[0].slice(0, 64)))) throw Error('not the page');
      const all = await new Blob(parts).arrayBuffer();
      BUILDID = [...new Uint8Array(await crypto.subtle.digest('SHA-256', all))]
        .slice(0, 3)
        .map(x => x.toString(16).padStart(2, '0'))
        .join('');
    } catch (e) {}
  }
  document.querySelectorAll('.build .bid').forEach(e => (e.textContent = bidText()));
}
const MODELS = [
  ['claude-haiku-5-5', 'Haiku 5.5'],
  ['claude-sonnet-5-5', 'Sonnet 5.5'],
  ['claude-opus-5-5', 'Opus 5.5'],
  ['claude-fable-5-2', 'Fable 5.2'],
];
const curModel = () => MODELS.find(m => m[0] === prefs.model) || MODELS[1];
const prefs = Object.assign(
  { wrap: false, fs: 14, md: 'preview', effort: 'medium', model: 'claude-sonnet-5-5' },
  LS.get('gv-prefs', {}),
);
const savePrefs = () => LS.set('gv-prefs', prefs);
const root = document.documentElement;
const applyFs = () => root.style.setProperty('--fs', prefs.fs + 'px');
applyFs();
const effTheme = () =>
  root.dataset.userTheme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const THEMES = ['auto', 'light', 'dark'],
  TNAME = { auto: 'Auto', light: 'Light', dark: 'Dark' },
  TICON = { auto: '#i-auto', light: '#i-sun', dark: '#i-moon' };
const curTheme = () => (THEMES.includes(prefs.theme) ? prefs.theme : 'auto');
const nextTheme = () => THEMES[(THEMES.indexOf(curTheme()) + 1) % THEMES.length];
function applyTheme() {
  const t = curTheme();
  if (t === 'auto') delete root.dataset.userTheme;
  else root.dataset.userTheme = t;
}
function paintTheme() {
  const b = document.getElementById('th');
  if (!b) return;
  const t = curTheme(),
    nx = nextTheme();
  b.querySelector('use').setAttribute('href', TICON[t]);
  const lbl = `Theme: ${TNAME[t]}${t === 'auto' ? ' (' + effTheme() + ')' : ''} — tap for ${TNAME[nx]}`;
  b.title = lbl;
  b.setAttribute('aria-label', lbl);
}
applyTheme();
const SECRETS = {
  k: n => 'gv-sec-' + n,
  get(n) {
    try {
      return localStorage.getItem(this.k(n)) || sessionStorage.getItem(this.k(n)) || '';
    } catch (e) {
      return '';
    }
  },
  remembered(n) {
    try {
      return !!localStorage.getItem(this.k(n));
    } catch (e) {
      return false;
    }
  },
  set(n, v, remember) {
    try {
      localStorage.removeItem(this.k(n));
      sessionStorage.removeItem(this.k(n));
      if (v) (remember ? localStorage : sessionStorage).setItem(this.k(n), v);
    } catch (e) {}
  },
};
const IDB = {
  db: null,
  async open() {
    if (!this.db)
      this.db = await new Promise((res, rej) => {
        const r = indexedDB.open('repo-viewer', 1);
        r.onupgradeneeded = () => {
          const d = r.result;
          for (const n of ['zips', 'tr', 'trees', 'files']) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n);
        };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    return this.db;
  },
  async op(st, mode, fn) {
    const d = await this.open();
    return new Promise((res, rej) => {
      const t = d.transaction(st, mode),
        r = fn(t.objectStore(st));
      t.oncomplete = () => res(r.result);
      t.onerror = t.onabort = () => rej(t.error);
    });
  },
  get(id, st = 'zips') {
    return this.op(st, 'readonly', s => s.get(id));
  },
  has(id, st = 'zips') {
    return this.op(st, 'readonly', s => s.count(id)).then(n => n > 0);
  },
  async scan(prefix, st) {
    const d = await this.open();
    return new Promise((res, rej) => {
      const t = d.transaction(st, 'readonly'),
        out = [],
        c = t.objectStore(st).openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
      c.onsuccess = () => {
        const k = c.result;
        if (k) {
          out.push([k.key, k.value]);
          k.continue();
        }
      };
      t.oncomplete = () => res(out);
      t.onerror = t.onabort = () => rej(t.error);
    });
  },
  put(id, v, st = 'zips') {
    return this.op(st, 'readwrite', s => s.put(v, id));
  },
  del(id, st = 'zips') {
    return this.op(st, 'readwrite', s => s.delete(id));
  },
  delPrefix(prefix, st) {
    return this.op(st, 'readwrite', s => s.delete(IDBKeyRange.bound(prefix, prefix + '\uffff')));
  },
};
let TR = null;
/* everything derived from the open repository; build() replaces it as a whole */
const repoData = () => ({
  files: [],
  byPath: new Map(),
  dirs: [],
  dirIdx: new Map(),
  blobs: new Map(),
  open: new Set(['']),
  index: null,
});
let RD = repoData();
let curDir = null,
  REPOS = LS.get('gv-repos', []),
  R = null,
  cur = null,
  mem = new Map(); /* ZIPs that could not be saved on the device: their only copy until the app is closed */
const MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
};
const UTF8 = new TextDecoder('utf-8');
/* let the browser paint and handle input during a long loop */
const tick = () => new Promise(r => setTimeout(r));
/* a file's text, or null when its first 8000 bytes hold a NUL (binary) */
const textOf = b => (b.subarray(0, 8000).includes(0) ? null : UTF8.decode(b));
/* front matter between "---" lines: [whole block, rest, inner text] */
const splitFm = t => {
  const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  return m ? [m[0], t.slice(m[0].length), m[1]] : ['', t, ''];
};
/* load a script once; a failed load is forgotten so the next call retries */
const scriptP = new Map();
function loadScript(src) {
  if (!scriptP.has(src))
    scriptP.set(
      src,
      new Promise((res, rej) => {
        const sc = document.createElement('script');
        sc.src = src;
        sc.onload = res;
        sc.onerror = () => {
          scriptP.delete(src);
          sc.remove();
          rej(Error('load failed'));
        };
        document.head.appendChild(sc);
      }),
    );
  return scriptP.get(src);
}
const extOf = n => (n.includes('.') ? n.split('.').pop().toLowerCase() : '');
const fmt = n =>
  n < 1024
    ? n + ' B'
    : n < 1048576
      ? (n / 1024).toFixed(1) + ' KB'
      : n < 1073741824
        ? (n / 1048576).toFixed(1) + ' MB'
        : (n / 1073741824).toFixed(1) + ' GB';
const isMd = p => /\.(md|markdown|mdx)$/i.test(p);
const icon = f => (f.kind === 'i' ? 'i-img' : isMd(f.path) ? 'i-md' : 'i-file');
const ic = (id, c = '') => `<svg class="ic ${c}"><use href="#${id}"/></svg>`;
const parent = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const cleanFull = v => {
  v = (v || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/(\.git)?\/*$/, '')
    .split('/')
    .slice(0, 2)
    .join('/');
  return /^[\w.-]+\/[\w.-]+$/.test(v) ? v : '';
};
/* URL helpers: encode each path segment (keeping "/"), and decode without throwing on a stray "%" */
const encPath = p => p.split('/').map(encodeURIComponent).join('/');
const decUri = s => {
  try {
    return decodeURIComponent(s);
  } catch (e) {
    return s;
  }
};
const gh = (p, dir) =>
  R && R.full ? `https://github.com/${R.full}/${dir ? 'tree' : 'blob'}/${R.sha || 'HEAD'}/${encPath(p)}` : '';
/* a link to the file or folder on GitHub, or nothing when the repository is not linked to GitHub */
const ghLink = (p, label, dir) =>
  R && R.full ? `<a href="${gh(p, dir)}" target="_blank" rel="noopener">${label} ↗</a>` : '';
/* hashes name the source, the repository and the path: #gh/<owner>/<repo>[@<branch>]/<path> or #zip/<name>/<path>;
   folders end with "/", so every page has its own address */
const encP = p => encPath(p).replace(/%40/g, '@');
const rKey = r => (r.kind === 'gh' ? r.id.replace('#', '@') : r.id),
  rSrc = r => (r.kind === 'gh' ? 'gh' : 'zip');
const rH = (r, p = '', dir = true) => '#' + rSrc(r) + '/' + encP(rKey(r) + (p ? '/' + p : '')) + (dir ? '/' : '');
const fH = f => f.h || (f.h = rH(R, f.path, false)),
  dH = p => rH(R, p);
/* a hash names a repository already in the library ({r,p}), or a source and an unknown name ({src,s}) */
function parseHash(h) {
  const m = /^(gh|zip)\/(.+)$/.exec(h || '');
  if (!m) return null;
  const s = decUri(m[2]);
  const lo = s.toLowerCase();
  let r = null,
    n = 0;
  for (const x of REPOS) {
    const k = rKey(x).toLowerCase();
    if (k.length > n && (lo === k || lo.startsWith(k + '/'))) {
      r = x;
      n = k.length;
    }
  }
  return r ? { r, p: s.slice(n + 1).replace(/\/+$/, '') } : { src: m[1], s };
}
/* after importing, show the repository, keeping the address if it already points into it */
const enter = m => {
  if (parseHash(location.hash.slice(1))?.r !== m) history.replaceState(null, '', rH(m));
  route();
};
const saveRepos = () => LS.set('gv-repos', REPOS);
/* back to the library, optionally with a message */
function toLib(msg) {
  history.replaceState(null, '', '#lib');
  route();
  if (msg) showLibrary(msg);
}
const libView = () => {
  clearOL();
  cur = null;
  body.classList.add('lib', 'prose');
  setCrumbs(null);
  $('#tb').disabled = $('#sb').disabled = true;
};
function setCrumbs(path, isFile) {
  const w = $('#where');
  $('#rname').href = R ? rH(R) : '#lib';
  $('#rname').textContent = R ? R.name.split('/').pop() : 'Repo Viewer';
  $('#rname').title = R ? R.name : '';
  if (path == null) {
    w.innerHTML = '';
    navPaint();
    return;
  }
  const ps = path ? path.split('/') : [];
  w.innerHTML = ps
    .map(
      (x, k) =>
        '<span class="sep">/</span>' +
        (k === ps.length - 1
          ? `<span class="cur">${esc(x)}${isFile ? '' : '/'}</span>`
          : `<a href="${dH(ps.slice(0, k + 1).join('/'))}">${esc(x)}</a>`),
    )
    .join('');
  w.scrollLeft = w.scrollWidth;
  navPaint();
}
let NAV = { s: [], i: -1 };
function navPush(p, force) {
  const t = NAV.s[NAV.i];
  if (t && t.p === p && !force) return;
  NAV.s = NAV.s.slice(0, NAV.i + 1);
  NAV.s.push({ p });
  if (NAV.s.length > 100) NAV.s.shift();
  NAV.i = NAV.s.length - 1;
}
function navSaveY() {
  const e = NAV.s[NAV.i];
  if (e && cur && e.p === cur.path) e.y = scrollY;
}
const navTarget = d => (cur ? NAV.i + d : d < 0 ? NAV.i : NAV.i + 1);
function navPaint() {
  const ok = d => {
    const j = navTarget(d);
    return !!R && j >= 0 && j < NAV.s.length && RD.byPath.has(NAV.s[j].p);
  };
  $('#nb').disabled = !ok(-1);
  $('#nf').disabled = !ok(1);
}
function navGo(d) {
  const j = navTarget(d),
    e = NAV.s[j],
    f = e && RD.byPath.get(e.p);
  if (!f || $(d < 0 ? '#nb' : '#nf').disabled) return;
  navSaveY();
  closePop();
  NAV.i = j;
  if (cur === f) {
    scrollTo(0, e.y || 0);
    navPaint();
    return;
  }
  history.replaceState(null, '', fH(f));
  route({ y: e.y ?? null, push: false });
}
function toast(t) {
  const e = $('#toast');
  e.textContent = t;
  e.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (e.hidden = true), 1800);
}
const copy = (t, msg) =>
  navigator.clipboard.writeText(t).then(
    () => toast(msg),
    () => toast('Copy failed'),
  );
function ensureDir(p) {
  if (RD.dirIdx.has(p)) return RD.dirIdx.get(p);
  const i = RD.dirs.length;
  RD.dirs.push({ i, path: p, name: p.split('/').pop(), dirs: [], files: [] });
  RD.dirIdx.set(p, i);
  if (p !== '') RD.dirs[ensureDir(parent(p))].dirs.push(i);
  return i;
}
function resolve(base, rel) {
  const parts = (rel.startsWith('/') ? '' : base).split('/').filter(Boolean);
  for (const s of rel.split('/').map(decUri)) {
    if (!s || s === '.') continue;
    if (s === '..') parts.pop();
    else parts.push(s);
  }
  return parts.join('/');
}
function blobUrl(f) {
  if (!RD.blobs.has(f.path))
    RD.blobs.set(
      f.path,
      URL.createObjectURL(new Blob([f.bytes], { type: MIME[extOf(f.name)] || 'application/octet-stream' })),
    );
  return RD.blobs.get(f.path);
}
function zipSha(u) {
  for (let i = u.length - 22; i >= Math.max(0, u.length - 65600); i--)
    if (u[i] === 80 && u[i + 1] === 75 && u[i + 2] === 5 && u[i + 3] === 6) {
      const n = u[i + 20] | (u[i + 21] << 8),
        c = UTF8.decode(u.subarray(i + 22, i + 22 + n)).trim();
      return /^[0-9a-f]{40}$/.test(c) ? c : '';
    }
  return '';
}
const commonTop = ps => {
  const t = ps[0] && ps[0].split('/')[0];
  return t && ps.every(p => p.startsWith(t + '/')) ? t : '';
};
