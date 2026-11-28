// Repo Viewer: Routing: the address decides what is shown.
function route() {
  navSaveY();
  closePop();
  body.classList.remove('nav');
  const h = location.hash.slice(1),
    keep = pendingLine,
    L = parseHash(h);
  body.classList.remove('lib');
  $('#tb').disabled = $('#sb').disabled = false;
  if (!L || !L.r) {
    if (L && showGhOffer(L)) return;
    showLibrary(!h || h === 'lib' || h === 'add' ? '' : 'That address is not a repository in your library.');
    if (h === 'add') {
      history.replaceState(null, '', '#lib');
      openAdd();
    }
  } else if (!R || R.id !== L.r.id) {
    openRepo(L.r.id);
    return;
  } else {
    const f = RD.byPath.get(L.p),
      d = f ? '' : RD.dirIdx.has(L.p) ? L.p : '',
      c = f ? fH(f) : dH(d);
    if (location.hash !== c)
      history.replaceState(null, '', c); /* one canonical address per page: right prefix, case and slash */
    f ? showFile(f) : showDir(RD.dirs[RD.dirIdx.get(d)]);
  }
  if (!keep) window.scrollTo(0, 0);
}
/* a GitHub address for a repository that is not in the library: offer to open it from GitHub */
function showGhOffer(L) {
  if (L.src !== 'gh') return false;
  const [own, rb = ''] = L.s.split('/'),
    [repo, br = ''] = rb.split('@'),
    full = cleanFull(own + '/' + repo);
  if (!full) return false;
  libView();
  main.innerHTML = `<section class="card"><h1>Open from GitHub</h1><p><b>${esc(full)}</b>${br ? ' @ ' + esc(br) : ''} is not in your library yet. Files are downloaded as you open them and kept on this device.</p>
  <div class="acts"><button id="ghgo" class="btn pri">Open from GitHub</button><a class="btn" href="#lib">Library</a></div><p id="impst" class="meta" role="status"></p></section>`;
  $('#ghgo').addEventListener('click', () => importGitHub(full, br, null));
  return true;
}
addEventListener('hashchange', route);
$('#tree').addEventListener('click', e => {
  const b = e.target.closest('button[data-d]');
  if (!b) return;
  const p = RD.dirs[+b.dataset.d].path;
  RD.open.has(p) ? RD.open.delete(p) : RD.open.add(p);
  renderTree();
});
$('#tb').addEventListener('click', () => {
  if (!R || body.classList.contains('lib')) return;
  if (matchMedia('(min-width:900px)').matches) {
    body.classList.toggle('noside');
    respread();
  } else body.classList.toggle('nav');
});
$('#scrim').addEventListener('click', () => body.classList.remove('nav'));
