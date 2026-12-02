import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TextSelection, NodeSelection } from '@tiptap/pm/state';
import type { Anchor, Ctx, FullscreenControl, OverlayEntry } from '../../src/editor/contracts';
import { clipBounds, mountOverlays, place, visiblePart, type Viewport } from '../../src/editor/overlays';
import { presets } from '../../src/schema/presets';
import { mount, type Mounted } from '../helpers/editor';

// jsdom's stylesheet hides every [popover] it cannot match :popover-open on, which makes the controls inside
// unfocusable. The stub marks an open popover with data-test-popover, so show exactly those.
beforeAll(() => {
  const style = document.createElement('style');
  style.textContent = '[popover][data-test-popover] { display: block; }';
  document.head.append(style);
});

const mounted: Mounted<never>[] = [];
const make = (opts: Parameters<typeof mount>[0]) => {
  const m = mount(opts);
  mounted.push(m as unknown as Mounted<never>);
  return m;
};
afterEach(() => {
  while (bodyListeners.length) bodyListeners.pop()!();
  while (mounted.length) mounted.pop()!.cleanup();
  vi.restoreAllMocks();
});

const bodyListeners: (() => void)[] = [];
// A listener on the root's parent: it sees an Escape only when the editor did not handle it.
const onBody = () => {
  const fn = vi.fn();
  document.body.addEventListener('keydown', fn);
  bodyListeners.push(() => document.body.removeEventListener('keydown', fn));
  return fn;
};
const frame = () => new Promise<void>((r) => window.requestAnimationFrame(() => r()));
const keydown = (target: Element, key: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};
const slot = (m: Mounted<never>, name: string) => m.root.querySelector<HTMLElement>(`[data-rte-slot=${name}]`)!;
const isShown = (el: Element) => el.hasAttribute('data-test-popover');
const selectText = (m: Mounted<never>, from: number, to: number) => {
  const view = m.ctx.editor.view;
  view.focus();
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
};
const rect = (a: Anchor): DOMRect => ({ ...a, x: a.left, y: a.top, width: a.right - a.left, height: a.bottom - a.top, toJSON: () => ({}) });

const VP: Viewport = { left: 0, top: 0, width: 1000, height: 800 };
const SIZE = { width: 100, height: 40 };

describe('place', () => {
  const anchor: Anchor = { top: 100, bottom: 120, left: 200, right: 260 };

  it('puts the element below the anchor with an 8px gap, centred on it', () => {
    expect(place(anchor, SIZE, VP)).toEqual({ top: 128, left: 180 });
  });

  it('flips above when it would overflow the viewport bottom', () => {
    expect(place({ top: 740, bottom: 760, left: 200, right: 260 }, SIZE, VP)).toEqual({ top: 740 - 8 - 40, left: 180 });
  });

  it('stays below when there is no room above either', () => {
    expect(place({ top: 10, bottom: 790, left: 200, right: 260 }, SIZE, VP).top).toBe(798);
  });

  it('clamps 8px inside the left and right edges', () => {
    expect(place({ top: 100, bottom: 120, left: 0, right: 20 }, SIZE, VP).left).toBe(8);
    expect(place({ top: 100, bottom: 120, left: 980, right: 1000 }, SIZE, VP).left).toBe(1000 - 8 - 100);
  });

  it('keeps the left edge visible when the element is wider than the viewport', () => {
    expect(place(anchor, { width: 2000, height: 40 }, VP).left).toBe(8);
  });

  it('follows a visual viewport that is offset and smaller than the window', () => {
    const vp: Viewport = { left: 100, top: 50, width: 400, height: 300 };
    expect(place({ top: 100, bottom: 120, left: 0, right: 10 }, SIZE, vp).left).toBe(108);
    expect(place({ top: 320, bottom: 340, left: 200, right: 260 }, SIZE, vp).top).toBe(320 - 8 - 40);
  });
});

describe('visiblePart', () => {
  const bounds: Anchor = { top: 100, bottom: 500, left: 0, right: 400 };
  it('is null while the anchor lies outside the scroller on any side', () => {
    expect(visiblePart({ top: 10, bottom: 50, left: 10, right: 20 }, bounds)).toBeNull();
    expect(visiblePart({ top: 600, bottom: 650, left: 10, right: 20 }, bounds)).toBeNull();
    expect(visiblePart({ top: 200, bottom: 250, left: 500, right: 600 }, bounds)).toBeNull();
    expect(visiblePart({ top: 200, bottom: 250, left: -50, right: -10 }, bounds)).toBeNull();
  });
  it('clips a partly visible anchor to the scroller', () => {
    expect(visiblePart({ top: 50, bottom: 700, left: 10, right: 20 }, bounds)).toEqual({ top: 100, bottom: 500, left: 10, right: 20 });
  });
  it('treats an anchor touching the edge as visible', () => {
    expect(visiblePart({ top: 50, bottom: 100, left: 10, right: 20 }, bounds)).not.toBeNull();
  });
});

