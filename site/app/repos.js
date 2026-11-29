// Repositories: ZIP and GitHub import, open, remove, add sheet, settings.
import { closeLayer, openLayer } from './layers.js';
import {
  $,
  IDB,
  LS,
  SECRETS,
  body,
  buildLine,
  cleanFull,
  commonTop,
  encPath,
  esc,
  fmt,
  ic,
  main,
  paintBuild,
  parent,
  textOf,
  toast,
  zipSha,
} from './core.js';
import { kindOf } from './types.js';
import { R, RD, REPOS, ensureDir, pinnedBranch, rH, saveRepos, setRepo, setRepos } from './state.js';
import { enter, libView, route, toLib } from './route.js';
import { diagHtml, paintDiag } from './diag.js';
/* ZIPs that could not be saved on the device: their only copy until the app is closed */
const mem = new Map();
/* a ZIP's files as entries, without the top folder that GitHub's ZIPs wrap everything in; top: that folder or '' */
function zipEntries(files) {
  const keys = Object.keys(files).filter(p => !p.endsWith('/')),
    top = commonTop(keys);
  return {
    top,
    entries: keys.map(p => ({ path: top ? p.slice(top.length + 1) : p, size: files[p].length, bytes: files[p] })),
  };
}
/* a GitHub file list, as saved on the device: [path, size] */
const treeEntries = files => files.map(([path, size]) => ({ path, size }));
/* open a repository from its entries { path, size, bytes? }: a ZIP's entries hold their bytes, which are decoded
   when the file is first needed; GitHub files are downloaded then */
function build(meta, entries) {
  setRepo(meta);
  RD.files = entries
    .sort((a, b) => (a.path < b.path ? -1 : 1))
    .map(({ path, size, bytes }, i) => {
      const name = path.split('/').pop(),
        kind = kindOf(name, size, bytes);
      return { i, path, name, size, kind, text: null, bytes: (kind !== 'b' && bytes) || null };
    });
  RD.byPath = new Map(RD.files.map(f => [f.path, f]));
  ensureDir('');
  for (const f of RD.files) RD.dirs[ensureDir(parent(f.path))].files.push(f.i);
  const cmp = new Intl.Collator().compare;
  for (const d of RD.dirs) {
    d.dirs.sort((a, b) => cmp(RD.dirs[a].name, RD.dirs[b].name));
    d.files.sort((a, b) => cmp(RD.files[a].name, RD.files[b].name));
  }
}
/* base, or base~2, base~3…: an id no library entry uses yet, so a new import never drops an unrelated entry.
   Ids are compared ignoring case, as addresses are */
