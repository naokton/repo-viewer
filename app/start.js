// Repo Viewer: Start-up and storage diagnostics.
/* ---------- start ---------- */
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
async function diagText() {
  const L = [],
    t = x => (x ? new Date(x).toLocaleString('en-US') : '—'),
    ln = (k, v) => L.push(k.padEnd(26) + String(v));
  const anc = [...(location.ancestorOrigins || [])],
    top = anc[anc.length - 1] || (document.referrer ? new URL(document.referrer).origin : '');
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
function paintDiag() {
  const el = $('#diag');
  if (!el) return;
  const pre = el.querySelector('pre');
  el.addEventListener(
    'toggle',
    async () => {
      if (el.open) pre.textContent = await diagText();
    },
    { once: false },
  );
  el.querySelector('#dcopy').addEventListener('click', async () =>
    copy(pre.textContent || (await diagText()), 'Diagnostics copied'),
  );
  el.querySelector('#dpersist').addEventListener('click', async () => {
    let r;
    try {
      r = await navigator.storage.persist();
    } catch (e) {
      r = 'error: ' + e.name;
    }
    toast('persist() → ' + r);
    pre.textContent = await diagText();
  });
}
if ('serviceWorker' in navigator && /^(https:|http:\/\/localhost)/.test(location.href))
  navigator.serviceWorker.register('sw.js').catch(() => {});
if (!window.fflate) main.innerHTML = '<p class="note">Could not load libraries. Check your connection and reload.</p>';
else {
  route();
}
