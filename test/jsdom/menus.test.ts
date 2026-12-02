import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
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
  while (mounted.length) mounted.pop()!.cleanup();
  vi.restoreAllMocks();
});

type M = Mounted<never>;
const slot = (m: M, name: string) => m.root.querySelector<HTMLElement>(`[data-rte-slot=${name}]`);
const isShown = (el: Element | null) => !!el?.hasAttribute('data-test-popover');
const keydown = (target: Element, key: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};
const setSelection = (m: M, sel: (doc: import('@tiptap/pm/model').Node) => import('@tiptap/pm/state').Selection) => {
  const view = m.ctx.editor.view;
  view.focus();
  view.dispatch(view.state.tr.setSelection(sel(view.state.doc)));
};
const selectText = (m: M, from: number, to: number) => setSelection(m, (d) => TextSelection.create(d, from, to));
const selectNode = (m: M, pos: number) => setSelection(m, (d) => NodeSelection.create(d, pos));
const unrelatedTransaction = (m: M) => m.ctx.editor.view.dispatch(m.ctx.editor.state.tr.setMeta('unrelated', 1));

const TEXT = '<p>hello world</p>';
const TWO_IMAGES = '<p>one</p><img src="/a.png" alt="first"><img src="/b.png" alt="second">';
const CELLS = '<table><tbody><tr><td><p>a</p></td><td><p>b</p></td></tr><tr><td><p>c</p></td><td><p>d</p></td></tr></tbody></table>';
const IMAGE_CELL = '<table><tbody><tr><td><img src="/a.png" alt="cell"></td></tr></tbody></table>';

const imagePositions = (m: M) => {
  const out: number[] = [];
  m.ctx.editor.state.doc.descendants((n, pos) => {
    if (n.type.name === 'image') out.push(pos);
  });
  return out;
};