function freeId(base) {
  let id = base,
    k = 2;
  while (REPOS.some(r => r.id.toLowerCase() === id.toLowerCase())) id = base + '~' + k++;
  return id;
}
/* put a freshly imported repository first in the library and show it */
function addRepo(meta, entries) {
  try {
    navigator.storage?.persist?.();
  } catch (e) {}
  setRepos([meta, ...REPOS.filter(r => r.id !== meta.id)]);
  closeAdd();
  build(meta, entries);
  enter(meta);
}
async function importZip(file) {
  const st = $('#impst');
  if (st) st.textContent = 'Unpacking…';
  try {
    const buf = new Uint8Array(await file.arrayBuffer()),
      files = fflate.unzipSync(buf),
      { top, entries } = zipEntries(files);
    if (!Object.keys(files).length) throw Error('the ZIP is empty');
    const tgt = addTarget && REPOS.find(r => r.id === addTarget),
      full = cleanFull($('#own')?.value) || (tgt ? tgt.full : '');
    const same = !tgt && full && REPOS.find(r => r.full && r.full.toLowerCase() === full.toLowerCase()),
      old = tgt || same,
      id = old ? old.id : freeId((full || top || file.name).toLowerCase()),
      branch = ($('#br')?.value || '').trim() || (old && old.branch) || '';
    const meta = {
      id,
      full,
      branch,
      sha: zipSha(buf),
      name: full || (old && old.name) || top || file.name.replace(/\.zip$/i, ''),
      size: buf.length,
      at: Date.now(),
      n: entries.length,
    };
    try {
      await IDB.put(id, buf);
      if (!(await IDB.has(id))) throw Error('not written');
      mem.delete(id);
    } catch (e) {
      meta.volatile = 1;
      meta.saveErr = (e && (e.name && e.name !== 'Error' ? e.name : e.message)) || 'unknown error';
      mem.set(id, buf);
      /* an Update that could not be saved must not leave the previous ZIP to reappear after a reload */
      IDB.del(id).catch(() => {});
    }
    addRepo(meta, entries);
    toast(
      meta.volatile
        ? `Loaded, but could not save on this device (${meta.saveErr}). It stays available until the app is closed.`
        : 'Loaded and saved',
    );
  } catch (e) {
    if (st) st.textContent = 'Could not open the ZIP: ' + e.message;
    else toast('Could not open the ZIP');
  }
}
/* ---------- GitHub direct (API for metadata + tree, raw for contents) ---------- */
const ghHeaders = () => {
  const t = SECRETS.get('github'),
    h = { Accept: 'application/vnd.github+json' };
  if (t) h.Authorization = 'Bearer ' + t;
  return h;
};
/* fetch from GitHub; failures become messages that say what to do */
async function ghFetch(url, init) {
  let r;
  try {
    r = await fetch(url, init);
  } catch (e) {
    throw Error('Could not reach GitHub (' + e.message + ')');
  }
  if (!r.ok) {
    let m = '';
    try {
      m = (await r.json()).message || '';
    } catch (e) {}
    const rem = r.headers.get('x-ratelimit-remaining');
    throw Error(
      r.status === 404
        ? 'Not found. Private repositories need a GitHub token in Settings.'
        : (r.status === 403 || r.status === 429) && rem === '0'
          ? 'GitHub API rate limit reached. Add a GitHub token in Settings or try again later.'
          : r.status === 401
            ? 'GitHub rejected the token in Settings.'
            : m || 'GitHub API error ' + r.status,
    );
  }
  return r;
}
const ghApi = async path =>
  (await ghFetch('https://api.github.com' + path, { headers: ghHeaders(), cache: 'no-store' })).json();
async function ghResolve(full, branch) {
  /* commits/HEAD is the default branch, so both requests can go out together */
  const [info, c] = await Promise.all([
    ghApi(`/repos/${full}`),
    ghApi(`/repos/${full}/commits/${encodeURIComponent(branch || 'HEAD')}`),
  ]);
  return { full: info.full_name, branch: branch || info.default_branch, sha: c.sha, priv: !!info.private };
}
async function ghTree(full, sha) {
  const t = await ghApi(`/repos/${full}/git/trees/${sha}?recursive=1`);
  return {
    sha,
    files: t.tree.filter(x => x.type === 'blob').map(x => [x.path, x.size || 0]),
    truncated: !!t.truncated,
  };
}
/* downloaded GitHub files are saved per repository and commit */
const fileKey = (r, path) => `${r.full}@${r.sha}:${path}`;
export const needsLoad = f => f && ((f.kind === 't' && f.text == null) || (f.kind === 'i' && !f.bytes));
/* keep an image's bytes, or a text's text (a NUL byte makes it binary) */
function settle(f, b) {
  if (f.kind === 'i') f.bytes = b;
  else {
    f.bytes = null;
    if ((f.text = textOf(b)) == null) f.kind = 'b';
  }
}
const loading = new Map();
export function loadFile(f) {
  if (!needsLoad(f)) return Promise.resolve();
  if (f.bytes) {
    settle(f, f.bytes); /* a ZIP's file */
    return Promise.resolve();
  }
  const repo = R,
    key = fileKey(repo, f.path);
  if (loading.has(key)) return loading.get(key);
  const p = (async () => {
    let b = null;
    try {
      b = await IDB.get(key, 'files');
    } catch (e) {}
    if (!b) {
      const api = () =>
        ghFetch(`https://api.github.com/repos/${repo.full}/contents/${encPath(f.path)}?ref=${repo.sha}`, {
          headers: { ...ghHeaders(), Accept: 'application/vnd.github.raw' },
        });
      /* a public repository's files come from raw.githubusercontent.com, which does not count against the API limit,
         even with a token; the API serves private ones, and with a token stands in when raw fails (a limit, or a
         repository made private since) */
      const r = await (repo.priv
        ? api()
        : ghFetch(`https://raw.githubusercontent.com/${repo.full}/${repo.sha}/${encPath(f.path)}`).catch(e => {
            if (!SECRETS.get('github')) throw e;
            return api();
          }));
      b = new Uint8Array(await r.arrayBuffer());
      IDB.put(key, b, 'files').catch(() => {});
    }
    settle(f, b);
  })();
  loading.set(key, p);
  /* callers handle the failure of p; the promise finally() returns would report it again, unhandled */
  p.finally(() => loading.delete(key)).catch(() => {});
  return p;
}
/* ---------- a whole commit as one ZIP, from the app's own server ---------- */
/* When many files are missing, the ZIP of the commit is one request instead of one per file. Only a host running
   worker/index.js serves it (at zip/<owner>/<repo>/<sha>, marking its replies with x-rv-zip); elsewhere, such as
   GitHub Pages, files keep downloading one by one */
