// Repo Viewer: What a file is, from its name: image, binary or text, Markdown, highlight.js language.
import { extOf, isBinary, loadScript } from './core.js';
/* lookup tables have no prototype, so a file named "constructor" or "a.toString" finds nothing */
const table = o => Object.assign(Object.create(null), o);
export const MIME = table({
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
});
const BIN_EXT =
  /^(zip|gz|tgz|bz2|xz|7z|rar|jar|war|class|exe|dll|so|dylib|a|o|obj|bin|dat|pdf|woff2?|ttf|otf|eot|mp3|mp4|m4a|mov|avi|webm|wav|flac|ogg|psd|ai|sketch|fig|xcf|blend|pyc|wasm|db|sqlite|icns|heic)$/;
/* GitHub files larger than this are not downloaded */
const MAX_REMOTE = 1048576;
/* a GitHub file not shown only because of its size */
export const tooLarge = f => f.size > MAX_REMOTE && !BIN_EXT.test(extOf(f.name));
/* 'i' image, 'b' binary (not shown), 't' text. A ZIP's file is judged by its bytes; a GitHub file, before it is
   downloaded, by its extension and size (one that holds a NUL byte becomes 'b' once loaded) */
export function kindOf(name, size, bytes) {
  const e = extOf(name);
  if (MIME[e]) return 'i';
  if (bytes) return isBinary(bytes) ? 'b' : 't';
  return BIN_EXT.test(e) || size > MAX_REMOTE ? 'b' : 't';
}
export const isMd = p => /\.(md|markdown|mdx)$/i.test(p);
export const icon = f => (f.kind === 'i' ? 'i-img' : isMd(f.path) ? 'i-md' : 'i-file');
/* file names that give their language without an extension: [highlight.js language, outline family] */
export const NAMED = table({
  makefile: ['makefile', 'make'],
  gnumakefile: ['makefile', 'make'],
  '.emacs': ['lisp', 'lisp'],
  _emacs: ['lisp', 'lisp'],
  cask: ['lisp', 'lisp'],
  dockerfile: ['dockerfile'],
  'cmakelists.txt': ['cmake'],
  '.vimrc': ['vim'],
  _vimrc: ['vim'],
});
/* extensions and code-fence names that highlight.js knows under another name */
const HL = table({});
for (const [lang, names] of Object.entries({
  javascript: 'jsx mjs cjs',
  typescript: 'tsx mts cts',
  yaml: 'yml',
  c: 'h',
  cpp: 'hpp cc',
  kotlin: 'kt',
  rust: 'rs',
  python: 'py',
  ruby: 'rb',
  bash: 'sh zsh',
  ini: 'toml tf hcl',
  xml: 'vue svelte plist',
  json: 'jsonc',
  lisp: 'el elisp emacs-lisp lsp cl',
  scheme: 'scm ss rkt',
  clojure: 'clj cljs cljc edn',
  dockerfile: 'docker',
  elixir: 'ex exs',
  erlang: 'erl hrl',
  haskell: 'hs',
  scala: 'sc',
  powershell: 'ps1 psm1 pwsh',
  ocaml: 'ml mli',
  fsharp: 'fs fsx',
  julia: 'jl',
  latex: 'tex',
  protobuf: 'proto',
  groovy: 'gradle',
}))
  for (const n of names.split(' ')) HL[n] = lang;
/* languages not in highlight.min.js, loaded from lib/languages/ when first needed */
const EXTRA = new Set(
  'clojure cmake dart dockerfile elixir elm erlang fsharp groovy haskell julia latex lisp nim nix ocaml powershell protobuf scala scheme tcl vim'.split(
    ' ',
  ),
);
/* the highlight.js language for an extension or code-fence name, or null */
export function hlLang(key) {
  if (!window.hljs || !key) return null;
  const g = HL[key] || key;
  return hljs.getLanguage(g) || EXTRA.has(g) ? g : null;
}
export function langOf(name) {
  const l = name.toLowerCase();
  return hlLang(l.startsWith('dockerfile.') || l.endsWith('.dockerfile') ? 'dockerfile' : NAMED[l]?.[0] || extOf(l));
}
export const hasLang = n => !!(window.hljs && hljs.getLanguage(n));
/* text highlighted as language n, or null when highlight.js fails */
export function highlight(text, n) {
  try {
    return hljs.highlight(text, { language: n, ignoreIllegals: true }).value;
  } catch (e) {
    return null;
  }
}
/* resolves true once highlight.js knows language n */
export const loadLang = n =>
  hasLang(n)
    ? Promise.resolve(true)
    : loadScript(`lib/languages/${n}.min.js`).then(
        () => hasLang(n),
        () => false,
      );
