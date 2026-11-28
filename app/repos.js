// Repo Viewer: Repositories: ZIP and GitHub import, open, remove, add sheet, settings.
/* ---------- repos: import, store, open ---------- */
const BIN_EXT =
  /^(zip|gz|tgz|bz2|xz|7z|rar|jar|war|class|exe|dll|so|dylib|a|o|obj|bin|dat|pdf|woff2?|ttf|otf|eot|mp3|mp4|m4a|mov|avi|webm|wav|flac|ogg|psd|ai|sketch|fig|xcf|blend|pyc|wasm|db|sqlite|ico|icns|heic)$/;
function build(meta, files, remote) {
  RD.blobs.forEach(u => URL.revokeObjectURL(u));
  R = meta;
  RD = repoData();
  cur = null;
  NAV = { s: [], i: -1, move: false };
  const dec = new TextDecoder('utf-8');
  if (remote) {
    RD.files = files
      .slice()
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([path, size], i) => {
        const name = path.split('/').pop(),
          ext = extOf(name);
        const kind = MIME[ext] && ext !== 'ico' ? 'i' : BIN_EXT.test(ext) || size > 1048576 ? 'b' : 't';
        return { i, path, name, size, kind, text: null, bytes: null, remote: true };
      });
  } else {
    const keys = Object.keys(files)
        .filter(p => !p.endsWith('/'))
        .sort(),
      top = commonTop(keys);
    RD.files = keys.map((p, i) => {
      const b = files[p],
        path = top ? p.slice(top.length + 1) : p,
        name = path.split('/').pop(),
        ext = extOf(name);
      let kind = 'b',
        text = null;
      if (MIME[ext]) kind = 'i';
      else if (!b.subarray(0, 8000).includes(0)) (kind = 't'), (text = dec.decode(b));
      return { i, path, name, size: b.length, kind, text, bytes: kind === 'i' ? b : null };
    });
  }
  RD.byPath = new Map(RD.files.map(f => [f.path, f]));
  ensureDir('');
  for (const f of RD.files) RD.dirs[ensureDir(parent(f.path))].files.push(f.i);
  for (const d of RD.dirs) {
    d.dirs.sort((a, b) => RD.dirs[a].name.localeCompare(RD.dirs[b].name));
    d.files.sort((a, b) => RD.files[a].name.localeCompare(RD.files[b].name));
  }
  body.classList.remove('norepo');
  meta.opened = Date.now();
  LS.set('gv-repos', REPOS);
}
async function importZip(file) {
  const st = $('#impst');
  if (st) st.textContent = 'Unpacking…';
  try {
    const buf = new Uint8Array(await file.arrayBuffer()),
      files = fflate.unzipSync(buf),
      keys = Object.keys(files);
    if (!keys.length) throw Error('the ZIP is empty');
    const tgt = addTarget && REPOS.find(r => r.id === addTarget),
      top = commonTop(keys),
      full = cleanFull($('#own')?.value) || (tgt ? tgt.full : '');
    const same = !tgt && full && REPOS.find(r => r.full && r.full.toLowerCase() === full.toLowerCase()),
      old = tgt || same,
      id = old ? old.id : (full || top || file.name).toLowerCase(),
      branch = ($('#br')?.value || '').trim() || (old && old.branch) || '';
    const meta = {
      id,
      full,
      branch,
      sha: zipSha(buf),
      name: full || (old && old.name) || top || file.name.replace(/\.zip$/i, ''),
      size: buf.length,
      at: Date.now(),
      n: keys.filter(k => !k.endsWith('/')).length,
    };
    memPut(id, buf);
    try {
      navigator.storage?.persist?.();
    } catch (e) {}
    try {
      await IDB.put(id, buf);
      if (!(await IDB.has(id))) throw Error('not written');
    } catch (e) {
      meta.volatile = 1;
      meta.saveErr = (e && (e.name && e.name !== 'Error' ? e.name : e.message)) || 'unknown error';
    }
    REPOS = [meta, ...REPOS.filter(r => r.id !== id)];
    LS.set('gv-repos', REPOS);
    closeAdd();
    build(meta, files);
    enter(meta);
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
async function ghApi(path) {
  let r;
  try {
    r = await fetch('https://api.github.com' + path, { headers: ghHeaders(), cache: 'no-store' });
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
  return r.json();
}
async function ghResolve(full, branch) {
  const info = await ghApi(`/repos/${full}`),
    br = branch || info.default_branch,
    c = await ghApi(`/repos/${info.full_name}/commits/${encodeURIComponent(br)}`);
  return { full: info.full_name, branch: br, sha: c.sha, priv: !!info.private };
}
async function ghTree(full, sha) {
  const t = await ghApi(`/repos/${full}/git/trees/${sha}?recursive=1`);
  return {
    sha,
    files: t.tree.filter(x => x.type === 'blob').map(x => [x.path, x.size || 0]),
    truncated: !!t.truncated,
  };
}
const fileKey = f => `${R.full}@${R.sha}:${f.path}`;
const needsLoad = f => f && f.remote && ((f.kind === 't' && f.text == null) || (f.kind === 'i' && !f.bytes));
const loading = new Map();
function loadFile(f) {
  if (!needsLoad(f)) return Promise.resolve();
  const key = fileKey(f);
  if (loading.has(key)) return loading.get(key);
  const repo = R;
  const p = (async () => {
    let b = null;
    try {
      b = await IDB.get(key, 'files');
    } catch (e) {}
    if (!b) {
      const tok = SECRETS.get('github');
      let r;
      if (tok || repo.priv)
        r = await fetch(
          `https://api.github.com/repos/${repo.full}/contents/${f.path.split('/').map(encodeURIComponent).join('/')}?ref=${repo.sha}`,
          { headers: { ...ghHeaders(), Accept: 'application/vnd.github.raw' } },
        );
      else
        r = await fetch(
          `https://raw.githubusercontent.com/${repo.full}/${repo.sha}/${f.path.split('/').map(encodeURIComponent).join('/')}`,
        );
      if (!r.ok) throw Error('HTTP ' + r.status);
      b = new Uint8Array(await r.arrayBuffer());
      try {
        await IDB.put(key, b, 'files');
      } catch (e) {}
    }
    if (f.kind === 'i') f.bytes = b;
    else if (b.subarray(0, 8000).includes(0)) f.kind = 'b';
    else f.text = new TextDecoder('utf-8').decode(b);
  })();
  loading.set(key, p);
  p.finally(() => loading.delete(key));
  return p;
}
async function ensureTexts(list, onProg, isStale) {
  const todo = list.filter(needsLoad);
  let done = 0,
    k = 0;
  if (!todo.length) return;
  const worker = async () => {
    while (k < todo.length) {
      if (isStale && isStale()) return;
      const f = todo[k++];
      try {
        await loadFile(f);
      } catch (e) {
        f.kind = 'b';
      }
      done++;
      onProg && onProg(done, todo.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, todo.length) }, worker));
}
async function importGitHub(full, branch, targetId) {
  const st = $('#impst');
  const say = t => {
    if (st) st.textContent = t;
  };
  try {
    say('Contacting GitHub…');
    const g = await ghResolve(full, branch);
    say('Reading the file list…');
    const tree = await ghTree(g.full, g.sha);
    const old =
      REPOS.find(r => r.id === targetId) ||
      REPOS.find(
        r =>
          r.full &&
          r.full.toLowerCase() === g.full.toLowerCase() &&
          (r.branch || '') === (branch ? g.branch : r.branch || ''),
      );
    const id = old ? old.id : g.full.toLowerCase() + (branch ? '#' + g.branch : '');
    if (old && old.kind === 'gh' && old.sha && old.sha !== g.sha) purgeFiles(old);
    if (old && old.kind !== 'gh') {
      try {
        await IDB.del(old.id);
      } catch (e) {}
    }
    const meta = {
      id,
      kind: 'gh',
      full: g.full,
      branch: g.branch,
      priv: g.priv,
      sha: g.sha,
      name: g.full + (branch ? ' @' + g.branch : ''),
      size: tree.files.reduce((a, x) => a + x[1], 0),
      at: Date.now(),
      n: tree.files.length,
      truncated: tree.truncated,
    };
    try {
      await IDB.put(id, tree, 'trees');
    } catch (e) {}
    try {
      navigator.storage?.persist?.();
    } catch (e) {}
    REPOS = [meta, ...REPOS.filter(r => r.id !== id)];
    LS.set('gv-repos', REPOS);
    closeAdd();
    build(meta, tree.files, true);
    enter(meta);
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
async function purgeFiles(r) {
  try {
    const d = await IDB.open();
    const t = d.transaction('files', 'readwrite'),
      pre = `${r.full}@${r.sha}:`;
    t.objectStore('files').delete(IDBKeyRange.bound(pre, pre + '￿'));
  } catch (e) {}
}
async function openRepo(id) {
  const meta = REPOS.find(r => r.id === id);
  main.innerHTML = '<p class="note">Opening…</p>';
  if (meta.kind === 'gh') {
    let tree = null;
    try {
      tree = await IDB.get(id, 'trees');
    } catch (e) {}
    if (!tree || tree.sha !== meta.sha) {
      try {
        tree = await ghTree(meta.full, meta.sha);
        try {
          await IDB.put(id, tree, 'trees');
        } catch (e) {}
      } catch (e) {
        history.replaceState(null, '', '#lib');
        route();
        showLibrary(e.message);
        return;
      }
    }
    build(meta, tree.files, true);
    route();
    return;
  }
  let buf = mem.get(id);
  if (!buf)
    try {
      buf = await IDB.get(id);
    } catch (e) {}
  if (!buf) {
    meta.missing = 1;
    LS.set('gv-repos', REPOS);
    history.replaceState(null, '', '#lib');
    route();
    showLibrary(
      `The files of “${meta.name}” are not saved on this device${meta.saveErr ? ' (' + meta.saveErr + ')' : ''}. Tap Update and choose its ZIP again.`,
    );
    return;
  }
  if (meta.missing) {
    delete meta.missing;
    LS.set('gv-repos', REPOS);
  }
  memPut(id, buf);
  build(meta, fflate.unzipSync(buf));
  route();
}
async function removeRepo(id) {
  if (!confirmDel(id)) return;
  const rr = REPOS.find(r => r.id === id);
  try {
    await IDB.del(id);
  } catch (e) {}
  if (rr && rr.kind === 'gh') {
    try {
      await IDB.del(id, 'trees');
    } catch (e) {}
    purgeFiles(rr);
  }
  REPOS = REPOS.filter(r => r.id !== id);
  LS.set('gv-repos', REPOS);
  if (R && R.id === id) {
    R = null;
    body.classList.add('norepo');
  }
  if (location.hash === '#lib' || !R) {
    history.replaceState(null, '', '#lib');
    route();
  }
}
const pend = new Set();
function confirmDel(id) {
  if (pend.has(id)) return true;
  pend.add(id);
  toast('Press again to delete');
  setTimeout(() => pend.delete(id), 3000);
  return false;
}

const addFormHtml = msg => {
  const last = LS.get('gv-own', { full: '', br: '' });
  return `
  <p>Open a repository straight from GitHub. Files are downloaded as you open them and kept on this device. Private repositories need a GitHub token in Settings.</p>
  <div class="field"><label for="own">Repository</label><div class="two"><input id="own" class="txt" placeholder="owner/repo or GitHub URL" autocapitalize="off" spellcheck="false" value="${esc(last.full)}"><input id="br" class="txt" placeholder="Branch (default if empty)" autocapitalize="off" spellcheck="false" value="${esc(last.br)}"></div></div>
  <div class="acts"><button id="ghopen" class="btn pri">Open from GitHub</button></div>
  <details class="zipalt"><summary>Or import a ZIP</summary><p class="hint">Useful when GitHub's API limit is reached or for repositories elsewhere.</p>
  <div class="acts"><a id="dl" class="btn" target="_blank" rel="noopener">Download ZIP ↗</a><button id="pick" class="btn">Choose downloaded ZIP</button></div></details>
  <p id="impst" class="meta" role="status">${esc(msg || '')}</p>`;
};
function bindAddForm() {
  const own = $('#own'),
    br = $('#br'),
    dl = $('#dl');
  const upd = () => {
    const f = cleanFull(own.value),
      b = br.value.trim();
    LS.set('gv-own', { full: own.value.trim(), br: b });
    if (f) {
      dl.href = `https://github.com/${f}/archive/${b ? 'refs/heads/' + b.split('/').map(encodeURIComponent).join('/') : 'HEAD'}.zip`;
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
      $('#impst').textContent = 'Enter it as owner/repo or a GitHub URL.';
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
  $('#addsheet').hidden = false;
}
function openAdd(r = null) {
  addTarget = r ? r.id : null;
  LS.set('gv-own', { full: (r && r.full) || '', br: (r && r.branch) || '' });
  if (!REPOS.length) {
    location.hash = 'lib';
    return;
  }
  sheet(r ? 'UPDATE' : 'ADD', r ? 'Update ' + r.name : 'Add a repository', addFormHtml());
  bindAddForm();
  if (!r) {
    setTimeout(() => $('#own')?.focus(), 30);
    return;
  }
  $('#sfh').textContent = 'Save GitHub info only keeps the current files. Clear the repository field to unlink.';
  $('#sfx').innerHTML = '<button id="asave" class="btn">Save GitHub info only</button>';
  $('#asave').addEventListener('click', () => {
    const v = $('#own').value.trim(),
      f = cleanFull(v);
    if (v && !f) {
      $('#impst').textContent = 'Enter it as owner/repo or a GitHub URL.';
      return;
    }
    r.full = f;
    r.branch = $('#br').value.trim();
    if (f) r.name = f;
    LS.set('gv-repos', REPOS);
    closeAdd();
    toast(f ? 'GitHub info saved: ' + f + (r.branch ? ' @' + r.branch : '') : 'Unlinked from GitHub');
    route();
  });
}
function openSettings(msg) {
  addTarget = null;
  const row = (id, label, ph, help) =>
    `<div class="field"><label for="${id}">${label}</label><input id="${id}" class="txt" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${ph}" value="${esc(SECRETS.get(id === 'skey' ? 'anthropic' : 'github'))}"><label class="chk"><input type="checkbox" id="${id}r"${SECRETS.remembered(id === 'skey' ? 'anthropic' : 'github') || !SECRETS.get(id === 'skey' ? 'anthropic' : 'github') ? ' checked' : ''}> Remember on this device</label><p class="hint">${help}</p></div>`;
  sheet(
    'SET',
    'Settings',
    `${msg ? `<p class="meta">${esc(msg)}</p>` : ''}
  ${row('skey', 'Anthropic API key (for translation)', 'sk-ant-…', 'Create one at console.anthropic.com → API keys. A key just for this app with a spending limit is safest. It is sent only to api.anthropic.com from this browser; usage is billed to that key.')}
  ${row('gkey', 'GitHub token (optional)', 'github_pat_…', 'A fine-grained token with read-only “Contents” access. Needed for private repositories and raises the API limit from 60 to 5,000 requests an hour. Sent only to api.github.com.')}
  <div class="acts"><button id="ssave" class="btn pri">Save</button><button id="sclr" class="btn">Remove both</button></div><p id="sst" class="meta" role="status"></p>`,
  );
  $('#ssave').onclick = () => {
    SECRETS.set('anthropic', $('#skey').value.trim(), $('#skeyr').checked);
    SECRETS.set('github', $('#gkey').value.trim(), $('#gkeyr').checked);
    closeAdd();
    toast('Settings saved');
    if (cur && prefs.md === 'translate') route();
  };
  $('#sclr').onclick = () => {
    SECRETS.set('anthropic', '');
    SECRETS.set('github', '');
    closeAdd();
    toast('Keys removed from this device');
  };
  setTimeout(() => (SECRETS.get('anthropic') ? $('#gkey') : $('#skey')).focus(), 30);
}
const closeAdd = () => {
  $('#addsheet').hidden = true;
  $('#addbody').innerHTML = '';
  addTarget = null;
};
const diagHtml = `<details class="diag" id="diag"><summary>Storage diagnostics</summary><div class="acts"><button id="dcopy" class="btn">Copy</button><button id="dpersist" class="btn">Request persistent storage</button></div><pre></pre></details>`;
function showLibrary(msg) {
  libView();
  $('#tree').innerHTML = R ? $('#tree').innerHTML : '';
  if (!REPOS.length) {
    main.innerHTML = `<section class="card"><h1>Welcome to Repo Viewer</h1>${addFormHtml(msg)}<div class="acts"><button id="setbtn" class="btn">Settings</button></div></section>${diagHtml}${buildLine()}`;
    bindAddForm();
    paintDiag();
    $('#setbtn').addEventListener('click', () => openSettings());
    return;
  }
  main.innerHTML = `<section class="card"><h1>Library</h1><div class="meta">${REPOS.length} repositor${REPOS.length === 1 ? 'y' : 'ies'} saved on this device<span id="stor"></span></div></section>
  <ul class="list lib">${[...REPOS]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
    .map(
      r =>
        `<li><a href="${esc(rH(r))}">${ic('i-dir', 'dirc')}<span class="nm"><b>${esc(r.name)}</b><small>${r.kind === 'gh' ? 'GitHub · ' : 'ZIP · '}${r.missing || r.volatile ? `<span class="warn">${r.missing ? 'files not saved on this device — Update to re-import' : 'not saved on this device' + (r.saveErr ? ' (' + esc(r.saveErr) + ')' : '')}</span> · ` : ''}${r.full ? 'github.com/' + esc(r.full) + (r.branch ? ' @' + esc(r.branch) : '') + ' · ' : 'not linked to GitHub · '}${r.sha ? esc(r.sha.slice(0, 7)) + ' · ' : ''}${r.n ? r.n.toLocaleString() + ' files · ' : ''}${fmt(r.size)} · ${esc(new Date(r.at).toLocaleDateString('en-US'))}</small></span></a><button data-upd="${esc(r.id)}">Update</button><button data-del="${esc(r.id)}">Delete</button></li>`,
    )
    .join('')}</ul>
  <div class="acts"><button id="addbtn" class="btn pri">+ Add repository</button><button id="setbtn" class="btn">Settings</button></div>${msg ? `<p class="meta">${esc(msg)}</p>` : ''}${diagHtml}${buildLine()}`;
  paintDiag();
  $('#addbtn').addEventListener('click', () => openAdd());
  $('#setbtn').addEventListener('click', () => openSettings());
  navigator.storage
    ?.estimate?.()
    .then(e => {
      const el = $('#stor');
      if (el && e && e.quota) el.textContent = ` · storage ${fmt(e.usage || 0)} used of ${fmt(e.quota)}`;
    })
    .catch(() => {});
  main.querySelectorAll('[data-upd]').forEach(b =>
    b.addEventListener('click', () => {
      const r = REPOS.find(x => x.id === b.dataset.upd);
      if (!r) return;
      if (r.kind === 'gh') {
        toast('Checking GitHub…');
        importGitHub(r.full, r.id.includes('#') ? r.branch : '', r.id);
      } else openAdd(r);
    }),
  );
  main.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => removeRepo(b.dataset.del)));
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