const ZIP_MIN = 40; /* fewer missing files than this download one by one */
let zipHost = null; /* whether this host serves ZIPs; null until asked */
/* asked once, without a token, so a private repository's token goes only to a host that relays it to GitHub */
async function servesZips() {
  if (zipHost == null)
    try {
      zipHost = !!(await fetch('zip/', { cache: 'no-store' })).headers.get('x-rv-zip');
    } catch (e) {
      return false; /* offline: ask again next time */
    }
  return zipHost;
}
const zips = new Map(); /* repository commit → its download, so searches typed meanwhile wait for the same one */
let zipProg = null; /* the progress report of the latest caller waiting for a download */
function loadZip(repo, rd, onProg) {
  const key = fileKey(repo, '');
  zipProg = onProg;
  if (!zips.has(key)) {
    const p = fetchZip(repo, rd);
    zips.set(key, p);
    /* a failed download may be tried again by a later search; one that worked is not needed again */
    p.then(ok => ok || zips.delete(key));
  }
  return zips.get(key);
}
/* true when the ZIP's text files are in place */
async function fetchZip(repo, rd) {
  const tok = SECRETS.get('github');
  if ((repo.priv && !tok) || !(await servesZips())) return false;
  let r;
  try {
    /* no-store: the files are kept in IndexedDB, so neither the HTTP cache nor the service worker keeps the ZIP */
    r = await fetch(`zip/${repo.full}/${repo.sha}`, {
      cache: 'no-store',
      headers: repo.priv ? { Authorization: 'Bearer ' + tok } : {},
    });
  } catch (e) {
    return false;
  }
  if (!r.ok || !r.body || !r.headers.get('x-rv-zip')) return false;
  let buf;
  try {
    const parts = [],
      rdr = r.body.getReader();
    let n = 0;
    for (;;) {
      const { done, value } = await rdr.read();
      if (done) break;
      parts.push(value);
      n += value.length;
      zipProg && zipProg(`ZIP ${(n / 1e6).toFixed(1)} MB`);
    }
    buf = new Uint8Array(n);
    let o = 0;
    for (const v of parts) {
      buf.set(v, o);
      o += v.length;
    }
  } catch (e) {
    return false;
  }
  /* GitHub's ZIPs wrap everything in one top folder; keep only the text files still missing */
  const rel = name => name.slice(name.indexOf('/') + 1),
    want = new Set(rd.files.filter(f => f.kind === 't' && needsLoad(f)).map(f => f.path));
  let files;
  try {
    files = fflate.unzipSync(buf, { filter: z => want.has(rel(z.name)) });
  } catch (e) {
    return false;
  }
  const save = [];
  for (const [name, b] of Object.entries(files)) {
    const f = rd.byPath.get(rel(name));
    if (!f || !needsLoad(f)) continue;
    settle(f, b);
    save.push([fileKey(repo, f.path), b]);
  }
  IDB.putMany(save, 'files').catch(() => {});
  return true;
}
/* load the texts of a list of files; returns the ones that turned out to be text. A file that fails to download
   is left out this time and tried again by the next call. onProg(text): what is being downloaded, such as
   "files 3/40" or "ZIP 2.5 MB" */
