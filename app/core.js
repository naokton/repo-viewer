// Repo Viewer: Shared helpers, preferences, theme, keys and on-device storage. Imports nothing from the app.
export const $ = s => document.querySelector(s),
  main = $('#main'),
  body = document.body;
export const esc = s =>
  String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const LS = {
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
export const buildLine = () => {
  setTimeout(paintBuild);
  return `<p class="build">Repo Viewer<span class="bid">${bidText()}</span></p>`;
};
/* build ID: a short hash of the page and its scripts, so a stale cached copy is easy to spot */
async function paintBuild() {
  if (BUILDID === null) {
    BUILDID = '';
    try {
      /* the page and every app module it loaded, in a fixed order */
      const urls = [
        'index.html',
        ...new Set(
          performance
            .getEntriesByType('resource')
            .map(e => e.name)
            .filter(u => /\/app\/[\w-]+\.js$/.test(new URL(u).pathname))
            .sort(),
        ),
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
export const MODELS = [
  ['claude-haiku-5-5', 'Haiku 5.5'],
  ['claude-sonnet-5-5', 'Sonnet 5.5'],
  ['claude-opus-5-5', 'Opus 5.5'],
  ['claude-fable-5-2', 'Fable 5.2'],
];
export const curModel = () => MODELS.find(m => m[0] === prefs.model) || MODELS[1];
export const prefs = Object.assign(
  { wrap: false, fs: 14, md: 'preview', effort: 'medium', model: 'claude-sonnet-5-5' },
  LS.get('gv-prefs', {}),
);
export const savePrefs = () => LS.set('gv-prefs', prefs);
const root = document.documentElement;
export const applyFs = () => root.style.setProperty('--fs', prefs.fs + 'px');
applyFs();
export const effTheme = () =>
  root.dataset.userTheme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
export const THEMES = ['auto', 'light', 'dark'],
  TNAME = { auto: 'Auto', light: 'Light', dark: 'Dark' },
  TICON = { auto: '#i-auto', light: '#i-sun', dark: '#i-moon' };
export const curTheme = () => (THEMES.includes(prefs.theme) ? prefs.theme : 'auto');
export const nextTheme = () => THEMES[(THEMES.indexOf(curTheme()) + 1) % THEMES.length];
export function applyTheme() {
  const t = curTheme();
  if (t === 'auto') delete root.dataset.userTheme;
  else root.dataset.userTheme = t;
}
export function paintTheme() {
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
export const SECRETS = {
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
    dispatchEvent(new Event('secrets')); /* views that depend on a key (the translate button) repaint */
  },
};
export const IDB = {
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
export const MIME = {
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
export const tick = () => new Promise(r => setTimeout(r));
/* a file's text, or null when its first 8000 bytes hold a NUL (binary) */
export const textOf = b => (b.subarray(0, 8000).includes(0) ? null : UTF8.decode(b));
/* front matter between "---" lines: [whole block, rest, inner text] */
export const splitFm = t => {
  const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  return m ? [m[0], t.slice(m[0].length), m[1]] : ['', t, ''];
};
/* load a script once; a failed load is forgotten so the next call retries */
const scriptP = new Map();
export function loadScript(src) {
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
export const extOf = n => (n.includes('.') ? n.split('.').pop().toLowerCase() : '');
export const fmt = n =>
  n < 1024
    ? n + ' B'
    : n < 1048576
      ? (n / 1024).toFixed(1) + ' KB'
      : n < 1073741824
        ? (n / 1048576).toFixed(1) + ' MB'
        : (n / 1073741824).toFixed(1) + ' GB';
export const isMd = p => /\.(md|markdown|mdx)$/i.test(p);
export const icon = f => (f.kind === 'i' ? 'i-img' : isMd(f.path) ? 'i-md' : 'i-file');
export const ic = (id, c = '') => `<svg class="ic ${c}"><use href="#${id}"/></svg>`;
export const parent = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const cleanFull = v => {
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
export const encPath = p => p.split('/').map(encodeURIComponent).join('/');
export const decUri = s => {
  try {
    return decodeURIComponent(s);
  } catch (e) {
    return s;
  }
};
export function toast(t) {
  const e = $('#toast');
  e.textContent = t;
  e.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (e.hidden = true), 1800);
}
export const copy = (t, msg) =>
  navigator.clipboard.writeText(t).then(
    () => toast(msg),
    () => toast('Copy failed'),
  );
export function resolve(base, rel) {
  const parts = (rel.startsWith('/') ? '' : base).split('/').filter(Boolean);
  for (const s of rel.split('/').map(decUri)) {
    if (!s || s === '.') continue;
    if (s === '..') parts.pop();
    else parts.push(s);
  }
  return parts.join('/');
}
export function zipSha(u) {
  for (let i = u.length - 22; i >= Math.max(0, u.length - 65600); i--)
    if (u[i] === 80 && u[i + 1] === 75 && u[i + 2] === 5 && u[i + 3] === 6) {
      const n = u[i + 20] | (u[i + 21] << 8),
        c = UTF8.decode(u.subarray(i + 22, i + 22 + n)).trim();
      return /^[0-9a-f]{40}$/.test(c) ? c : '';
    }
  return '';
}
export const commonTop = ps => {
  const t = ps[0] && ps[0].split('/')[0];
  return t && ps.every(p => p.startsWith(t + '/')) ? t : '';
};