describe('bubble menu', () => {
  it('is a toolbar popover inside the root with its own label and the configured items', () => {
    const m = make({ preset: presets.full, value: TEXT, labels: { bubbleMenu: 'Format selection' } });
    const el = slot(m, 'bubble')!;
    expect(el.getAttribute('popover')).toBe('manual');
    expect(el.getAttribute('role')).toBe('toolbar');
    expect(el.getAttribute('aria-label')).toBe('Format selection');
    expect(el.parentElement).toBe(m.root);
    expect(el.querySelector('[data-rte-item=bold]')).not.toBeNull();
    expect(isShown(el)).toBe(false);
  });

  it('is absent when bubbleMenu is false', () => {
    const m = make({ preset: presets.full, value: TEXT, bubbleMenu: false });
    expect(slot(m, 'bubble')).toBeNull();
  });

  it('shows for a non-empty text selection with focus in the textbox and hides when it collapses', () => {
    const m = make({ preset: presets.full, value: TEXT });
    const el = slot(m, 'bubble')!;
    selectText(m, 3, 3);
    expect(isShown(el)).toBe(false);
    selectText(m, 1, 6);
    expect(isShown(el)).toBe(true);
    expect(el.hasAttribute('data-rte-active')).toBe(true);
    selectText(m, 4, 4);
    expect(isShown(el)).toBe(false);
  });

  it('registers on the overlay stack only while shown', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    expect(m.ctx.overlays.top()?.el).toBe(slot(m, 'bubble'));
    expect(m.ctx.overlays.top()?.kind).toBe('menu');
    selectText(m, 2, 2);
    expect(m.ctx.overlays.top()).toBeUndefined();
  });

  it('does not show without focus, and hides when focus moves outside the editor', () => {
    const m = make({ preset: presets.full, value: TEXT });
    const el = slot(m, 'bubble')!;
    const outside = document.createElement('input');
    document.body.append(outside);
    m.ctx.editor.view.dispatch(m.ctx.editor.state.tr.setSelection(TextSelection.create(m.ctx.editor.state.doc, 1, 6)));
    expect(isShown(el)).toBe(false);
    m.ctx.editor.view.focus();
    expect(isShown(el)).toBe(true);
    outside.focus();
    expect(isShown(el)).toBe(false);
    m.ctx.editor.view.focus();
    expect(isShown(el)).toBe(true);
    outside.remove();
  });

  it('stays while focus is inside the menu itself', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    slot(m, 'bubble')!.querySelector<HTMLElement>('button')!.focus();
    expect(isShown(slot(m, 'bubble'))).toBe(true);
  });

  it('hides while the link popover is open, so Tab cannot land on a covered button, and returns when it closes', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    expect(isShown(slot(m, 'bubble'))).toBe(true);
    m.ctx.link!.open();
    expect(document.activeElement).toBe(slot(m, 'link-popover')!.querySelector('input'));
    expect(isShown(slot(m, 'bubble'))).toBe(false);
    expect(slot(m, 'bubble')!.hasAttribute('data-rte-active')).toBe(false);
    m.ctx.link!.close(true);
    expect(isShown(slot(m, 'bubble'))).toBe(true);
  });

  it('Alt+F10 inside the link popover does not focus the hidden bubble', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    m.ctx.link!.open();
    const input = slot(m, 'link-popover')!.querySelector('input')!;
    keydown(input, 'F10', { altKey: true });
    expect(slot(m, 'bubble')!.contains(document.activeElement)).toBe(false);
  });

  it('opening the link popover from a focused bubble button keeps the popover open', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    slot(m, 'bubble')!.querySelector<HTMLElement>('button')!.focus();
    m.ctx.link!.open();
    expect(m.ctx.link!.isOpen).toBe(true);
    expect(isShown(slot(m, 'bubble'))).toBe(false);
  });

  it('hides on the open transaction even when the popover input takes no focus', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    slot(m, 'bubble')!.querySelector<HTMLElement>('button')!.focus();
    vi.spyOn(slot(m, 'link-popover')!.querySelector('input')!, 'focus').mockImplementation(() => {});
    m.ctx.link!.open();
    expect(isShown(slot(m, 'bubble'))).toBe(false);
  });

  it('moves focus to the editor before hiding a focused bubble button, so the browser blur does not close the popover', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    const bubble = slot(m, 'bubble')!;
    const hide = bubble.hidePopover.bind(bubble);
    vi.spyOn(bubble, 'hidePopover').mockImplementation(() => {
      hide();
      if (bubble.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    });
    bubble.querySelector<HTMLElement>('button')!.focus();
    m.ctx.link!.open();
    expect(m.ctx.link!.isOpen).toBe(true);
  });

  it('is not shown for an image node selection', () => {
    const m = make({ preset: presets.full, value: TWO_IMAGES });
    selectNode(m, imagePositions(m)[0]!);
    expect(isShown(slot(m, 'bubble'))).toBe(false);
  });

  it('Escape dismisses it until the selection next changes', () => {
    const m = make({ preset: presets.full, value: TEXT });
    const el = slot(m, 'bubble')!;
    selectText(m, 1, 6);
    keydown(m.ctx.textbox, 'Escape');
    expect(isShown(el)).toBe(false);
    unrelatedTransaction(m);
    expect(isShown(el)).toBe(false);
    selectText(m, 2, 7);
    expect(isShown(el)).toBe(true);
  });

  it('anchors to the selection range', async () => {
    const m = make({ preset: presets.full, value: TEXT });
    vi.spyOn(m.ctx.scroller, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 1000, bottom: 800 } as DOMRect);
    const coords = vi.spyOn(m.ctx.editor.view, 'coordsAtPos').mockImplementation(
      (pos) => ({ top: 100, bottom: 120, left: pos * 10, right: pos * 10 }) as ReturnType<typeof m.ctx.editor.view.coordsAtPos>,
    );
    selectText(m, 2, 8);
    expect(coords).toHaveBeenCalled();
    // centred between x=20 and x=80, 8px below the line
    expect(slot(m, 'bubble')!.style.top).toBe('128px');
    expect(slot(m, 'bubble')!.style.left).toBe('50px');
  });
});

