// Repo Viewer: The library, the open repository and what is shown; addresses; Back/Forward history.
import { LS, body, cleanFull, decUri, encPath, extOf, parent } from './core.js';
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
   folders end with "/", so every page has its own address. A branch is a single segment ("feature/x" is
   "feature%2Fx"), so it cannot be confused with the path after it */
const keepAt = s => s.replace(/%40/g, '@'),
  encP = p => keepAt(encPath(p));
const rKey = r => {
    const i = r.kind === 'gh' ? r.id.indexOf('#') : -1;
    return i < 0 ? encP(r.id) : encP(r.id.slice(0, i)) + '@' + keepAt(encodeURIComponent(r.id.slice(i + 1)));
  },
  rSrc = r => (r.kind === 'gh' ? 'gh' : 'zip');
export const rH = (r, p = '', dir = true) =>
  '#' + rSrc(r) + '/' + rKey(r) + (p ? '/' + encP(p) : '') + (dir ? '/' : '');
/* a file's address, ending in ":<line>" to point at a line (a ":" in a name is always encoded) */
export const fH = (f, line) => (f.h ||= rH(R, f.path, false)) + (line ? ':' + line : ''),
  dH = p => rH(R, p);
/* an address's segments, each decoded on its own so that an encoded "/" stays inside its segment */
const segsOf = s => s.split('/').map(decUri);
/* a hash names a repository already in the library ({r, p, line}), or an unknown one: {src}, and for GitHub
   {full, branch} too ('' when the address names no valid repository).
   Repositories are matched ignoring case, the longest match winning */
export function parseHash(h) {
  const m = /^(gh|zip)\/(.+?)(?::(\d+))?$/.exec(h || '');
  if (!m) return null;
  const segs = segsOf(m[2]),
    lo = segs.map(x => x.toLowerCase());
  let r = null,
    n = 0;
  for (const x of REPOS) {
    const k = segsOf(rKey(x));
    if (k.length > n && k.length <= lo.length && k.every((y, i) => y.toLowerCase() === lo[i])) {
      r = x;
      n = k.length;
    }
  }
  if (r) return { r, p: segs.slice(n).join('/').replace(/\/+$/, ''), line: +m[3] || 0 };
  if (m[1] !== 'gh') return { src: m[1] };
  /* an unknown GitHub repository, read back from rKey's form "<owner>/<repo>[@<branch>]": a repository name has no
     "@", a branch may */
  const [own = '', rb = ''] = segs,
    at = rb.indexOf('@');
  return {
    src: 'gh',
    full: cleanFull(own + '/' + (at < 0 ? rb : rb.slice(0, at))),
    branch: at < 0 ? '' : rb.slice(at + 1),
  };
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
