import { afterEach, describe, expect, it, vi } from 'vitest';
import { TextSelection } from '@tiptap/pm/state';
import type { Ctx, ToolbarControl } from '../../src/editor/contracts';
import { presets } from '../../src/schema/presets';
import { mount, type Mounted } from '../helpers/editor';

const mounted: Mounted<never>[] = [];
const make = (opts: Partial<Parameters<typeof mount>[0]> = {}) => {
  const m = mount({ preset: presets.full, value: '<p>hello</p>', ...opts });
  mounted.push(m as unknown as Mounted<never>);
  return m;
};
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

// The real toolbar is another package's; the toggle is a button the fake toolbar knows how to focus.
function fakeToolbar(ctx: Ctx) {
  const el = document.createElement('div');
  const toggle = document.createElement('button');
  toggle.dataset.rteItem = 'fullscreen';
  el.append(toggle);
  ctx.root.insertBefore(el, ctx.scroller);
  const focus = vi.fn((id?: string) => {
    if (id !== 'fullscreen') return false;
    toggle.focus();
    return true;
  });
  ctx.toolbar = { el, focus, destroy() {} } satisfies ToolbarControl;
  return { toggle, focus };
}

function outsideButton() {
  const b = document.createElement('button');
  document.body.append(b);
  return b;
}

const attrsOf = (el: Element) => [...el.attributes].map((a) => `${a.name}=${a.value}`).sort();
const pageState = () => ({ html: attrsOf(document.documentElement), body: attrsOf(document.body) });

describe('fullscreen and read-only', () => {
  it('leaves fullscreen when the editor turns read-only, and does not come back when it is editable again', () => {
    const { ctx, root, instance } = make();
    ctx.fullscreen!.enter();
    expect(root.hasAttribute('data-rte-fullscreen')).toBe(true);
    instance.setEditable(false);
    expect(ctx.fullscreen!.active).toBe(false);
    expect(root.hasAttribute('data-rte-fullscreen')).toBe(false);
    instance.setEditable(true);
    expect(ctx.fullscreen!.active).toBe(false);
  });

  it('stays on while the editor remains editable (positive control)', () => {
    const { ctx, instance } = make();
    ctx.fullscreen!.enter();
    instance.setEditable(true);
    expect(ctx.fullscreen!.active).toBe(true);
  });
});

