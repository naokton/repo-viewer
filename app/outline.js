// Repo Viewer: Outline extraction.
import { extOf, isMd, splitFm } from './core.js';
/* ---------- outline (light regex based) ---------- */
const OL_RX = {
  js: [
    [/^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, 'class'],
    [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/, 'fn'],
    [
      /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|[A-Za-z_$][\w$]*\s*=>)/,
      'fn',
    ],
    [/^\s*(?:export\s+)?(?:declare\s+)?(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/, 'type'],
    [
      /^\s+(?:(?:public|private|protected|static|readonly|async|override|get|set)\s+)*(?!(?:if|for|while|switch|catch|return|function|else)\b)([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\([^)]*\)\s*(?::\s*[^{=;]+)?\{\s*$/,
      'method',
    ],
  ],
  py: [
    [/^\s*class\s+(\w+)/, 'class'],
    [/^\s*(?:async\s+)?def\s+(\w+)/, 'def'],
  ],
  go: [
    [/^func\s+(?:\([^)]*\)\s*)?(\w+)/, 'func'],
    [/^type\s+(\w+)\s+(?:struct|interface)/, 'type'],
  ],
  rs: [
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+"[^"]*"\s+)?fn\s+(\w+)/, 'fn'],
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|union|mod)\s+(\w+)/, 'type'],
    [/^\s*impl\b(?:<[^>]*>)?\s+([^{]+?)\s*\{/, 'impl'],
  ],
  lisp: [
    [
      /^\s*\((def(?:un|macro|var|custom|const|group|face|subst|alias|advice|generic|method|class|struct|package|parameter|ine-[\w-]+)?|cl-def(?:un|macro|struct|generic|method|subst)|defn-?|defprotocol|defrecord|define(?:-[\w-]+)?|use-package|ert-deftest)\s+'?\(?([^\s()]+)/,
      '',
    ],
  ],
  rb: [
    [/^\s*(?:class|module)\s+([\w:]+)/, 'class'],
    [/^\s*def\s+(?:self\.)?([\w?!=]+)/, 'def'],
  ],
  jvm: [
    [
      /^\s*(?:(?:public|private|protected|internal|abstract|final|static|sealed|open|data|partial|export|fileprivate)\s+)*(?:class|interface|enum|struct|object|record|trait|protocol|extension)\s+(\w+)/,
      'class',
    ],
    [
      /^\s*(?:(?:public|private|protected|internal|override|static|final|suspend|inline|open|async|fileprivate|mutating)\s+)*(?:fun|func|def)\s+(?:<[^>]*>\s*)?(?:[\w.]+\.)?(\w+)/,
      'fn',
    ],
    [
      /^\s+(?:(?:public|private|protected|internal|static|final|abstract|synchronized|override|async|virtual)\s+)+[\w<>\[\],.?]+\s+(\w+)\s*\([^;]*$/,
      'method',
    ],
  ],
  c: [
    [/^(?:typedef\s+)?(?:struct|class|enum|union|namespace)\s+(\w+)[^;]*$/, 'type'],
    [
      /^(?!(?:if|for|while|switch|return|else|typedef|static_assert)\b)[A-Za-z_][\w\s\*&:<>,~]*?\b([A-Za-z_~][\w:~]*)\s*\([^;]*$/,
      'fn',
    ],
    [/^#define\s+(\w+)/, 'macro'],
  ],
  sh: [
    [/^\s*function\s+([A-Za-z_][\w-]*)/, 'fn'],
    [/^\s*([A-Za-z_][\w-]*)\s*\(\)\s*\{?/, 'fn'],
  ],
  make: [[/^([A-Za-z0-9_.\/%-]+)\s*:(?!=)/, 'target']],
  yaml: [[/^([A-Za-z_][\w.-]*)\s*:/, 'key']],
  toml: [[/^\s*\[\[?([^\]]+)\]\]?/, 'section']],
  css: [
    [/^(@media[^{]*?|@supports[^{]*?|@layer[^{]*?)\s*\{/, '@'],
    [/^([^\s@{}][^{]*?)\s*\{\s*$/, 'rule'],
  ],
  lua: [[/^\s*(?:local\s+)?function\s+([\w.:]+)/, 'fn']],
  php: [
    [/^\s*(?:abstract\s+|final\s+)?(?:class|interface|trait)\s+(\w+)/, 'class'],
    [/^\s*(?:(?:public|private|protected|static|abstract|final)\s+)*function\s+(\w+)/, 'fn'],
  ],
  ex: [
    [/^\s*defmodule\s+([\w.]+)/, 'module'],
    [/^\s*defp?\s+(\w+[?!]?)/, 'def'],
  ],
  hs: [
    [/^(?:data|newtype|type|class|instance)\s+(\w+)/, 'type'],
    [/^([a-z_][\w']*)\s*::/, 'fn'],
  ],
};
/* lines skipped as comments, per family; null: none are skipped (no outline rule there can match one) */
const OL_CMT_DEFAULT = /^\s*(\/\/|\/\*|\*\s|\*$|#(?!define))/;
const OL_CMT = {
  lisp: /^\s*;/,
  c: /^\s*(\/\/|\/\*|\*)/,
  /* not "#" or "* ", which start ID-selector and universal-selector rules */
  css: /^\s*(\/\/|\/\*)/,
  make: null,
  toml: null,
  yaml: null,
};
export const OL_EXT = {
  js: 'js',
  jsx: 'js',
  mjs: 'js',
  cjs: 'js',
  ts: 'js',
  tsx: 'js',
  mts: 'js',
  cts: 'js',
  vue: 'js',
  svelte: 'js',
  py: 'py',
  go: 'go',
  rs: 'rs',
  el: 'lisp',
  lisp: 'lisp',
  lsp: 'lisp',
  cl: 'lisp',
  clj: 'lisp',
  cljs: 'lisp',
  cljc: 'lisp',
  scm: 'lisp',
  rkt: 'lisp',
  ss: 'lisp',
  rb: 'rb',
  java: 'jvm',
  kt: 'jvm',
  kts: 'jvm',
  scala: 'jvm',
  cs: 'jvm',
  swift: 'jvm',
  dart: 'jvm',
  groovy: 'jvm',
  gradle: 'jvm',
  c: 'c',
  h: 'c',
  cc: 'c',
  cpp: 'c',
  cxx: 'c',
  hpp: 'c',
  hh: 'c',
  m: 'c',
  mm: 'c',
  sh: 'sh',
  bash: 'sh',
  zsh: 'sh',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'toml',
  ini: 'toml',
  css: 'css',
  scss: 'css',
  less: 'css',
  lua: 'lua',
  php: 'php',
  ex: 'ex',
  exs: 'ex',
  hs: 'hs',
};
/* file names that give their language without an extension: [highlight.js language, outline family] */
export const NAMED = {
  makefile: ['makefile', 'make'],
  gnumakefile: ['makefile', 'make'],
  '.emacs': ['lisp', 'lisp'],
  _emacs: ['lisp', 'lisp'],
  cask: ['lisp', 'lisp'],
  dockerfile: ['dockerfile'],
  'cmakelists.txt': ['cmake'],
  '.vimrc': ['vim'],
  _vimrc: ['vim'],
};
export function olFamily(name) {
  const l = name.toLowerCase(),
    e = extOf(l);
  return NAMED[l]?.[1] || (e === 'mk' ? 'make' : OL_EXT[e]) || null;
}
function mdHeads(text) {
  const out = [],
    ls = text.split('\n'),
    [fm] = splitFm(text);
  /* skip the same front matter renderMd leaves out, so heading k here is heading k on the page */
  let fence = null,
    i = fm ? fm.split('\n').length - 1 : 0;
  for (; i < ls.length; i++) {
    const l = ls[i],
      fm = l.match(/^\s*(```+|~~~+)/);
    if (fm) {
      if (!fence) fence = fm[1][0];
      else if (fm[1][0] === fence) fence = null;
      continue;
    }
    if (fence) continue;
    const m = l.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (m) {
      out.push({
        name: m[2]
          .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
          .replace(/`/g, '')
          .replace(/(\*\*|__|\*)(.+?)\1/g, '$2'),
        kind: 'h' + m[1].length,
        line: i + 1,
        ind: m[1].length,
      });
      continue;
    }
    if (i > 0 && /^ {0,3}(=+|-{2,})\s*$/.test(l) && ls[i - 1].trim() && !/^\s*([-*+>]|\d+\.|#|\|)/.test(ls[i - 1])) {
      const lv = l.trim()[0] === '=' ? 1 : 2;
      out.push({ name: ls[i - 1].trim(), kind: 'h' + lv, line: i, ind: lv });
    }
  }
  out.forEach((h, k) => (h.hi = k));
  return out;
}
export function buildOutline(f) {
  if (f._ol) return f._ol;
  let items = [];
  if (isMd(f.path)) items = mdHeads(f.text);
  else {
    const fam = olFamily(f.name),
      rx = fam && OL_RX[fam];
    if (rx) {
      const cmt = fam in OL_CMT ? OL_CMT[fam] : OL_CMT_DEFAULT;
      const ls = f.text.split('\n');
      for (let i = 0; i < ls.length && items.length < 3000; i++) {
        const l = ls[i];
        if (!l.trim() || cmt?.test(l)) continue;
        for (const [re, kind] of rx) {
          const m = l.match(re);
          if (m) {
            const name = (m[2] && kind === '' ? m[2] : m[1]).trim(),
              k = kind === '' ? m[1] : kind;
            if (name) {
              const ind = l.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length;
              items.push({ name, kind: k, line: i + 1, ind });
            }
            break;
          }
        }
      }
    }
  }
  const st = [];
  for (const it of items) {
    while (st.length && st[st.length - 1] >= it.ind) st.pop();
    it.depth = Math.min(st.length, 6);
    st.push(it.ind);
  }
  return (f._ol = items);
}
