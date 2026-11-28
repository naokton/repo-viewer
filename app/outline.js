// Repo Viewer: Language families (outline rules, comments, symbols) and outline extraction.
import { isMd } from './types.js';
import { NAMED } from './types.js';
import { extOf, splitFm } from './core.js';
/* one entry per language family:
   ext: its extensions; rules: [regex, kind] tried in order on each line, capturing the name (kind '': the regex
   captures the kind first, then the name); comment: lines skipped (default: //, /*, * and # comments, null: none);
   word: characters of a symbol, for go to definition (default: letters, digits, _ and $; digits: a symbol may start
   with one); defs: false when its entries (keys, sections, CSS rules) are not definitions to jump to */
export const FAMILIES = {
  js: {
    ext: 'js jsx mjs cjs ts tsx mts cts vue svelte',
    rules: [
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
  },
  py: {
    ext: 'py',
    rules: [
      [/^\s*class\s+(\w+)/, 'class'],
      [/^\s*(?:async\s+)?def\s+(\w+)/, 'def'],
    ],
  },
  go: {
    ext: 'go',
    rules: [
      [/^func\s+(?:\([^)]*\)\s*)?(\w+)/, 'func'],
      [/^type\s+(\w+)\s+(?:struct|interface)/, 'type'],
    ],
  },
  rs: {
    ext: 'rs',
    rules: [
      [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+"[^"]*"\s+)?fn\s+(\w+)/, 'fn'],
      [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|union|mod)\s+(\w+)/, 'type'],
      [/^\s*impl\b(?:<[^>]*>)?\s+([^{]+?)\s*\{/, 'impl'],
    ],
  },
  lisp: {
    ext: 'el lisp lsp cl clj cljs cljc scm rkt ss',
    comment: /^\s*;/,
    /* symbols such as 1+ or with-foo* */
    word: /[^\s()'"`,;\[\]{}#]/,
    digits: true,
    rules: [
      [
        /^\s*\((def(?:un|macro|var|custom|const|group|face|subst|alias|advice|generic|method|class|struct|package|parameter|ine-[\w-]+)?|cl-def(?:un|macro|struct|generic|method|subst)|defn-?|defprotocol|defrecord|define(?:-[\w-]+)?|use-package|ert-deftest)\s+'?\(?([^\s()]+)/,
        '',
      ],
    ],
  },
  rb: {
    ext: 'rb',
    rules: [
      [/^\s*(?:class|module)\s+([\w:]+)/, 'class'],
      [/^\s*def\s+(?:self\.)?([\w?!=]+)/, 'def'],
    ],
  },
  jvm: {
    ext: 'java kt kts scala cs swift dart groovy gradle',
    rules: [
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
  },
  c: {
    ext: 'c h cc cpp cxx hpp hh m mm',
    comment: /^\s*(\/\/|\/\*|\*)/,
    rules: [
      [/^(?:typedef\s+)?(?:struct|class|enum|union|namespace)\s+(\w+)[^;]*$/, 'type'],
      [
        /^(?!(?:if|for|while|switch|return|else|typedef|static_assert)\b)[A-Za-z_][\w\s\*&:<>,~]*?\b([A-Za-z_~][\w:~]*)\s*\([^;]*$/,
        'fn',
      ],
      [/^#define\s+(\w+)/, 'macro'],
    ],
  },
  sh: {
    ext: 'sh bash zsh',
    word: /[\w$-]/,
    rules: [
      [/^\s*function\s+([A-Za-z_][\w-]*)/, 'fn'],
      [/^\s*([A-Za-z_][\w-]*)\s*\(\)\s*\{?/, 'fn'],
    ],
  },
  make: {
    ext: 'mk',
    comment: null,
    word: /[\w$-]/,
    rules: [[/^([A-Za-z0-9_.\/%-]+)\s*:(?!=)/, 'target']],
  },
  yaml: {
    ext: 'yml yaml',
    defs: false,
    comment: null,
    rules: [[/^([A-Za-z_][\w.-]*)\s*:/, 'key']],
  },
  toml: {
    ext: 'toml ini',
    defs: false,
    comment: null,
    rules: [[/^\s*\[\[?([^\]]+)\]\]?/, 'section']],
  },
  css: {
    ext: 'css scss less',
    defs: false,
    /* not "#" or "* ", which start ID-selector and universal-selector rules */
    comment: /^\s*(\/\/|\/\*)/,
    word: /[\w$-]/,
    rules: [
      [/^(@media[^{]*?|@supports[^{]*?|@layer[^{]*?)\s*\{/, '@'],
      [/^([^\s@{}][^{]*?)\s*\{\s*$/, 'rule'],
    ],
  },
  lua: {
    ext: 'lua',
    rules: [[/^\s*(?:local\s+)?function\s+([\w.:]+)/, 'fn']],
  },
  php: {
    ext: 'php',
    rules: [
      [/^\s*(?:abstract\s+|final\s+)?(?:class|interface|trait)\s+(\w+)/, 'class'],
      [/^\s*(?:(?:public|private|protected|static|abstract|final)\s+)*function\s+(\w+)/, 'fn'],
    ],
  },
  ex: {
    ext: 'ex exs',
    rules: [
      [/^\s*defmodule\s+([\w.]+)/, 'module'],
      [/^\s*defp?\s+(\w+[?!]?)/, 'def'],
    ],
  },
  hs: {
    ext: 'hs',
    rules: [
      [/^(?:data|newtype|type|class|instance)\s+(\w+)/, 'type'],
      [/^([a-z_][\w']*)\s*::/, 'fn'],
    ],
  },
};
const COMMENT = /^\s*(\/\/|\/\*|\*\s|\*$|#(?!define))/;
const FAMILY_EXT = Object.create(null);
for (const [fam, d] of Object.entries(FAMILIES)) for (const e of d.ext.split(' ')) FAMILY_EXT[e] = fam;
export function olFamily(name) {
  const l = name.toLowerCase();
  return NAMED[l]?.[1] || FAMILY_EXT[extOf(l)] || null;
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
    const d = FAMILIES[olFamily(f.name)];
    if (d) {
      const cmt = d.comment === undefined ? COMMENT : d.comment;
      const ls = f.text.split('\n');
      for (let i = 0; i < ls.length && items.length < 3000; i++) {
        const l = ls[i];
        if (!l.trim() || cmt?.test(l)) continue;
        for (const [re, kind] of d.rules) {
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