describe('track', () => {
  const setup = () => {
    const m = make({ preset: presets.full, value: '<p>hello world</p>' });
    const el = document.createElement('div');
    m.root.append(el);
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(rect({ top: 0, left: 0, right: SIZE.width, bottom: SIZE.height }));
    vi.spyOn(m.ctx.scroller, 'getBoundingClientRect').mockReturnValue(rect({ top: 0, left: 0, right: 1000, bottom: 800 }));
    let a: Anchor | null = { top: 100, bottom: 120, left: 200, right: 260 };
    const anchor = vi.fn(() => a);
    return { m, el, anchor, set: (v: Anchor | null) => (a = v) };
  };

  it('places synchronously on start and writes only top and left', () => {
    const { m, el, anchor } = setup();
    m.ctx.overlays.track(el, anchor);
    expect(el.style.top).toBe('128px');
    expect(el.style.left).toBe('180px');
    expect(el.hasAttribute('data-rte-active')).toBe(true);
    expect(el.getAttribute('style')).toBe('top: 128px; left: 180px;');
  });

  it.each([
    ['window scroll', () => window.dispatchEvent(new Event('scroll'))],
    ['a scroll inside an ancestor scroller', (m: Mounted<never>) => m.ctx.scroller.dispatchEvent(new Event('scroll'))],
    ['resize', () => window.dispatchEvent(new Event('resize'))],
    ['visualViewport resize', () => window.visualViewport!.dispatchEvent(new Event('resize'))],
    ['visualViewport scroll', () => window.visualViewport!.dispatchEvent(new Event('scroll'))],
    ['an editor transaction', (m: Mounted<never>) => m.ctx.editor.view.dispatch(m.ctx.editor.state.tr.setMeta('x', 1))],
  ])('repositions after %s, once per frame however many fire', async (_n, fire) => {
    const { m, el, anchor, set } = setup();
    m.ctx.overlays.track(el, anchor);
    anchor.mockClear();
    set({ top: 300, bottom: 320, left: 200, right: 260 });
    for (let i = 0; i < 5; i++) fire(m);
    expect(anchor).not.toHaveBeenCalled();
    await frame();
    expect(anchor).toHaveBeenCalledTimes(1);
    expect(el.style.top).toBe('328px');
  });

  it('hides without closing while the anchor is outside the scroller, and shows again after', async () => {
    const { m, el, anchor, set } = setup();
    el.setAttribute('data-test-popover', '');
    m.ctx.overlays.track(el, anchor);
    set({ top: 2000, bottom: 2020, left: 200, right: 260 });
    window.dispatchEvent(new Event('scroll'));
    await frame();
    expect(el.hasAttribute('data-rte-active')).toBe(false);
    expect(isShown(el)).toBe(true);
    set({ top: 100, bottom: 120, left: 200, right: 260 });
    window.dispatchEvent(new Event('scroll'));
    await frame();
    expect(el.hasAttribute('data-rte-active')).toBe(true);
  });

  it('hides while the anchor is clipped by an outer scrolling container, and ignores containers that do not clip', async () => {
    const { m, el, anchor, set } = setup();
    const outer = document.createElement('div');
    m.root.parentElement!.append(outer);
    outer.append(m.root);
    vi.spyOn(outer, 'getBoundingClientRect').mockReturnValue(rect({ top: 150, left: 0, right: 1000, bottom: 400 }));
    outer.style.overflow = 'visible';
    m.ctx.overlays.track(el, anchor);
    expect(el.hasAttribute('data-rte-active')).toBe(true);
    outer.style.overflow = 'auto';
    window.dispatchEvent(new Event('scroll'));
    await frame();
    // The anchor (100..120) lies above the container's top edge (150), though inside the editor's own box.
    expect(el.hasAttribute('data-rte-active')).toBe(false);
    set({ top: 200, bottom: 220, left: 200, right: 260 });
    window.dispatchEvent(new Event('scroll'));
    await frame();
    expect(el.hasAttribute('data-rte-active')).toBe(true);
    outer.replaceWith(m.root);
  });

  it('hides while the anchor getter returns null', () => {
    const { m, el, anchor, set } = setup();
    set(null);
    m.ctx.overlays.track(el, anchor);
    expect(el.hasAttribute('data-rte-active')).toBe(false);
  });

  it('stop ends the updates, and a destroyed editor leaves no listeners behind', async () => {
    const { m, el, anchor } = setup();
    const stop = m.ctx.overlays.track(el, anchor);
    stop();
    anchor.mockClear();
    window.dispatchEvent(new Event('scroll'));
    await frame();
    expect(anchor).not.toHaveBeenCalled();

    const second = setup();
    second.m.ctx.overlays.track(second.el, second.anchor);
    second.m.instance.destroy();
    second.anchor.mockClear();
    window.dispatchEvent(new Event('scroll'));
    await frame();
    expect(second.anchor).not.toHaveBeenCalled();
    mounted.splice(mounted.indexOf(second.m as never), 1);
    second.m.root.remove();
  });

  it('removes its window listeners once the last element stops being tracked', () => {
    const { m, el, anchor } = setup();
    m.ctx.overlays.track(el, anchor)();
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
    expect(raf).not.toHaveBeenCalled();
  });

  it('keeps listening while another element is tracked (positive control)', () => {
    const { m, el, anchor } = setup();
    const other = document.createElement('div');
    m.root.append(other);
    const stop = m.ctx.overlays.track(el, anchor);
    const stopOther = m.ctx.overlays.track(other, anchor);
    stop();
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    window.dispatchEvent(new Event('scroll'));
    expect(raf).toHaveBeenCalledTimes(1);
    stopOther();
  });

  it('a stale stop does not end a newer tracking of the same element', async () => {
    const { m, el, anchor, set } = setup();
    const first = m.ctx.overlays.track(el, anchor);
    const second = m.ctx.overlays.track(el, anchor);
    first();
    set({ top: 300, bottom: 320, left: 200, right: 260 });
    window.dispatchEvent(new Event('scroll'));
    await frame();
    expect(el.style.top).toBe('328px');
    second();
  });
});

