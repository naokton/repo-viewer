// Repo Viewer: App-wide controls (toolbar, keys, overlays) and start-up.
import { closeTop } from './layers.js';
import {
  $,
  TNAME,
  applyTheme,
  body,
  curTheme,
  effTheme,
  main,
  nextTheme,
  paintTheme,
  prefs,
  savePrefs,
  toast,
} from './core.js';
import { navGo, route } from './route.js';
import { loadMdStyles, rethemeMermaid } from './views.js';
import { openFinder } from './finder.js';
/* the theme button or the system theme changed: repaint, and redraw diagrams if the theme in effect changed */
let shownTheme = effTheme();
function themeChanged() {
  paintTheme();
  if (effTheme() === shownTheme) return;
  shownTheme = effTheme();
  rethemeMermaid();
}
$('#th').addEventListener('click', () => {
  prefs.theme = nextTheme();
  savePrefs();
  applyTheme();
  themeChanged();
  toast('Theme: ' + TNAME[curTheme()] + (curTheme() === 'auto' ? ` (following system: ${effTheme()})` : ''));
});
paintTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', themeChanged);
$('#sb').addEventListener('click', openFinder);
$('#nb').addEventListener('click', () => navGo(-1));
$('#nf').addEventListener('click', () => navGo(1));
addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    /* close the topmost overlay, or else the file tree drawer */
    if (!closeTop()) body.classList.remove('nav');
    return;
  }
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault();
    navGo(e.key === 'ArrowLeft' ? -1 : 1);
  } else if (e.key === '/' || e.key === 't') {
    e.preventDefault();
    openFinder();
  }
});
if ('serviceWorker' in navigator && /^(https:|http:\/\/localhost)/.test(location.href))
  navigator.serviceWorker.register('sw.js').catch(() => {});
if (!window.fflate) main.innerHTML = '<p class="note">Could not load libraries. Check your connection and reload.</p>';
else loadMdStyles().then(() => route());