describe('fullscreen', () => {
  it('is not mounted when fullscreen is false', () => {
    const { ctx } = make({ fullscreen: false });
    expect(ctx.fullscreen).toBeNull();
  });

  it('enter and exit toggle the attribute, focus the content, and return focus to the toggle', () => {
    const { ctx, root, instance } = make();
    const { toggle, focus } = fakeToolbar(ctx);
    const fs = ctx.fullscreen!;
    expect(fs.active).toBe(false);
    toggle.focus();

    fs.toggle();
    expect(fs.active).toBe(true);
    expect(root.hasAttribute('data-rte-fullscreen')).toBe(true);
    expect(document.activeElement).toBe(instance.editor.view.dom);

    fs.toggle();
    expect(fs.active).toBe(false);
    expect(root.hasAttribute('data-rte-fullscreen')).toBe(false);
    expect(focus).toHaveBeenCalledWith('fullscreen');
    expect(document.activeElement).toBe(toggle);
  });

  it('enter and exit are idempotent', () => {
    const { ctx, root } = make();
    const { focus } = fakeToolbar(ctx);
    const fs = ctx.fullscreen!;
    fs.exit();
    expect(focus).not.toHaveBeenCalled();
    fs.enter();
    fs.enter();
    expect(root.hasAttribute('data-rte-fullscreen')).toBe(true);
    fs.exit();
    fs.exit();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('Escape exits and returns focus to the toggle', () => {
    const { ctx, root, instance } = make();
    const { toggle } = fakeToolbar(ctx);
    ctx.fullscreen!.enter();
    instance.editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(root.hasAttribute('data-rte-fullscreen')).toBe(false);
    expect(document.activeElement).toBe(toggle);
  });

  it('exit without a toolbar leaves focus where it is', () => {
    const { ctx, instance } = make({ toolbar: false });
    ctx.fullscreen!.enter();
    ctx.fullscreen!.exit();
    expect(document.activeElement).toBe(instance.editor.view.dom);
  });

  it('a focusout to an outside button exits and does not steal focus back', () => {
    const { ctx, root } = make();
    const { focus } = fakeToolbar(ctx);
    const outside = outsideButton();
    ctx.fullscreen!.enter();

    outside.focus();

    expect(root.hasAttribute('data-rte-fullscreen')).toBe(false);
    expect(ctx.fullscreen!.active).toBe(false);
    expect(focus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(outside);
  });

  it('a focusout to something inside the root, such as the toolbar or a popover, keeps fullscreen', () => {
    const { ctx, root } = make();
    const { toggle } = fakeToolbar(ctx);
    const popover = document.createElement('div');
    const input = document.createElement('input');
    popover.append(input);
    root.append(popover);
    ctx.fullscreen!.enter();

    toggle.focus();
    expect(root.hasAttribute('data-rte-fullscreen')).toBe(true);
    input.focus();
    expect(root.hasAttribute('data-rte-fullscreen')).toBe(true);
  });

  it('a focusout with no relatedTarget (a window blur) keeps fullscreen', () => {
    const { ctx, root, instance } = make();
    ctx.fullscreen!.enter();
    instance.editor.view.dom.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    expect(root.hasAttribute('data-rte-fullscreen')).toBe(true);
    expect(ctx.fullscreen!.active).toBe(true);
  });

  it('a focusout while not in fullscreen does nothing', () => {
    const { ctx, instance } = make();
    const { focus } = fakeToolbar(ctx);
    const outside = outsideButton();
    instance.editor.view.focus();
    outside.focus();
    expect(focus).not.toHaveBeenCalled();
    expect(ctx.fullscreen!.active).toBe(false);
  });

  it('leaves html and body, the top layer and the rest of the page alone', () => {
    const showModal = vi.fn();
    const requestFullscreen = vi.fn();
    HTMLDialogElement.prototype.showModal = showModal;
    Object.defineProperty(Element.prototype, 'requestFullscreen', { value: requestFullscreen, configurable: true });
    const sibling = outsideButton();
    const live = document.createElement('div');
    live.setAttribute('role', 'status');
    document.body.append(live);
    const before = pageState();
    const { ctx, root } = make();
    fakeToolbar(ctx);
    const beforeBody = attrsOf(document.body);

    ctx.fullscreen!.enter();
    expect(attrsOf(document.documentElement)).toEqual(before.html);
    expect(attrsOf(document.body)).toEqual(beforeBody);
    expect(document.documentElement.style.cssText).toBe('');
    expect(document.body.style.cssText).toBe('');
    expect(document.querySelectorAll('[inert]')).toHaveLength(0);
    expect(sibling.closest('[inert]')).toBeNull();
    expect(live.closest('[inert]')).toBeNull();
    expect(root.hasAttribute('popover')).toBe(false);
    expect(showModal).not.toHaveBeenCalled();
    expect(requestFullscreen).not.toHaveBeenCalled();

    ctx.fullscreen!.exit();
    expect(attrsOf(document.documentElement)).toEqual(before.html);
    expect(attrsOf(document.body)).toEqual(beforeBody);
    expect(document.body.style.cssText).toBe('');
    delete (Element.prototype as { requestFullscreen?: unknown }).requestFullscreen;
  });

  it('destroy exits and removes its focusout listener, and a second destroy is harmless', () => {
    const { ctx, root } = make();
    const remove = vi.spyOn(root, 'removeEventListener');
    const fs = ctx.fullscreen!;
    fs.enter();
    fs.destroy();
    expect(root.hasAttribute('data-rte-fullscreen')).toBe(false);
    expect(fs.active).toBe(false);
    expect(remove).toHaveBeenCalledWith('focusout', expect.any(Function));
    expect(() => fs.destroy()).not.toThrow();
  });
});

describe('open menus', () => {
  const frame = () => new Promise<void>((r) => window.requestAnimationFrame(() => r()));

  it('are repositioned after entering fullscreen, with no transaction', async () => {
    const m = make();
    vi.spyOn(m.ctx.scroller, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 1000, bottom: 800 } as DOMRect);
    vi.spyOn(m.ctx.editor.view, 'coordsAtPos').mockReturnValue({ top: 100, bottom: 120, left: 20, right: 80 });
    const view = m.ctx.editor.view;
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 4)));
    const bubble = m.root.querySelector<HTMLElement>('[data-rte-slot=bubble]')!;
    await frame();
    const reads = vi.spyOn(bubble, 'getBoundingClientRect');
    m.ctx.fullscreen!.enter();
    await frame();
    expect(reads).toHaveBeenCalled();
  });
});