export async function ensureTexts(list, onProg, isStale) {
  for (const f of list)
    if (f.bytes && needsLoad(f)) loadFile(f); /* a ZIP's files: decoded at once, nothing to download */
  let todo = list.filter(needsLoad);
  if (zipHost !== false && R && R.kind === 'gh' && todo.length >= ZIP_MIN) {
    /* files kept on the device from earlier visits first, in one read, so they do not count as missing */
    const repo = R,
      rd = RD;
    try {
      for (const [k, b] of await IDB.scan(fileKey(repo, ''), 'files')) {
        const f = rd.byPath.get(k.slice(fileKey(repo, '').length));
        if (f && needsLoad(f)) settle(f, b);
      }
    } catch (e) {}
    todo = list.filter(needsLoad);
    if (todo.length >= ZIP_MIN) {
      await loadZip(repo, rd, onProg);
      todo = list.filter(needsLoad);
    }
  }
  let done = 0,
    k = 0;
  const worker = async () => {
    while (k < todo.length) {
      if (isStale && isStale()) return;
      const f = todo[k++];
      try {
        await loadFile(f);
      } catch (e) {}
      done++;
      onProg && onProg(`files ${done}/${todo.length}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, todo.length) }, worker));
  return list.filter(f => f.kind === 't' && f.text != null);
}
export async function importGitHub(full, branch, targetId) {
  const st = $('#impst');
  const say = t => {
    if (st) st.textContent = t;
  };
  try {
    const tgt = targetId && REPOS.find(r => r.id === targetId);
    /* a GitHub entry's id and address name its repository, so Update cannot turn it into another one */
    if (tgt && tgt.kind === 'gh' && full.toLowerCase() !== tgt.full.toLowerCase())
      throw Error(`This entry is ${tgt.full}. Add ${full} as a new repository instead.`);
    say('Contacting GitHub…');
    const g = await ghResolve(full, branch);
    say('Reading the file list…');
    const tree = await ghTree(g.full, g.sha);
    /* an entry on the branch asked for: a GitHub entry pinned to it, or following the default branch when none was
       asked for (another branch, or following instead of pinned, is an entry of its own); a ZIP on that branch */
    const onBranch = r =>
      r.kind === 'gh' ? pinnedBranch(r) === (branch ? g.branch : '') : !branch || (r.branch || '') === g.branch;
    const old =
      tgt && (tgt.kind !== 'gh' || onBranch(tgt))
        ? tgt
        : REPOS.find(r => r.full && r.full.toLowerCase() === g.full.toLowerCase() && onBranch(r));
    const id = old ? old.id : freeId(g.full.toLowerCase() + (branch ? '#' + g.branch : ''));
    if (old && old.kind === 'gh' && old.sha && old.sha !== g.sha) purgeFiles(old);
    if (old && old.kind !== 'gh') {
      mem.delete(old.id);
      try {
        await IDB.del(old.id);
      } catch (e) {}
    }
    const meta = {
      id,
      kind: 'gh',
      full: g.full,
      branch: g.branch,
      pinned: !!branch,
      priv: g.priv,
      sha: g.sha,
      name: g.full + (branch ? ' @' + g.branch : ''),
      size: tree.files.reduce((a, x) => a + x[1], 0),
      at: Date.now(),
      n: tree.files.length,
      truncated: tree.truncated,
    };
    IDB.put(id, tree, 'trees').catch(() => {});
    addRepo(meta, treeEntries(tree.files));
    toast(
      old && old.sha === g.sha
        ? 'Already up to date'
        : tree.truncated
          ? 'Opened (GitHub returned a partial file list for this large repository)'
          : 'Opened from GitHub',
    );
  } catch (e) {
    say(e.message);
    if (!st) toast(e.message);
  }
}
/* forget r's downloaded files, unless another entry is the same repository at the same commit and shares them */
const purgeFiles = r => {
  if (REPOS.some(o => o.id !== r.id && o.kind === 'gh' && o.full === r.full && o.sha === r.sha)) return;
  IDB.delPrefix(fileKey(r, ''), 'files').catch(() => {});
};
/* open a library entry for the address shown. signal: aborts when the next view starts; after that nothing more
   happens, so a slow open cannot replace or leave what is shown by then */
export async function openRepo(id, signal) {
  const meta = REPOS.find(r => r.id === id),
    wanted = () => !signal.aborted;
  main.innerHTML = '<p class="note">Opening…</p>';
  let entries;
  if (meta.kind === 'gh') {
    let tree = null;
    try {
      tree = await IDB.get(id, 'trees');
    } catch (e) {}
    if (!tree || tree.sha !== meta.sha) {
      try {
        tree = await ghTree(meta.full, meta.sha);
        IDB.put(id, tree, 'trees').catch(() => {});
      } catch (e) {
        if (wanted()) toLib(e.message);
        return;
      }
    }
    entries = treeEntries(tree.files);
  } else {
    let buf = mem.get(id);
    if (!buf)
      try {
        buf = await IDB.get(id);
      } catch (e) {}
    if (!buf && !meta.missing) {
      meta.missing = 1;
      saveRepos();
    } else if (buf && meta.missing) {
      delete meta.missing;
      saveRepos();
    }
    if (!wanted()) return;
    if (!buf) {
      toLib(
        `The files of “${meta.name}” are not saved on this device${meta.saveErr ? ' (' + meta.saveErr + ')' : ''}. Tap Update and choose its ZIP again.`,
      );
      return;
    }
    try {
      entries = zipEntries(fflate.unzipSync(buf)).entries;
    } catch (e) {
      toLib(`Could not open the ZIP of “${meta.name}” (${e.message}). Tap Update and choose its ZIP again.`);
      return;
    }
  }
  if (!wanted()) return;
  build(meta, entries);
  route();
}
export async function removeRepo(id) {
  if (!confirmDel(id)) return;
  const rr = REPOS.find(r => r.id === id);
  mem.delete(id);
  try {
    await IDB.del(id);
  } catch (e) {}
  if (rr && rr.kind === 'gh') {
    try {
      await IDB.del(id, 'trees');
    } catch (e) {}
    purgeFiles(rr);
  }
  setRepos(REPOS.filter(r => r.id !== id));
  if (R && R.id === id) setRepo(null);
  if (location.hash === '#lib' || !R) toLib();
}
const pend = new Set();
function confirmDel(id) {
  if (pend.has(id)) return true;
  pend.add(id);
  toast('Press again to delete');
  setTimeout(() => pend.delete(id), 3000);
  return false;
}

const BAD_FULL = 'Enter it as owner/repo or a GitHub URL.';
/* last: the repository and branch to fill in, by default the ones typed last */
const addFormHtml = (msg, last = LS.get('gv-own', { full: '', br: '' })) => `
  <p>Open a repository straight from GitHub. Files are downloaded as you open them and kept on this device. Private repositories need a GitHub token in Settings.</p>
  <div class="field"><label for="own">Repository</label><div class="two"><input id="own" class="txt" placeholder="owner/repo or GitHub URL" autocapitalize="off" spellcheck="false" value="${esc(last.full)}"><input id="br" class="txt" placeholder="Branch (default if empty)" autocapitalize="off" spellcheck="false" value="${esc(last.br)}"></div></div>
  <div class="acts"><button id="ghopen" class="btn pri">Open from GitHub</button></div>
  <details class="zipalt"><summary>Or import a ZIP</summary><p class="hint">Useful when GitHub's API limit is reached or for repositories elsewhere.</p>
  <div class="acts"><a id="dl" class="btn" target="_blank" rel="noopener">Download ZIP ↗</a><button id="pick" class="btn">Choose downloaded ZIP</button></div></details>
  <p id="impst" class="meta" role="status">${esc(msg || '')}</p>`;
function bindAddForm() {
  const own = $('#own'),
    br = $('#br'),
    dl = $('#dl');
  const upd = () => {
    const f = cleanFull(own.value),
      b = br.value.trim();
    LS.set('gv-own', { full: own.value.trim(), br: b });
    if (f) {
      dl.href = `https://github.com/${f}/archive/${b ? 'refs/heads/' + encPath(b) : 'HEAD'}.zip`;
      dl.removeAttribute('aria-disabled');
    } else {
      dl.removeAttribute('href');
      dl.setAttribute('aria-disabled', 'true');
    }
  };
  own.addEventListener('input', upd);
  br.addEventListener('input', upd);
  upd();
  $('#pick').addEventListener('click', () => $('#zf').click());
  $('#ghopen').addEventListener('click', () => {
    const f = cleanFull(own.value);
    if (!f) {
      $('#impst').textContent = BAD_FULL;
      return;
    }
    importGitHub(f, br.value.trim(), addTarget);
  });
  own.addEventListener('keydown', e => {
    if (e.key === 'Enter') $('#ghopen').click();
  });
}
let addTarget = null;
function sheet(kind, title, html) {
  $('#sk').textContent = kind;
  $('#stt').textContent = title;
  $('#addbody').innerHTML = html;
  $('#sfh').textContent = '';
  $('#sfx').innerHTML = '';
  openLayer($('#addsheet'), () => {
    $('#addbody').innerHTML = '';
    addTarget = null;
  });
}
export function openAdd(r = null) {
  addTarget = r ? r.id : null;
  if (!REPOS.length) {
    location.hash = 'lib';
    return;
  }
  sheet(
    r ? 'UPDATE' : 'ADD',
    r ? 'Update ' + r.name : 'Add a repository',
    addFormHtml('', { full: r?.full || '', br: r ? (r.kind === 'gh' ? pinnedBranch(r) : r.branch || '') : '' }),
  );
  bindAddForm();
  if (!r) {
    $('#own').focus();
    return;
  }
  /* a GitHub repository's files are downloaded through its link, so the link cannot change on its own */
  if (r.kind === 'gh') {
    $('#own').readOnly = true;
    $('#sfh').textContent = 'Another branch opens as a separate entry.';
    return;
  }
  $('#sfh').textContent = 'Save GitHub info only keeps the current files. Clear the repository field to unlink.';
  $('#sfx').innerHTML = '<button id="asave" class="btn">Save GitHub info only</button>';
  $('#asave').addEventListener('click', () => {
    const v = $('#own').value.trim(),
      f = cleanFull(v);
    if (v && !f) {
      $('#impst').textContent = BAD_FULL;
      return;
    }
    r.full = f;
    r.branch = $('#br').value.trim();
    if (f) r.name = f;
    saveRepos();
    closeAdd();
    toast(f ? 'GitHub info saved: ' + f + (r.branch ? ' @' + r.branch : '') : 'Unlinked from GitHub');
    route();
  });
}
export function openSettings(msg) {
  addTarget = null;
  const row = (id, sec, label, ph, help) =>
    `<div class="field"><label for="${id}">${label}</label><input id="${id}" class="txt" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${ph}"><label class="chk"><input type="checkbox" id="${id}r"${SECRETS.remembered(sec) || !SECRETS.get(sec) ? ' checked' : ''}> Remember on this device</label><p class="hint">${help}</p></div>`;
  sheet(
    'SET',
    'Settings',
    `${msg ? `<p class="meta">${esc(msg)}</p>` : ''}
  ${row('skey', 'anthropic', 'Anthropic API key (for translation)', 'sk-ant-…', 'Create one at console.anthropic.com → API keys. A key just for this app with a spending limit is safest. It is sent only to api.anthropic.com from this browser; usage is billed to that key.')}
  ${row('gkey', 'github', 'GitHub token (optional)', 'github_pat_…', 'A fine-grained token with read-only “Contents” access. Needed for private repositories and raises the API limit from 60 to 5,000 requests an hour. Sent only to api.github.com, and to this app’s own server where it downloads a private repository as one ZIP (Cloudflare hosting).')}
  <div class="acts"><button id="ssave" class="btn pri">Save</button><button id="sclr" class="btn">Remove both</button></div>`,
  );
  /* set the saved keys as properties, never as value="…" attributes, so no CSS selector can match them */
  $('#skey').value = SECRETS.get('anthropic');
  $('#gkey').value = SECRETS.get('github');
  $('#ssave').onclick = () => {
    SECRETS.set('anthropic', $('#skey').value.trim(), $('#skeyr').checked);
    SECRETS.set('github', $('#gkey').value.trim(), $('#gkeyr').checked);
    closeAdd();
    toast('Settings saved');
  };
  $('#sclr').onclick = () => {
    SECRETS.set('anthropic', '');
    SECRETS.set('github', '');
    closeAdd();
    toast('Keys removed from this device');
  };
  (SECRETS.get('anthropic') ? $('#gkey') : $('#skey')).focus();
}
const closeAdd = () => closeLayer($('#addsheet'));
export function showLibrary(msg) {
  libView();
  if (!R) $('#tree').innerHTML = '';
  if (!REPOS.length) {
    main.innerHTML = `<section class="card"><h1>Welcome to Repo Viewer</h1>${addFormHtml(msg)}<div class="acts"><button id="setbtn" class="btn" data-act="settings">Settings</button></div></section>${diagHtml}${buildLine()}`;
    bindAddForm();
    paintDiag();
    paintBuild();
    return;
  }
  main.innerHTML = `<section class="card"><h1>Library</h1><div class="meta">${REPOS.length} repositor${REPOS.length === 1 ? 'y' : 'ies'} saved on this device<span id="stor"></span></div></section>
  <ul class="list lib">${[...REPOS]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
    .map(
      r =>
        `<li><a href="${esc(rH(r))}">${ic('i-dir', 'dirc')}<span class="nm"><b>${esc(r.name)}</b><small>${r.kind === 'gh' ? 'GitHub · ' : 'ZIP · '}${r.missing || r.volatile ? `<span class="warn">${r.missing ? 'files not saved on this device — Update to re-import' : 'not saved on this device' + (r.saveErr ? ' (' + esc(r.saveErr) + ')' : '')}</span> · ` : ''}${r.full ? 'github.com/' + esc(r.full) + (r.branch ? ' @' + esc(r.branch) : '') + ' · ' : 'not linked to GitHub · '}${r.sha ? esc(r.sha.slice(0, 7)) + ' · ' : ''}${r.n ? r.n.toLocaleString() + ' files · ' : ''}${fmt(r.size)} · ${esc(new Date(r.at).toLocaleDateString('en-US'))}</small></span></a><button data-act="update" data-id="${esc(r.id)}">Update</button><button data-act="remove" data-id="${esc(r.id)}">Delete</button></li>`,
    )
    .join('')}</ul>
  <div class="acts"><button id="addbtn" class="btn pri" data-act="add">+ Add repository</button><button id="setbtn" class="btn" data-act="settings">Settings</button></div>${msg ? `<p class="meta">${esc(msg)}</p>` : ''}${diagHtml}${buildLine()}`;
  paintDiag();
  paintBuild();
  navigator.storage
    ?.estimate?.()
    .then(e => {
      const el = $('#stor');
      if (el && e && e.quota) el.textContent = ` · storage ${fmt(e.usage || 0)} used of ${fmt(e.quota)}`;
    })
    .catch(() => {});
}
$('#zf').addEventListener('change', e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) importZip(f);
});
addEventListener('dragover', e => {
  if ([...e.dataTransfer.types].includes('Files')) {
    e.preventDefault();
    body.classList.add('drag');
  }
});
addEventListener('dragleave', e => {
  if (!e.relatedTarget) body.classList.remove('drag');
});
addEventListener('drop', e => {
  e.preventDefault();
  body.classList.remove('drag');
  const f = e.dataTransfer.files[0];
  if (f) importZip(f);
});
