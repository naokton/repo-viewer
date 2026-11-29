// Repo Viewer: Overlays (search, outline sheet, add and settings sheet, definition popup) on one stack.
/* open overlays, the topmost last */
const stack = [];
/* show el on top; onClose runs when it closes, however that happens */
export function openLayer(el, onClose) {
  const i = stack.findIndex(l => l.el === el);
  if (i >= 0) stack.splice(i, 1);
  el.hidden = false;
  stack.push({ el, onClose });
}
export function closeLayer(el) {
  const i = stack.findIndex(l => l.el === el);
  if (i < 0) return;
  const [l] = stack.splice(i, 1);
  el.hidden = true;
  l.onClose?.();
}
/* close the topmost overlay (Escape); false when none is open */
export function closeTop() {
  if (!stack.length) return false;
  closeLayer(stack[stack.length - 1].el);
  return true;
}
/* close them all (a new view) */
export function closeLayers() {
  while (stack.length) closeLayer(stack[stack.length - 1].el);
}
/* a sheet closes from its button marked data-close, or a tap on the backdrop around it */
addEventListener('click', e => {
  const ov = e.target.closest('.ovl');
  if (ov && (e.target === ov || e.target.closest('[data-close]'))) closeLayer(ov);
});