describe('image menu', () => {
  const alt = (m: M) => slot(m, 'image-menu')!.querySelector<HTMLInputElement>('input')!;
  const button = (m: M, id: string) => slot(m, 'image-menu')!.querySelector<HTMLButtonElement>(`[data-rte-item=${id}]`)!;
  const altOf = (m: M, i: number) => m.ctx.editor.state.doc.nodeAt(imagePositions(m)[i]!)!.attrs.alt as unknown;

  it('shows for an image node selection with a labelled alt field, Apply and Remove', () => {
    const m = make({ preset: presets.full, value: TWO_IMAGES, labels: { altText: 'Describe the image' } });
    const el = slot(m, 'image-menu')!;
    expect(isShown(el)).toBe(false);
    selectNode(m, imagePositions(m)[0]!);
    expect(isShown(el)).toBe(true);
    expect(el.getAttribute('popover')).toBe('manual');
    expect(el.getAttribute('role')).toBe('toolbar');
    expect(el.getAttribute('aria-label')).toBe('Image options');
    // A visible label wraps the field, and is its only name (WCAG 3.3.2).
    const label = alt(m).closest('label')!;
    expect(label.textContent).toBe('Describe the image');
    expect(label.parentElement).toBe(el);
    expect(alt(m).hasAttribute('aria-label')).toBe(false);
    m.instance.setOptions({ labels: { altText: 'Alt text' } });
    expect(label.textContent).toBe('Alt text');
    expect(alt(m).value).toBe('first');
    expect(button(m, 'apply').getAttribute('aria-label')).toBe('Apply');
    expect(button(m, 'remove').getAttribute('aria-label')).toBe('Remove image');
    expect(m.ctx.overlays.top()?.el).toBe(el);
  });

  it('is absent with imageMenu false and in a preset without images', () => {
    expect(slot(make({ preset: presets.full, imageMenu: false }), 'image-menu')).toBeNull();
    expect(slot(make({ preset: presets.legal }), 'image-menu')).toBeNull();
  });

  it('Apply writes the trimmed alt, and an empty alt becomes null', () => {
    const m = make({ preset: presets.full, value: TWO_IMAGES });
    selectNode(m, imagePositions(m)[0]!);
    alt(m).value = '  a cat  ';
    button(m, 'apply').click();
    expect(altOf(m, 0)).toBe('a cat');
    alt(m).value = '   ';
    button(m, 'apply').click();
    expect(altOf(m, 0)).toBeNull();
  });

  it('Enter applies, unless an IME composition is active', () => {
    const m = make({ preset: presets.full, value: TWO_IMAGES });
    selectNode(m, imagePositions(m)[0]!);
    alt(m).value = 'composed';
    expect(keydown(alt(m), 'Enter', { isComposing: true }).defaultPrevented).toBe(true);
    keydown(alt(m), 'Enter', { keyCode: 229 });
    expect(altOf(m, 0)).toBe('first');
    keydown(alt(m), 'Enter');
    expect(altOf(m, 0)).toBe('composed');
  });

  it('Remove deletes the selected image', () => {
    const m = make({ preset: presets.full, value: TWO_IMAGES });
    selectNode(m, imagePositions(m)[1]!);
    button(m, 'remove').click();
    expect(imagePositions(m)).toHaveLength(1);
    expect(altOf(m, 0)).toBe('first');
  });

  it('keeps the alt draft through unrelated transactions and re-seeds for another image (B36)', () => {
    const m = make({ preset: presets.full, value: TWO_IMAGES });
    const [a, b] = imagePositions(m) as [number, number];
    selectNode(m, a);
    alt(m).value = 'my draft';
    unrelatedTransaction(m);
    unrelatedTransaction(m);
    expect(alt(m).value).toBe('my draft');
    selectNode(m, b);
    expect(alt(m).value).toBe('second');
    selectNode(m, a);
    expect(alt(m).value).toBe('first');
  });

  it('drops an unapplied draft when the menu closes, so reselecting the same image shows its real alt', () => {
    const m = make({ preset: presets.full, value: TWO_IMAGES });
    const [a] = imagePositions(m) as [number];
    selectNode(m, a);
    alt(m).value = 'abandoned';
    selectText(m, 1, 3);
    expect(isShown(slot(m, 'image-menu'))).toBe(false);
    selectNode(m, a);
    expect(alt(m).value).toBe('first');
    // Escape closes the menu too.
    alt(m).value = 'abandoned again';
    keydown(m.ctx.textbox, 'Escape');
    selectNode(m, imagePositions(m)[1]!);
    selectNode(m, a);
    expect(alt(m).value).toBe('first');
  });

  it('re-seeds when the same node object is selected at another position', () => {
    const m = make({ preset: presets.full, value: '<p>one</p><img src="/a.png" alt="shared">' });
    const view = m.ctx.editor.view;
    const node = view.state.doc.lastChild!;
    view.dispatch(view.state.tr.insert(view.state.doc.content.size, node));
    const [a, b] = imagePositions(m) as [number, number];
    expect(view.state.doc.nodeAt(a)).toBe(view.state.doc.nodeAt(b));
    selectNode(m, a);
    alt(m).value = 'draft';
    selectNode(m, b);
    expect(alt(m).value).toBe('shared');
  });

  it('hides when the selection leaves the image and when the editor is not focused', () => {
    const m = make({ preset: presets.full, value: TWO_IMAGES });
    const el = slot(m, 'image-menu')!;
    selectNode(m, imagePositions(m)[0]!);
    selectText(m, 1, 3);
    expect(isShown(el)).toBe(false);
    selectNode(m, imagePositions(m)[0]!);
    const outside = document.createElement('input');
    document.body.append(outside);
    outside.focus();
    expect(isShown(el)).toBe(false);
    outside.remove();
  });

  it('anchors to the image element', async () => {
    const m = make({ preset: presets.full, value: TWO_IMAGES });
    vi.spyOn(m.ctx.scroller, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 1000, bottom: 800 } as DOMRect);
    const img = m.ctx.editor.view.nodeDOM(imagePositions(m)[0]!) as HTMLElement;
    vi.spyOn(img, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 200, left: 300, right: 400 } as DOMRect);
    selectNode(m, imagePositions(m)[0]!);
    // The menu may already be up for the last image, which a fresh editor selects: the move lands next frame.
    await new Promise<void>((r) => window.requestAnimationFrame(() => r()));
    expect(slot(m, 'image-menu')!.style.top).toBe('208px');
    expect(slot(m, 'image-menu')!.style.left).toBe('350px');
  });

  it('wins over the table menu for an image inside a cell, and removing a sole image leaves a valid cell', () => {
    const m = make({ preset: presets.article, value: IMAGE_CELL });
    selectNode(m, imagePositions(m)[0]!);
    expect(isShown(slot(m, 'image-menu'))).toBe(true);
    expect(isShown(slot(m, 'table-menu'))).toBe(false);
    button(m, 'remove').click();
    expect(imagePositions(m)).toHaveLength(0);
    expect(() => m.ctx.editor.state.doc.check()).not.toThrow();
  });
});