describe('clipBounds', () => {
  const setup = (rootStyle: Partial<CSSStyleDeclaration>) => {
    const m = make({ preset: presets.full, value: '<p>hello world</p>' });
    const outer = document.createElement('div');
    outer.style.overflow = 'auto';
    document.body.append(outer);
    outer.append(m.root);
    Object.assign(m.root.style, rootStyle);
    vi.spyOn(outer, 'getBoundingClientRect').mockReturnValue(rect({ top: 0, left: 0, right: 100, bottom: 100 }));
    vi.spyOn(m.ctx.scroller, 'getBoundingClientRect').mockReturnValue(rect({ top: 0, left: 0, right: 1000, bottom: 800 }));
    return { m, outer };
  };

  it('is cut down by a scrolling ancestor of the editor', () => {
    const { m, outer } = setup({});
    expect(clipBounds(m.ctx.scroller)).toEqual({ top: 0, bottom: 100, left: 0, right: 100 });
    outer.remove();
  });

  it('ignores the ancestors above a fixed-position root, which fullscreen is', () => {
    const { m, outer } = setup({ position: 'fixed' });
    expect(clipBounds(m.ctx.scroller)).toEqual({ top: 0, bottom: 800, left: 0, right: 1000 });
    outer.remove();
  });

  it('still applies the fixed root\'s own clip', () => {
    const { m, outer } = setup({ position: 'fixed', overflow: 'hidden' });
    vi.spyOn(m.root, 'getBoundingClientRect').mockReturnValue(rect({ top: 0, left: 0, right: 500, bottom: 400 }));
    expect(clipBounds(m.ctx.scroller)).toEqual({ top: 0, bottom: 400, left: 0, right: 500 });
    outer.remove();
  });
});

describe('overlays hidden by scrolling', () => {
  const open = () => {
    const m = make({ preset: presets.full, value: '<p>hello world</p>' });
    selectText(m, 1, 6);
    const bubble = slot(m, 'bubble');
    expect(isShown(bubble)).toBe(true);
    expect(bubble.hasAttribute('data-rte-active')).toBe(true);
    return { m, bubble };
  };

  it('Alt+F10 falls back to the toolbar when the open menu cannot take the focus', () => {
    const { m, bubble } = open();
    vi.spyOn(bubble.querySelector('button')!, 'focus').mockImplementation(() => {});
    const e = keydown(m.ctx.textbox, 'F10', { altKey: true });
    expect(m.ctx.toolbar!.el.contains(document.activeElement)).toBe(true);
    expect(e.defaultPrevented).toBe(true);
  });

  it('Escape skips a hidden overlay and leaves fullscreen in one press', () => {
    const { m, bubble } = open();
    bubble.removeAttribute('data-rte-active');
    m.ctx.fullscreen!.enter();
    const e = keydown(m.ctx.textbox, 'Escape');
    expect(m.ctx.fullscreen!.active).toBe(false);
    expect(e.defaultPrevented).toBe(true);
  });

  it('Escape closes a visible overlay before fullscreen (positive control)', () => {
    const { m } = open();
    m.ctx.fullscreen!.enter();
    keydown(m.ctx.textbox, 'Escape');
    expect(m.ctx.fullscreen!.active).toBe(true);
  });
});

