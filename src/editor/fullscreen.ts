import type { MountFullscreen } from './contracts';

// Fixed-position root with no top layer, no inert and no html/body writes, so a host toaster stays visible
// and announced. The layout itself lives in styles.css under [data-rte-fullscreen].
export const mountFullscreen: MountFullscreen = (ctx) => {
  const { root } = ctx;
  let active = false;

  const leave = (restoreFocus: boolean) => {
    if (!active) return;
    active = false;
    root.removeAttribute('data-rte-fullscreen');
    if (restoreFocus) ctx.toolbar?.focus('fullscreen');
  };

  // Focus that moves outside the root exits without taking focus back (WCAG 2.4.11). A null target is a window blur.
  const onFocusOut = (e: FocusEvent) => {
    const to = e.relatedTarget as Node | null;
    if (to && !root.contains(to)) leave(false);
  };
  root.addEventListener('focusout', onFocusOut);

  return {
    get active() {
      return active;
    },
    enter() {
      if (active) return;
      active = true;
      root.setAttribute('data-rte-fullscreen', '');
      // The layout jumps with no transaction, so open menus need a repositioning pass.
      ctx.overlays.sync();
      ctx.editor.view.focus();
    },
    exit: () => leave(true),
    // A read-only editor has an inert toggle and no focus for Escape, so fullscreen must not outlive editing.
    editable(on) {
      if (!on) leave(false);
    },
    toggle() {
      if (active) leave(true);
      else this.enter();
    },
    destroy() {
      leave(false);
      root.removeEventListener('focusout', onFocusOut);
    },
  };
};
