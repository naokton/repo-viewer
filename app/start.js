// Repo Viewer: App-wide controls (toolbar, keys, overlays) and start-up.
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
import { closeAdd } from './repos.js';
import { rethemeMermaid } from './views.js';
import { closeOLSheet, closePop, onCodeTap, pop } from './code.js';
import { closeFinder, openFinder } from './finder.js';
$('#th').addEventListener('click', () => {
  const before = effTheme();
  prefs.theme = nextTheme();
  savePrefs();
  applyTheme();
  paintTheme();
  toast('Theme: ' + TNAME[curTheme()] + (curTheme() === 'auto' ? ` (following system: ${effTheme()})` : ''));
  if (effTheme() !== before) rethemeMermaid();
});
paintTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  paintTheme();
  if (curTheme() === 'auto') rethemeMermaid();
});
/* overlays close from their × button or a tap on the backdrop around them */
for (const [id, x, close] of [
  ['olsheet', 'olsx', closeOLSheet],
  ['addsheet', 'ax', closeAdd],
  ['finder', 'fx', closeFinder],
]) {
  $('#' + x).addEventListener('click', close);
  $('#' + id).addEventListener('click', e => {
    if (e.target.id === id) close();
  });
}
main.addEventListener('click', onCodeTap);
document.addEventListener(
  'pointerdown',
  e => {
    const p = pop();
    if (p && !p.hidden && !p.contains(e.target) && !e.target.closest('#body .lines .t')) closePop();
  },
  true,
);
addEventListener(
  'scroll',
  () => {
    const p = pop();
    if (p && !p.hidden && p.querySelector('.pl:empty')) closePop();
  },
  { passive: true },
);
$('#sb').addEventListener('click', openFinder);
$('#nb').addEventListener('click', () => navGo(-1));
$('#nf').addEventListener('click', () => navGo(1));
addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    /* close the topmost layer only */
    if (!pop().hidden) closePop();
    else if (!$('#olsheet').hidden) closeOLSheet();
    else if (!$('#addsheet').hidden) closeAdd();
    else {
      closeFinder();
      body.classList.remove('nav');
    }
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
else {
  route();
}