describe('table menu', () => {
  const IDS = ['rowAddBefore', 'rowAddAfter', 'rowDelete', 'colAddBefore', 'colAddAfter', 'colDelete', 'mergeCells', 'splitCell', 'headerRow', 'tableDelete'];
  const buttons = (m: M) => [...slot(m, 'table-menu')!.querySelectorAll<HTMLButtonElement>('button')];
  const rows = (m: M) => m.ctx.editor.state.doc.firstChild!.childCount;
  const cursorInCell = (m: M) => {
    m.ctx.editor.view.focus();
    m.ctx.editor.commands.setTextSelection(4);
  };

  it('shows for a cursor inside a table with the ten commands in order, labelled', () => {
    const m = make({ preset: presets.article, value: CELLS });
    const el = slot(m, 'table-menu')!;
    expect(isShown(el)).toBe(false);
    cursorInCell(m);
    expect(isShown(el)).toBe(true);
    expect(el.getAttribute('role')).toBe('toolbar');
    expect(el.getAttribute('popover')).toBe('manual');
    expect(el.getAttribute('aria-label')).toBe('Table options');
    expect(buttons(m).map((b) => b.dataset.rteItem)).toEqual(IDS);
    expect(buttons(m)[0]!.getAttribute('aria-label')).toBe('Add row before');
    expect(buttons(m).every((b) => b.querySelector('[data-rte-icon]'))).toBe(true);
    expect(m.ctx.overlays.top()?.el).toBe(el);
  });

  it('disables unavailable commands with aria-disabled, keeping them focusable', () => {
    const m = make({ preset: presets.article, value: CELLS });
    cursorInCell(m);
    const disabled = Object.fromEntries(buttons(m).map((b) => [b.dataset.rteItem, b.getAttribute('aria-disabled') === 'true']));
    expect(disabled.rowAddAfter).toBe(false);
    expect(disabled.mergeCells).toBe(true);
    expect(disabled.splitCell).toBe(true);
    expect(buttons(m).every((b) => !b.disabled)).toBe(true);
  });

  it('ignores a click on a disabled command, and enables merge for a cell selection', () => {
    const m = make({ preset: presets.article, value: CELLS });
    cursorInCell(m);
    const merge = () => buttons(m).find((b) => b.dataset.rteItem === 'mergeCells')!;
    merge().click();
    expect(m.ctx.editor.state.doc.firstChild!.child(0).childCount).toBe(2);
    setSelection(m, (d) => {
      const first = d.resolve(2);
      const second = d.resolve(d.firstChild!.child(0).child(0).nodeSize + 2);
      return new CellSelection(first, second);
    });
    expect(isShown(slot(m, 'table-menu'))).toBe(true);
    expect(merge().getAttribute('aria-disabled')).not.toBe('true');
    merge().click();
    expect(m.ctx.editor.state.doc.firstChild!.child(0).childCount).toBe(1);
  });

  it('runs a command from its button', () => {
    const m = make({ preset: presets.article, value: CELLS });
    cursorInCell(m);
    expect(rows(m)).toBe(2);
    buttons(m).find((b) => b.dataset.rteItem === 'rowAddAfter')!.click();
    expect(rows(m)).toBe(3);
    buttons(m).find((b) => b.dataset.rteItem === 'tableDelete')!.click();
    expect(m.ctx.editor.state.doc.firstChild!.type.name).toBe('paragraph');
  });

  it('hides when the selection leaves the table, and is absent with tableMenu false or no table', () => {
    const m = make({ preset: presets.article, value: `${CELLS}<p>after</p>` });
    cursorInCell(m);
    expect(isShown(slot(m, 'table-menu'))).toBe(true);
    m.ctx.editor.commands.setTextSelection(m.ctx.editor.state.doc.content.size - 2);
    expect(isShown(slot(m, 'table-menu'))).toBe(false);
    expect(slot(make({ preset: presets.article, value: CELLS, tableMenu: false }), 'table-menu')).toBeNull();
    expect(slot(make({ preset: presets.full }), 'table-menu')).toBeNull();
  });

  it('anchors to the table element', () => {
    const m = make({ preset: presets.article, value: CELLS });
    vi.spyOn(m.ctx.scroller, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 1000, bottom: 800 } as DOMRect);
    const table = m.ctx.editor.view.nodeDOM(0) as HTMLElement;
    vi.spyOn(table, 'getBoundingClientRect').mockReturnValue({ top: 50, bottom: 150, left: 100, right: 500 } as DOMRect);
    cursorInCell(m);
    expect(slot(m, 'table-menu')!.style.top).toBe('158px');
    expect(slot(m, 'table-menu')!.style.left).toBe('300px');
  });
});