describe('the stack', () => {
  it('push, remove, top and closeAll work innermost-first', () => {
    const m = make({ preset: presets.full });
    const closed: string[] = [];
    const entry = (name: string): OverlayEntry => ({ kind: 'menu', el: document.createElement('div'), close: () => (closed.push(name), m.ctx.overlays.remove(e[name]!)) });
    const e: Record<string, OverlayEntry> = { a: entry('a'), b: entry('b') };
    m.ctx.overlays.push(e.a!);
    m.ctx.overlays.push(e.b!);
    expect(m.ctx.overlays.top()).toBe(e.b);
    m.ctx.overlays.closeAll();
    expect(closed).toEqual(['b', 'a']);
    expect(m.ctx.overlays.top()).toBeUndefined();
  });
});

// The overlay system on its own, with no other part mounted.
const bareOverlays = () => {
  const root = document.createElement('div');
  document.body.append(root);
  const ctx = { root, scroller: root, toolbar: null, fullscreen: null } as unknown as Ctx;
  return { root, ctx, overlays: mountOverlays(ctx) };
};

describe('Escape', () => {
  const fakeFullscreen = (): FullscreenControl & { exit: ReturnType<typeof vi.fn> } => {
    const f = {
      active: true,
      enter: vi.fn(),
      toggle: vi.fn(),
      destroy: vi.fn(),
      exit: vi.fn(() => {
        f.active = false;
      }),
    };
    return f;
  };

  const open = () => {
    const m = make({ preset: presets.full, value: '<p>hello world</p>' });
    const fs = fakeFullscreen();
    m.ctx.fullscreen = fs;
    selectText(m, 1, 6);
    m.ctx.link!.open();
    return { m, fs, outer: onBody(), textbox: m.ctx.textbox };
  };

  it('closes the link popover, then the bubble, then leaves fullscreen, one per press', () => {
    const { m, fs, outer, textbox } = open();
    const bubble = slot(m, 'bubble');
    expect(m.ctx.link!.isOpen).toBe(true);
    expect(isShown(bubble)).toBe(false);

    const first = keydown(slot(m, 'link-popover').querySelector('input')!, 'Escape');
    expect(m.ctx.link!.isOpen).toBe(false);
    expect(isShown(bubble)).toBe(true);
    expect(fs.exit).not.toHaveBeenCalled();
    expect(first.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(textbox);

    keydown(textbox, 'Escape');
    expect(isShown(bubble)).toBe(false);
    expect(fs.exit).not.toHaveBeenCalled();

    keydown(textbox, 'Escape');
    expect(fs.exit).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });

  it('does nothing and lets the key through when nothing is open', () => {
    const m = make({ preset: presets.full, fullscreen: false });
    const outer = onBody();
    const e = keydown(m.ctx.textbox, 'Escape');
    expect(e.defaultPrevented).toBe(false);
    expect(outer).toHaveBeenCalledTimes(1);
  });

  it('stops the event only when it handled it, so a host dialog still closes on the next press', () => {
    const { m, fs, outer, textbox } = open();
    keydown(textbox, 'Escape');
    keydown(textbox, 'Escape');
    keydown(textbox, 'Escape');
    expect(outer).not.toHaveBeenCalled();
    expect(fs.active).toBe(false);
    const e = keydown(textbox, 'Escape');
    expect(outer).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(false);
  });

  it('ignores an Escape that cancels an IME composition', () => {
    const { m, textbox } = open();
    keydown(textbox, 'Escape', { isComposing: true });
    expect(m.ctx.link!.isOpen).toBe(true);
  });
});

describe('Alt+F10', () => {
  const IMG = '<p>one</p><img src="/a.png" alt="a">';
  const TABLE = '<table><tbody><tr><td><p>a</p></td><td><p>b</p></td></tr></tbody></table>';

  it('reaches the open image menu', () => {
    const m = make({ preset: presets.full, value: IMG });
    m.ctx.editor.view.focus();
    m.ctx.editor.view.dispatch(m.ctx.editor.state.tr.setSelection(NodeSelection.create(m.ctx.editor.state.doc, 5)));
    const menu = slot(m, 'image-menu');
    expect(isShown(menu)).toBe(true);
    const e = keydown(m.ctx.textbox, 'F10', { altKey: true });
    expect(menu.contains(document.activeElement)).toBe(true);
    expect(e.defaultPrevented).toBe(true);
  });

  it('reaches the open table menu', () => {
    const m = make({ preset: presets.article, value: TABLE });
    m.ctx.editor.commands.setTextSelection(4);
    m.ctx.editor.view.focus();
    const menu = slot(m, 'table-menu');
    expect(isShown(menu)).toBe(true);
    keydown(m.ctx.textbox, 'F10', { altKey: true });
    expect(menu.contains(document.activeElement)).toBe(true);
  });

  it('reaches the toolbar when no menu is open, and is left alone when there is no toolbar', () => {
    const m = make({ preset: presets.full, value: '<p>one</p>' });
    const focus = vi.spyOn(m.ctx.toolbar!, 'focus');
    m.ctx.editor.view.focus();
    const e = keydown(m.ctx.textbox, 'F10', { altKey: true });
    expect(focus).toHaveBeenCalledTimes(1);
    expect(m.ctx.toolbar!.el.contains(document.activeElement)).toBe(true);
    expect(e.defaultPrevented).toBe(true);

  });

  it('is left alone when there is no menu and no toolbar to take it', () => {
    const { root, overlays } = bareOverlays();
    expect(keydown(root, 'F10', { altKey: true }).defaultPrevented).toBe(false);
    overlays.destroy();
  });

  it('skips a menu with nothing to focus and a dialog, and goes on to the toolbar', () => {
    const { root, overlays, ctx } = bareOverlays();
    const toolbar = vi.fn(() => true);
    ctx.toolbar = { focus: toolbar } as never;
    overlays.push({ kind: 'menu', el: document.createElement('div'), close: vi.fn(), focus: () => false });
    overlays.push({ kind: 'dialog', el: document.createElement('div'), close: vi.fn(), focus: () => true });
    expect(keydown(root, 'F10', { altKey: true }).defaultPrevented).toBe(true);
    expect(toolbar).toHaveBeenCalledTimes(1);
    overlays.destroy();
  });

  it('Escape in the toolbar sends focus back to the editor and is stopped', () => {
    const m = make({ preset: presets.full, value: '<p>one</p>' });
    m.ctx.editor.view.focus();
    keydown(m.ctx.textbox, 'F10', { altKey: true });
    const inToolbar = document.activeElement as HTMLElement;
    expect(m.ctx.toolbar!.el.contains(inToolbar)).toBe(true);
    const outside = vi.fn();
    document.body.addEventListener('keydown', outside);
    const e = keydown(inToolbar, 'Escape');
    document.body.removeEventListener('keydown', outside);
    expect(document.activeElement).toBe(m.ctx.textbox);
    expect(e.defaultPrevented).toBe(true);
    expect(outside).not.toHaveBeenCalled();
  });

  it('Escape from the editor itself is still left alone', () => {
    const m = make({ preset: presets.full, value: '<p>one</p>' });
    m.ctx.editor.view.focus();
    expect(keydown(m.ctx.textbox, 'Escape').defaultPrevented).toBe(false);
  });

  it('ignores F10 without Alt', () => {
    const m = make({ preset: presets.full, value: '<p>one</p>' });
    const focus = vi.spyOn(m.ctx.toolbar!, 'focus');
    keydown(m.ctx.textbox, 'F10');
    expect(focus).not.toHaveBeenCalled();
  });
});

describe('update pass', () => {
  it('measures every overlay before writing any, so one write cannot force layout for the next read', async () => {
    const { root, overlays } = bareOverlays();
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(rect({ top: 0, left: 0, right: 1000, bottom: 800 }));
    const first = document.createElement('div');
    const second = document.createElement('div');
    root.append(first, second);
    let x = 200;
    overlays.track(first, () => ({ top: 100, bottom: 120, left: x, right: x + 60 }));
    overlays.track(second, () => ({ top: 300, bottom: 320, left: 200, right: 260 }));
    const before = first.style.left;
    let seenAtRead: string | null = null;
    vi.spyOn(second, 'getBoundingClientRect').mockImplementation(() => {
      seenAtRead = first.style.left;
      return rect({ top: 0, left: 0, right: 100, bottom: 40 });
    });
    x = 500;
    window.dispatchEvent(new Event('scroll'));
    await frame();
    expect(first.style.left).not.toBe(before);
    expect(seenAtRead).toBe(before);
    overlays.destroy();
  });
});
