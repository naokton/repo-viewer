// Repo Viewer: Shared helpers, preferences, theme, keys and on-device storage. Imports only the build stamp.
import { BUILD } from './build.js';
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
/* the build: the commit the Pages workflow deployed, from build.js ('dev' in a checkout) */
export const buildName = () => (BUILD.sha === 'dev' ? 'dev' : BUILD.sha.slice(0, 7));
/* the line at the foot of the Library: the commit, linked to GitHub, and when it was made */
export function buildLine() {
  const name = BUILD.repo
    ? `<a href="https://github.com/${esc(BUILD.repo)}/commit/${esc(BUILD.sha)}" target="_blank" rel="noopener">${esc(buildName())}</a>`
    : esc(buildName());
  const date = BUILD.date
    ? ' · ' + esc(new Date(BUILD.date).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }))
    : '';
  return `<p class="build">Repo Viewer · ${name}${date}<span class="bnew"></span></p>`;
}
/* build.json names the build deployed now; when it is another one, offer to reload. The service worker leaves
   build.json alone, so offline this finds nothing rather than an old copy */
export async function paintBuild() {
  if (BUILD.sha === 'dev') return;
  let d = null;
  try {
    const r = await fetch('build.json', { cache: 'no-store' });
    if (r.ok) d = await r.json();
  } catch (e) {}
  if (typeof d?.sha !== 'string' || d.sha === BUILD.sha) return;
  document
    .querySelectorAll('.build .bnew')
    .forEach(
      e => (e.innerHTML = `Build ${esc(d.sha.slice(0, 7))} is available <button data-act="reload">Reload</button>`),
    );
}
/* reload into the deployed build: fetch the page and every file it loaded from this site past the HTTP cache
   (GitHub Pages lets browsers keep files for 10 minutes), so the reload cannot mix in old ones */
export async function reloadBuild() {
  const urls = new Set([
    location.href.split('#')[0],
    ...performance
      .getEntriesByType('resource')
      .map(e => e.name)
      .filter(u => new URL(u).origin === location.origin),
  ]);
  await Promise.all([...urls].map(u => fetch(u, { cache: 'reload' }).catch(() => {})));
  location.reload();
}
export const MODELS = [
  ['claude-haiku-5-5', 'Haiku 5.5'],
  ['claude-sonnet-5-5', 'Sonnet 5.5'],
  ['claude-opus-5-5', 'Opus 5.5'],
  ['claude-fable-5-2', 'Fable 5.2'],
];
export const curModel = () => MODELS.find(m => m[0] === prefs.model) || MODELS[1];
export const prefs = Object.assign(
  { wrap: false, fs: 14, md: 'preview', effort: 'medium', model: MODELS[1][0], lang: 'ja' },
  LS.get('gv-prefs', {}),
);
export const savePrefs = () => LS.set('gv-prefs', prefs);
const root = document.documentElement;
export const applyFs = () => root.style.setProperty('--fs', prefs.fs + 'px');
applyFs();
export const effTheme = () =>
  root.dataset.userTheme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const THEMES = ['auto', 'light', 'dark'];
export const TNAME = { auto: 'Auto', light: 'Light', dark: 'Dark' },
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
const UTF8 = new TextDecoder('utf-8');
/* let the browser paint and handle input during a long loop */
export const tick = () => new Promise(r => setTimeout(r));
/* a NUL byte in the first 8000 bytes means binary */
export const isBinary = b => b.subarray(0, 8000).includes(0);
/* a file's text, or null when it is binary */
export const textOf = b => (isBinary(b) ? null : UTF8.decode(b));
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
export const ic = (id, c = '') => `<svg class="ic ${c}"><use href="#${id}"/></svg>`;
/* the headings of rendered Markdown, which get anchors and make the outline */
export const MD_HEADS = 'h1,h2,h3,h4,h5,h6';
export const parent = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const cleanFull = v => {
  v = (v || '')
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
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
