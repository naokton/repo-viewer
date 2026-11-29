// Repo Viewer: Routing: the address decides what is shown.
import { closeLayers } from './layers.js';
import { $, body, cleanFull, copy, esc, main, toast } from './core.js';
import {
  NAV,
  R,
  RD,
  REPOS,
  dH,
  fH,
  navMove,
  navSaveY,
  navTarget,
  parseHash,
  pinnedBranch,
  rH,
  setView,
} from './state.js';
import { importGitHub, openAdd, openRepo, openSettings, removeRepo, showLibrary } from './repos.js';
import { renderTree, showDir } from './views.js';
import { clearOL } from './code.js';
import { showFile } from './file.js';
import { diagText } from './diag.js';
/* o: { y: restore this scroll position, push: false when moving through Back/Forward, which saved the position
   and must not add a history entry, msg: a message for the library }. A file's line to highlight comes from the
   address. */
export function route(o = {}) {
  if (o.push !== false) navSaveY();
  const signal = beginView(),
    h = location.hash.slice(1),
    L = parseHash(h);
  if (!L || !L.r) {
    if (L && showGhOffer(L)) return;
    showLibrary(o.msg || (!h || h === 'lib' || h === 'add' ? '' : 'That address is not a repository in your library.'));
    if (h === 'add') {
      history.replaceState(null, '', '#lib');
      openAdd();
    }
  } else if (!R || R.id !== L.r.id) {
    openRepo(L.r.id, signal);
    return;
  } else {
    const f = RD.byPath.get(L.p),
      d = f ? '' : RD.dirIdx.has(L.p) ? L.p : '',
      c = f ? fH(f, L.line) : dH(d);
    if (location.hash !== c)
      history.replaceState(null, '', c); /* one canonical address per page: right prefix, case and slash */
    f ? showFile(f, signal, { ...o, line: L.line }) : showDir(RD.dirs[RD.dirIdx.get(d)], signal);
  }
}
let view = new AbortController();
/* end the view on screen (its downloads, translation, outline and popup) and start the next one;
   async work of a view checks its signal instead of comparing what is shown */
function beginView() {
  view.abort();
  view = new AbortController();
  closeLayers();
  clearOL();
  body.classList.remove('nav', 'lib');
  $('#tb').disabled = $('#sb').disabled = false;
  window.scrollTo(0, 0); /* a file then scrolls to its line, or Back/Forward to the saved position */
  return view.signal;
}
/* go to an address; the one already shown is drawn again, to show its line or its top again */
export function goTo(h) {
  if (location.hash === h) route();
  else location.hash = h;
}
/* a GitHub address for a repository that is not in the library: offer to open it from GitHub */
function showGhOffer(L) {
  if (L.src !== 'gh') return false;
  /* "<repo>@<branch>": a repository name has no "@", a branch may */
  const [own, rb = ''] = L.segs,
    at = rb.indexOf('@'),
    repo = at < 0 ? rb : rb.slice(0, at),
    br = at < 0 ? '' : rb.slice(at + 1),
    full = cleanFull(own + '/' + repo);
  if (!full) return false;
  libView();
  main.innerHTML = `<section class="card"><h1>Open from GitHub</h1><p><b>${esc(full)}</b>${br ? ' @ ' + esc(br) : ''} is not in your library yet. Files are downloaded as you open them and kept on this device.</p>
  <div class="acts"><button id="ghgo" class="btn pri" data-act="ghopen" data-full="${esc(full)}" data-br="${esc(br)}">Open from GitHub</button><a class="btn" href="#lib">Library</a></div><p id="impst" class="meta" role="status"></p></section>`;
  return true;
}
addEventListener('hashchange', () => route());
/* buttons in the main view carry data-act="<name>"; one listener runs ACTIONS[name](button), so redraws need no rebinding */
const ACTIONS = {
  settings: () => openSettings(),
  add: () => openAdd(),
  edit: () => openAdd(R),
  update: b => {
    const r = REPOS.find(x => x.id === b.dataset.id);
    if (!r) return;
    if (r.kind === 'gh') {
      toast('Checking GitHub…');
      importGitHub(r.full, pinnedBranch(r), r.id);
    } else openAdd(r);
  },
  remove: b => removeRepo(b.dataset.id),
  ghopen: b => importGitHub(b.dataset.full, b.dataset.br, null),
  diagcopy: async b => {
    const pre = b.closest('.diag').querySelector('pre');
    copy(pre.textContent || (await diagText()), 'Diagnostics copied');
  },
  diagpersist: async b => {
    let r;
    try {
      r = await navigator.storage.persist();
    } catch (e) {
      r = 'error: ' + e.name;
    }
    toast('persist() → ' + r);
    b.closest('.diag').querySelector('pre').textContent = await diagText();
  },
};
main.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && main.contains(b) && !b.closest('.md')) ACTIONS[b.dataset.act]?.(b);
});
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
  } else body.classList.toggle('nav');
});
$('#scrim').addEventListener('click', () => body.classList.remove('nav'));
/* after importing, show the repository, keeping the address if it already points into it */
export const enter = m => {
  if (parseHash(location.hash.slice(1))?.r !== m) history.replaceState(null, '', rH(m));
  route();
};
/* back to the library, optionally with a message */
export function toLib(msg) {
  history.replaceState(null, '', '#lib');
  route({ msg });
}
export const libView = () => {
  setView(null, null);
  body.classList.add('lib', 'prose');
  setCrumbs(null);
  $('#tb').disabled = $('#sb').disabled = true;
};
export function setCrumbs(path, isFile) {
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
export function navPaint() {
  const ok = d => {
    const j = navTarget(d);
    return !!R && j >= 0 && j < NAV.s.length && RD.byPath.has(NAV.s[j].p);
  };
  $('#nb').disabled = !ok(-1);
  $('#nf').disabled = !ok(1);
}
export function navGo(d) {
  const j = navTarget(d),
    e = NAV.s[j],
    f = e && RD.byPath.get(e.p);
  if (!f) return;
  navSaveY();
  navMove(j);
  history.replaceState(null, '', fH(f, e.line));
  route({ y: e.y ?? null, push: false });
}
