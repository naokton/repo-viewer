// Repo Viewer: The library, the open repository and what is shown; addresses; Back/Forward history.
import { LS, body, decUri, encPath, extOf, parent } from './core.js';
import { MIME } from './types.js';
/* other modules read these through live imports and change them only through the functions below */
export let REPOS = LS.get('gv-repos', []),
  R = null,
  RD = repoData(),
  cur = null,
  curDir = null;
export let NAV = { s: [], i: -1 };
/* everything derived from the open repository; setRepo() replaces it as a whole */
function repoData() {
  return {
    files: [],
    byPath: new Map(),
    dirs: [],
    dirIdx: new Map(),
    blobs: new Map(),
    open: new Set(['']),
    index: null,
  };
}
/* open a repository (or none): fresh derived data, no file shown, empty Back/Forward history; the body's
   "norepo" class hides the file tree column while none is open */
export function setRepo(meta) {
  RD.blobs.forEach(u => URL.revokeObjectURL(u));
  body.classList.toggle('norepo', !meta);
  R = meta;
  RD = repoData();
  cur = curDir = null;
  NAV = { s: [], i: -1 };
}
/* what is shown: a file, or a folder path, or neither (the library) */
export function setView(file, dir) {
  cur = file;
  curDir = dir;
}
export function setRepos(list) {
  REPOS = list;
  saveRepos();
}
export const gh = (p, dir) =>
  R && R.full ? `https://github.com/${R.full}/${dir ? 'tree' : 'blob'}/${R.sha || 'HEAD'}/${encPath(p)}` : '';
/* a link to the file or folder on GitHub, or nothing when the repository is not linked to GitHub */
export const ghLink = (p, label, dir) =>
  R && R.full ? `<a href="${gh(p, dir)}" target="_blank" rel="noopener">${label} ↗</a>` : '';
/* hashes name the source, the repository and the path: #gh/<owner>/<repo>[@<branch>]/<path> or #zip/<name>/<path>;
   folders end with "/", so every page has its own address */
const encP = p => encPath(p).replace(/%40/g, '@');
const rKey = r => (r.kind === 'gh' ? r.id.replace('#', '@') : r.id),
  rSrc = r => (r.kind === 'gh' ? 'gh' : 'zip');
export const rH = (r, p = '', dir = true) =>
  '#' + rSrc(r) + '/' + encP(rKey(r) + (p ? '/' + p : '')) + (dir ? '/' : '');
/* a file's address, ending in ":<line>" to point at a line (a ":" in a name is always encoded) */
export const fH = (f, line) => (f.h ||= rH(R, f.path, false)) + (line ? ':' + line : ''),
  dH = p => rH(R, p);
/* a hash names a repository already in the library ({r, p, line}), or a source and an unknown name ({src, s}) */
export function parseHash(h) {
  const m = /^(gh|zip)\/(.+?)(?::(\d+))?$/.exec(h || '');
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
  return r ? { r, p: s.slice(n + 1).replace(/\/+$/, ''), line: +m[3] || 0 } : { src: m[1], s };
}
export const saveRepos = () => LS.set('gv-repos', REPOS);
/* the branch a GitHub repository stays on, or '' when it follows the default branch. Entries saved before
   "pinned" existed are pinned when their id names the branch ("owner/repo#branch") */
export const pinnedBranch = r => (r.kind === 'gh' && (r.pinned ?? r.id.includes('#')) ? r.branch : '');
export function navPush(p, line) {
  const t = NAV.s[NAV.i];
  if (t && t.p === p && t.line === line) return;
  NAV.s = NAV.s.slice(0, NAV.i + 1);
  NAV.s.push({ p, line });
  if (NAV.s.length > 100) NAV.s.shift();
  NAV.i = NAV.s.length - 1;
}
export function navSaveY() {
  const e = NAV.s[NAV.i];
  if (e && cur && e.p === cur.path) e.y = scrollY;
}
export const navMove = j => (NAV.i = j);
export const navTarget = d => (cur ? NAV.i + d : d < 0 ? NAV.i : NAV.i + 1);
export function ensureDir(p) {
  if (RD.dirIdx.has(p)) return RD.dirIdx.get(p);
  const i = RD.dirs.length;
  RD.dirs.push({ i, path: p, name: p.split('/').pop(), dirs: [], files: [] });
  RD.dirIdx.set(p, i);
  if (p !== '') RD.dirs[ensureDir(parent(p))].dirs.push(i);
  return i;
}
export function blobUrl(f) {
  if (!RD.blobs.has(f.path))
    RD.blobs.set(
      f.path,
      URL.createObjectURL(new Blob([f.bytes], { type: MIME[extOf(f.name)] || 'application/octet-stream' })),
    );
  return RD.blobs.get(f.path);
}
