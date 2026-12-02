import type { MountToolbar, ToolbarControl } from './contracts';
import { renderControls } from './controls';
import { resolveItems } from './items';

/**
 * Roving tabindex: one tab stop, arrows move, Home and End jump (menus use it too). Returns a reset to the first stop.
 * The toolbar installs it where the browser lacks native focusgroup, or the toolbar holds a select, which focusgroup
 * leaves as its own Tab stop with Left and Right changing its value.
 */
export function roving(bar: HTMLElement, items: readonly HTMLElement[]): () => void {
  let stop = 0;
  const move = (i: number) => {
    items[stop]!.tabIndex = -1;
    items[i]!.tabIndex = 0;
    stop = i;
  };
  items.forEach((el, i) => (el.tabIndex = i === stop ? 0 : -1));
  bar.addEventListener('focusin', ({ target }) => {
    const i = items.indexOf(target as HTMLElement);
    if (i >= 0 && i !== stop) move(i);
  });
  bar.addEventListener('keydown', (e) => {
    const from = items.indexOf(e.target as HTMLElement);
    // A select keeps Up, Down, Home and End but gives up Left and Right, or the first stop would be a trap.
    // Modified keys belong to the browser (Alt+Left is Back).
    const inSelect = (e.target as HTMLElement).localName === 'select';
    if (from < 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (inSelect && e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const step = bar.ownerDocument.defaultView!.getComputedStyle(bar).direction === 'rtl' ? -1 : 1;
    let to: number;
    if (e.key === 'ArrowRight') to = from + step;
    else if (e.key === 'ArrowLeft') to = from - step;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = items.length - 1;
    else return;
    e.preventDefault();
    items[(to + items.length) % items.length]!.focus();
  });
  // A menu that opens again starts at its first control.
  return () => {
    if (stop) move(0);
  };
}

export const mountToolbar: MountToolbar = (ctx, refs) => {
  const doc = ctx.root.ownerDocument;
  const el = doc.createElement('div');
  el.dataset.rteSlot = 'toolbar';
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', ctx.labels().toolbar);
  el.setAttribute('aria-controls', ctx.textboxId);
  // An editor created read-only never gets an editable(false) call.
  el.inert = !ctx.editor.isEditable;
  ctx.root.insertBefore(el, ctx.scroller);
  const controls = renderControls(ctx, resolveItems(ctx, refs), el);
  // Native focusgroup supplies the roving stop where it can manage every control; with a select in the bar it would
  // fight the script over the arrows, so the attribute is left off there.
  const native = 'focusGroup' in HTMLElement.prototype;
  const hasSelect = controls.items.some((i) => i.localName === 'select');
  if (!native || hasSelect) roving(el, controls.items);
  if (!native || !hasSelect) el.setAttribute('focusgroup', 'toolbar wrap');

  // Fullscreen is toggled without a transaction (button, Escape, focus loss), so its pressed state follows the root flag.
  const fullscreen = ctx.fullscreen
    ? new MutationObserver(() => controls.sync?.(ctx.editor.state.tr))
    : null;
  fullscreen?.observe(ctx.root, { attributes: true, attributeFilter: ['data-rte-fullscreen'] });

  const control: ToolbarControl = {
    el,
    focus: (id) => {
      const target = id ? controls.items.find((i) => i.dataset.rteItem === id) : (controls.items.find((i) => i.tabIndex === 0) ?? controls.items[0]);
      target?.focus();
      return !!target && doc.activeElement === target;
    },
    sync: (tr) => controls.sync?.(tr),
    editable: (on) => {
      el.inert = !on;
      controls.editable?.(on);
    },
    options: (changed) => {
      if (changed.has('labels')) el.setAttribute('aria-label', ctx.labels().toolbar);
      controls.options?.(changed);
    },
    destroy: () => {
      fullscreen?.disconnect();
      controls.destroy();
      el.remove();
    },
  };
  return control;
};
