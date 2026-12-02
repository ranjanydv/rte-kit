import { afterEach, describe, expect, it, vi } from 'vitest';
import { TextSelection } from '@tiptap/pm/state';
import { presets } from '../../src/schema/presets';
import { mount, type Mounted } from '../helpers/editor';

const mounted: Mounted<never>[] = [];
const make = (opts: Parameters<typeof mount>[0]) => {
  const m = mount(opts);
  mounted.push(m as unknown as Mounted<never>);
  return m;
};
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
});

const item = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-rte-item=${id}]`)!;
const tick = () => new Promise((r) => setTimeout(r, 0));
const key = (el: Element, init: KeyboardEventInit) => {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(e);
  return e;
};
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';

describe('integration: the parts together', () => {
  it('setOptions rejects a bad icon override and leaves the live state usable', () => {
    const { instance, root, ctx } = make({ preset: presets.article, value: '<p>x</p>' });
    expect(() => instance.setOptions({ icons: { bold: 'not svg' } })).toThrow(/"bold" override/);
    // A rejected override must not stay behind: the next icon build would throw.
    expect(() => ctx.icon('bold')).not.toThrow();
    expect(() => instance.setOptions({ labels: { bold: 'Strong' } })).not.toThrow();
    expect(() => instance.setOptions({ icons: { bold: SVG } })).not.toThrow();
    expect(item(root, 'bold').querySelector('svg path')).not.toBeNull();
  });

  it('the fullscreen button toggles the root attribute, follows it, and Escape returns focus to it', async () => {
    const { root } = make({ preset: presets.article, value: '<p>x</p>' });
    const btn = item(root, 'fullscreen');
    btn.click();
    await tick();
    expect(root.hasAttribute('data-rte-fullscreen')).toBe(true);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    const esc = key(root.querySelector('.ProseMirror')!, { key: 'Escape' });
    await tick();
    expect(esc.defaultPrevented).toBe(true);
    expect(root.hasAttribute('data-rte-fullscreen')).toBe(false);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(btn);
  });

  it('Escape with nothing open is not stopped, so a host dialog still sees it', () => {
    const { root } = make({ preset: presets.article });
    const seen = vi.fn();
    document.body.addEventListener('keydown', seen);
    const e = key(root.querySelector('.ProseMirror')!, { key: 'Escape' });
    document.body.removeEventListener('keydown', seen);
    expect(e.defaultPrevented).toBe(false);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('Alt+F10 with no toolbar and no menu is left alone', () => {
    const { root } = make({ preset: presets.legal, toolbar: false, bubbleMenu: false });
    expect(key(root.querySelector('.ProseMirror')!, { key: 'F10', altKey: true }).defaultPrevented).toBe(false);
  });

  it('Alt+F10 focuses the toolbar', () => {
    const { root } = make({ preset: presets.article });
    const e = key(root.querySelector('.ProseMirror')!, { key: 'F10', altKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(root.querySelector('[data-rte-slot=toolbar]')!.contains(document.activeElement)).toBe(true);
  });

  it('the link button opens the link popover on a selection', () => {
    const { root, instance, ctx } = make({ preset: presets.article, value: '<p>hello</p>' });
    const { state, view } = instance.editor;
    view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, 1, 4)));
    item(root, 'link').click();
    expect(ctx.link?.isOpen).toBe(true);
  });

  it('the image button opens the picker only when an upload adapter is set', () => {
    const { root, instance } = make({ preset: presets.article });
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    const btn = item(root, 'image');
    btn.click();
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(click).not.toHaveBeenCalled();
    instance.setOptions({ upload: { adapter: { upload: () => new Promise(() => {}) } } });
    expect(btn.hasAttribute('aria-disabled')).toBe(false);
    btn.click();
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });
});