describe('every menu', () => {
  it('closes on setEditable(false) and comes back on true (B12)', () => {
    const m = make({ preset: presets.article, value: `<p>hello world</p>${CELLS}` });
    selectText(m, 1, 6);
    expect(isShown(slot(m, 'bubble'))).toBe(true);
    m.instance.setEditable(false);
    expect(isShown(slot(m, 'bubble'))).toBe(false);
    expect(m.ctx.overlays.top()).toBeUndefined();
    m.instance.setEditable(true);
    expect(isShown(slot(m, 'bubble'))).toBe(true);
  });

  it('stays closed while the editor is read-only', () => {
    const m = make({ preset: presets.full, value: TEXT, editable: false });
    selectText(m, 1, 6);
    expect(isShown(slot(m, 'bubble'))).toBe(false);
  });

  it('stays closed on a later transaction while read-only, even with the focus still in the content', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    expect(isShown(slot(m, 'bubble'))).toBe(true);
    m.instance.setEditable(false);
    expect(document.activeElement).toBe(m.ctx.textbox);
    unrelatedTransaction(m);
    expect(isShown(slot(m, 'bubble'))).toBe(false);
  });

  it('Escape closing returns focus to the editor', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    slot(m, 'bubble')!.querySelector<HTMLElement>('button')!.focus();
    keydown(slot(m, 'bubble')!.querySelector('button')!, 'Escape');
    expect(document.activeElement).toBe(m.ctx.textbox);
  });

  it('reopen from editor state on the next transaction when the browser closed them', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    const el = slot(m, 'bubble')!;
    el.hidePopover();
    expect(isShown(el)).toBe(false);
    unrelatedTransaction(m);
    expect(isShown(el)).toBe(true);
  });

  it('follow a live label change', () => {
    const m = make({ preset: presets.full, value: TEXT });
    m.instance.setOptions({ labels: { bubbleMenu: 'Fmt', bold: 'Fett' } });
    expect(slot(m, 'bubble')!.getAttribute('aria-label')).toBe('Fmt');
    expect(slot(m, 'bubble')!.querySelector('[data-rte-item=bold]')!.getAttribute('aria-label')).toBe('Fett');
  });

  it('are removed on destroy, with no overlay left behind', () => {
    const m = make({ preset: presets.article, value: TEXT });
    selectText(m, 1, 6);
    const { overlays } = m.ctx;
    m.instance.destroy();
    expect(m.root.querySelector('[popover]')).toBeNull();
    expect(overlays.top()).toBeUndefined();
    mounted.pop();
    m.root.remove();
  });

  it('do not press the editor out of focus when their padding is clicked', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    slot(m, 'bubble')!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    const alt = make({ preset: presets.full, value: TWO_IMAGES });
    selectNode(alt, imagePositions(alt)[0]!);
    const inputDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    slot(alt, 'image-menu')!.querySelector('input')!.dispatchEvent(inputDown);
    expect(inputDown.defaultPrevented).toBe(false);
  });
});

