// Repo Viewer: Storage diagnostics shown in the Library.
import { $, IDB, LS, buildName, fmt } from './core.js';
import { REPOS } from './state.js';
/* storage diagnostics markers: written on every load, read in Library */
const DIAG_T0 = Date.now();
(() => {
  const d = LS.get('gv-diag', null) || { first: DIAG_T0, loads: 0 };
  d.loads++;
  d.prev = d.last || null;
  d.last = DIAG_T0;
  LS.set('gv-diag', d);
  try {
    if (!sessionStorage.getItem('gv-sess')) sessionStorage.setItem('gv-sess', String(DIAG_T0));
  } catch (e) {}
  IDB.get('__diag', 'tr')
    .then(v => {
      if (!v) return IDB.put('__diag', { first: DIAG_T0 }, 'tr');
    })
    .catch(() => {});
})();
const regDom = h => {
  const p = (h || '').split('.');
  return /^[\d.]+$|:/.test(h || '') || p.length <= 2
    ? h
    : (/^(co|com|ac|ne|or|go|gov|org|net)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2
        ? p.slice(-3)
        : p.slice(-2)
      ).join('.');
};
export async function diagText() {
  const L = [],
    t = x => (x ? new Date(x).toLocaleString('en-US') : '—'),
    ln = (k, v) => L.push(k.padEnd(26) + String(v));
  const anc = [...(location.ancestorOrigins || [])],
    top = anc[anc.length - 1] || (document.referrer ? new URL(document.referrer).origin : '');
  ln('build', buildName());
  ln('page origin', location.origin);
  ln('embedded in frame', window.self !== window.top ? 'yes' : 'no');
  ln('ancestor origins', anc.length ? anc.join(' > ') : top ? top + ' (referrer)' : 'unknown');
  if (top) {
    try {
      const a = regDom(location.hostname),
        b = regDom(new URL(top).hostname);
      ln('third-party (cross-site)', a !== b ? `yes (${a} vs ${b})` : `no (${a})`);
    } catch (e) {}
  }
  try {
    ln('storage persisted', navigator.storage?.persisted ? await navigator.storage.persisted() : 'API missing');
  } catch (e) {
    ln('storage persisted', 'error: ' + e.name);
  }
  try {
    const e = await navigator.storage?.estimate?.();
    if (e) ln('storage estimate', `${fmt(e.usage || 0)} used of ${fmt(e.quota || 0)}`);
  } catch (e) {}
  try {
    ln('hasStorageAccess', document.hasStorageAccess ? await document.hasStorageAccess() : 'API missing');
  } catch (e) {
    ln('hasStorageAccess', 'error: ' + e.name);
  }
  const d = LS.get('gv-diag', null);
  ln('localStorage since', d ? t(d.first) + `  (${d.loads} loads)` : 'missing');
  ln('previous load', d ? t(d.prev) : '—');
  let idb = 'missing';
  try {
    const v = await IDB.get('__diag', 'tr');
    if (v) idb = t(v.first);
  } catch (e) {
    idb = 'error: ' + e.name;
  }
  ln('IndexedDB since', idb);
  let ss = '—';
  try {
    ss = t(+sessionStorage.getItem('gv-sess'));
  } catch (e) {}
  ln('this session since', ss);
  ln('this page loaded', t(DIAG_T0));
  ln('repos in library', REPOS.length);
  ln('zips in IndexedDB', await IDB.op('zips', 'readonly', s => s.count()).catch(e => 'error: ' + e.name));
  ln('user agent', navigator.userAgent);
  return L.join('\n');
}
export function paintDiag() {
  const el = $('#diag');
  if (!el) return;
  const pre = el.querySelector('pre');
  el.addEventListener('toggle', async () => {
    if (el.open) pre.textContent = await diagText();
  });
}
export const diagHtml = `<details class="diag" id="diag"><summary>Storage diagnostics</summary><div class="acts"><button id="dcopy" class="btn" data-act="diagcopy">Copy</button><button id="dpersist" class="btn" data-act="diagpersist">Request persistent storage</button></div><pre></pre></details>`;
