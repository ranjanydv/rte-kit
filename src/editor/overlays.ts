import type { EditorView } from '@tiptap/pm/view';
import type { Anchor, MountOverlays, OverlayEntry } from './contracts';

const GAP = 8;
const MARGIN = 8;

export interface Viewport { left: number; top: number; width: number; height: number }

/**
 * Below the anchor with a gap, above when that overflows the bottom and fits, centred on the anchor and
 * kept MARGIN inside the viewport (the left edge wins when the element is wider than the viewport).
 */
export function place(anchor: Anchor, size: { width: number; height: number }, vp: Viewport): { top: number; left: number } {
  const below = anchor.bottom + GAP;
  const above = anchor.top - GAP - size.height;
  const top = below + size.height > vp.top + vp.height && above >= vp.top ? above : below;
  const centred = (anchor.left + anchor.right) / 2 - size.width / 2;
  const left = Math.max(vp.left + MARGIN, Math.min(centred, vp.left + vp.width - MARGIN - size.width));
  return { top, left };
}

/** The part of the anchor inside the bounds, or null when it lies outside. Touching an edge counts as inside. */
export function visiblePart(anchor: Anchor, bounds: Anchor): Anchor | null {
  const part = {
    top: Math.max(anchor.top, bounds.top),
    bottom: Math.min(anchor.bottom, bounds.bottom),
    left: Math.max(anchor.left, bounds.left),
    right: Math.min(anchor.right, bounds.right),
  };
  return part.top <= part.bottom && part.left <= part.right ? part : null;
}

/** Viewport rectangle spanning a document range, from the first line's start to the last line's end. */
export function rangeAnchor(view: EditorView, from: number, to: number): Anchor {
  const start = view.coordsAtPos(from, 1);
  const end = view.coordsAtPos(to, -1);
  return {
    top: Math.min(start.top, end.top),
    bottom: Math.max(start.bottom, end.bottom),
    left: Math.min(start.left, end.left),
    right: Math.max(start.right, end.right),
  };
}

const CLIPS = /auto|scroll|hidden|clip|overlay/;

/**
 * The scroller's box cut down by every ancestor that scrolls or clips, so an outer container hides the anchor too.
 * A fixed-position ancestor (fullscreen) escapes whatever lies above it, so the walk ends there.
 */
export function clipBounds(scroller: HTMLElement): Anchor {
  const win = scroller.ownerDocument.defaultView!;
  const r = scroller.getBoundingClientRect();
  let box: Anchor = { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  for (let p = scroller.parentElement; p; p = p.parentElement) {
    const { overflowX, overflowY, position } = win.getComputedStyle(p);
    if (CLIPS.test(overflowX) || CLIPS.test(overflowY)) {
      const c = p.getBoundingClientRect();
      box = { top: Math.max(box.top, c.top), bottom: Math.min(box.bottom, c.bottom), left: Math.max(box.left, c.left), right: Math.min(box.right, c.right) };
    }
    if (position === 'fixed') break;
  }
  return box;
}

interface Tracked { anchor: () => Anchor | null; top?: number; left?: number }

export const mountOverlays: MountOverlays = (ctx) => {
  const stack: OverlayEntry[] = [];
  const tracked = new Map<HTMLElement, Tracked>();
  const win = ctx.root.ownerDocument.defaultView!;
  let frame = 0;
  let listeners: AbortController | null = null;

  const viewport = (): Viewport => {
    const vv = win.visualViewport;
    return vv
      ? { left: vv.offsetLeft, top: vv.offsetTop, width: vv.width, height: vv.height }
      : { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight };
  };

  const update = () => {
    const bounds = clipBounds(ctx.scroller);
    const vp = viewport();
    // Reads first, then writes, so a second overlay's measurement does not force layout after the first one's write.
    const reads = [...tracked].map(([el, t]) => {
      const a = t.anchor();
      const seen = a && visiblePart(a, bounds);
      return { el, t, seen, size: seen ? el.getBoundingClientRect() : null };
    });
    for (const { el, t, seen, size } of reads) {
      if (seen && size) {
        const p = place(seen, size, vp);
        const top = Math.round(p.top);
        const left = Math.round(p.left);
        if (top !== t.top) el.style.top = `${(t.top = top)}px`;
        if (left !== t.left) el.style.left = `${(t.left = left)}px`;
      }
      el.toggleAttribute('data-rte-active', !!seen);
    }
  };

  const schedule = () => {
    if (!frame) {
      frame = win.requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    }
  };

  // Listeners exist only while something is tracked.
  const listen = () => {
    listeners = new AbortController();
    const o = { signal: listeners.signal };
    win.addEventListener('scroll', schedule, { ...o, capture: true, passive: true });
    win.addEventListener('resize', schedule, o);
    win.visualViewport?.addEventListener('resize', schedule, o);
    win.visualViewport?.addEventListener('scroll', schedule, o);
  };
  const unlisten = () => {
    listeners?.abort();
    listeners = null;
    win.cancelAnimationFrame(frame);
    frame = 0;
  };

  const onKeydown = (e: KeyboardEvent) => {
    // Escape cancels an IME composition; it is not ours.
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      // Only a handled Escape is stopped, so it does not also close a host dialog. The immediate stop
      // keeps any later handler on the root from handling it a second time.
      // An overlay hidden by scrolling is skipped: closing it would show nothing.
      const top = stack.findLast((o) => o.el.hasAttribute('data-rte-active'));
      if (top) top.close();
      else if (ctx.fullscreen?.active) ctx.fullscreen.exit();
      // Alt+F10 put focus in the toolbar, so Escape is the way back.
      else if (ctx.toolbar?.el.contains(e.target as Node)) ctx.editor.view.focus();
      else return;
    } else if (e.key === 'F10' && e.altKey) {
      const menu = stack.findLast((o) => o.kind === 'menu' && o.focus?.());
      if (!menu && !ctx.toolbar?.focus()) return;
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  ctx.root.addEventListener('keydown', onKeydown);

  return {
    push: (o) => void stack.push(o),
    remove: (o) => {
      const i = stack.indexOf(o);
      if (i >= 0) stack.splice(i, 1);
    },
    top: () => stack.at(-1),
    closeAll: () => [...stack].reverse().forEach((o) => o.close()),
    track(el, anchor) {
      const t: Tracked = { anchor };
      tracked.set(el, t);
      if (!listeners) listen();
      update();
      return () => {
        if (tracked.get(el) === t) tracked.delete(el);
        if (!tracked.size) unlisten();
      };
    },
    sync: () => {
      if (tracked.size) schedule();
    },
    destroy() {
      ctx.root.removeEventListener('keydown', onKeydown);
      tracked.clear();
      unlisten();
      stack.length = 0;
    },
  };
};