describe('menu keyboard: one tab stop, arrows move', () => {
  const controls = (el: Element) => [...el.querySelectorAll<HTMLElement>('button, select')];
  const stops = (el: Element) => controls(el).map((c) => c.tabIndex);

  it('the bubble menu is a roving toolbar that starts at its first control each time it opens', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    const el = slot(m, 'bubble')!;
    const items = controls(el);
    expect(items.length).toBeGreaterThan(2);
    expect(stops(el)).toEqual(items.map((_, i) => (i === 0 ? 0 : -1)));
    items[0]!.focus();
    expect(keydown(items[0]!, 'ArrowRight').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[1]);
    expect(stops(el).filter((t) => t === 0)).toHaveLength(1);
    expect(items[1]!.tabIndex).toBe(0);
    keydown(items[1]!, 'End');
    expect(document.activeElement).toBe(items.at(-1));
    keydown(items.at(-1)!, 'ArrowRight');
    expect(document.activeElement).toBe(items[0]);
    keydown(items[0]!, 'ArrowLeft');
    expect(document.activeElement).toBe(items.at(-1));
    keydown(items.at(-1)!, 'Home');
    expect(document.activeElement).toBe(items[0]);
    // Moves the stop away, closes the menu and opens it again.
    keydown(items[0]!, 'ArrowRight');
    expect(items[1]!.tabIndex).toBe(0);
    selectText(m, 2, 2);
    expect(isShown(el)).toBe(false);
    selectText(m, 1, 6);
    expect(stops(el)).toEqual(items.map((_, i) => (i === 0 ? 0 : -1)));
  });

  it('the table menu has one tab stop', () => {
    const m = make({ preset: presets.article, value: CELLS });
    m.ctx.editor.commands.setTextSelection(4);
    m.ctx.editor.view.focus();
    const el = slot(m, 'table-menu')!;
    expect(isShown(el)).toBe(true);
    expect(controls(el)).toHaveLength(10);
    expect(stops(el).filter((t) => t === 0)).toHaveLength(1);
    const first = controls(el)[0]!;
    first.focus();
    keydown(first, 'ArrowRight');
    expect(document.activeElement).toBe(controls(el)[1]);
  });

  it('the image menu keeps its alt field in the tab order and its buttons roving; the field keeps its arrow keys', () => {
    const m = make({ preset: presets.full, value: TWO_IMAGES });
    selectNode(m, imagePositions(m)[0]!);
    const el = slot(m, 'image-menu')!;
    const field = el.querySelector<HTMLInputElement>('input')!;
    const [apply, remove] = controls(el) as [HTMLElement, HTMLElement];
    expect(field.tabIndex).toBe(0);
    expect([apply.tabIndex, remove.tabIndex]).toEqual([0, -1]);
    field.focus();
    for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) expect(keydown(field, key).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(field);
    apply.focus();
    keydown(apply, 'ArrowRight');
    expect(document.activeElement).toBe(remove);
  });
});
