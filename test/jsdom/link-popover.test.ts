import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TextSelection } from '@tiptap/pm/state';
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
const dialog = (m: M) => m.root.querySelector<HTMLElement>('[data-rte-slot=link-popover]')!;
const urlInput = (m: M) => dialog(m).querySelector<HTMLInputElement>('input:not([role=switch])')!;
const field = (m: M, name: string) => dialog(m).querySelector<HTMLInputElement>(`[data-rte-field=${name}] input`);
const action = (m: M, name: string) => dialog(m).querySelector<HTMLButtonElement>(`[data-rte-action=${name}]`)!;
const isShown = (el: Element) => el.hasAttribute('data-test-popover');
const keydown = (target: Element, key: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};
const selectText = (m: M, from: number, to: number) => {
  const view = m.ctx.editor.view;
  view.focus();
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
};
const html = (m: M) => m.ctx.editor.getHTML();
const linkAttrs = (m: M) => m.ctx.editor.getAttributes('link');
const setSwitch = (m: M, name: string, on: boolean) => {
  const box = field(m, name)!;
  if (box.checked !== on) box.click();
};
// Types an address and applies it on the current selection.
const applyLink = (m: M, href: string, opts: { newTab?: boolean; follow?: boolean } = {}) => {
  m.ctx.link!.open();
  urlInput(m).value = href;
  if (opts.newTab !== undefined) setSwitch(m, 'newTab', opts.newTab);
  if (opts.follow !== undefined) setSwitch(m, 'follow', opts.follow);
  action(m, 'apply').click();
};

const TEXT = '<p>hello world</p>';

describe('structure', () => {
  it('is a manual popover dialog inside the root, named, with no form', () => {
    const m = make({ preset: presets.full, value: TEXT, labels: { linkDialog: 'Edit link' } });
    const el = dialog(m);
    expect(el.tagName).toBe('DIALOG');
    expect(el.getAttribute('popover')).toBe('manual');
    expect(el.getAttribute('aria-label')).toBe('Edit link');
    expect(el.parentElement).toBe(m.root);
    expect(m.root.querySelector('form')).toBeNull();
    expect(isShown(el)).toBe(false);
  });

  it('has a labelled URL input and two labelled switches that carry no form name', () => {
    const m = make({ preset: presets.full, value: TEXT });
    const url = urlInput(m);
    expect(url.getAttribute('inputmode')).toBe('url');
    expect(url.labels?.[0]?.textContent).toContain('Link URL');
    const switches = [...dialog(m).querySelectorAll<HTMLInputElement>('input[role=switch]')];
    expect(switches.map((s) => s.type)).toEqual(['checkbox', 'checkbox']);
    expect(switches.map((s) => s.labels?.[0]?.textContent?.trim())).toEqual(['Open in new tab', 'Search engines follow']);
    expect([url, ...switches].every((i) => !i.name)).toBe(true);
    expect(action(m, 'apply').textContent).toBe('Apply');
    expect(action(m, 'cancel').textContent).toBe('Cancel');
  });

  it('has no popover in a preset without a link mark', () => {
    const m = make({ preset: { ...presets.legal, marks: { bold: true } } });
    expect(dialog(m)).toBeNull();
    expect(m.ctx.link).toBeNull();
  });

  it('hides the switches in a force preset', () => {
    const m = make({ preset: presets.post, value: TEXT });
    expect([...dialog(m).querySelectorAll('input[role=switch]')].filter((s) => !s.closest('[hidden]'))).toHaveLength(0);
  });

  it('follows a live label change', () => {
    const m = make({ preset: presets.full, value: TEXT });
    m.instance.setOptions({ labels: { linkUrl: 'Address', apply: 'Save', linkNewTab: 'New tab' } });
    expect(urlInput(m).labels?.[0]?.textContent).toContain('Address');
    expect(action(m, 'apply').textContent).toBe('Save');
    expect(field(m, 'newTab')!.labels?.[0]?.textContent?.trim()).toBe('New tab');
  });
});

describe('open', () => {
  it('seeds a new link: empty URL, new tab on, follow off, focus in the URL input, on the overlay stack', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    m.ctx.link!.open();
    expect(m.ctx.link!.isOpen).toBe(true);
    expect(isShown(dialog(m))).toBe(true);
    expect(urlInput(m).value).toBe('');
    expect(field(m, 'newTab')!.checked).toBe(true);
    expect(field(m, 'follow')!.checked).toBe(false);
    expect(document.activeElement).toBe(urlInput(m));
    expect(m.ctx.overlays.top()).toMatchObject({ kind: 'dialog', el: dialog(m) });
    expect(action(m, 'remove').hidden).toBe(true);
  });

  it('seeds an existing link from its attributes and extends the selection over it', () => {
    const m = make({
      preset: presets.full,
      value: '<p>a <a href="https://x.test/p" target="_self" rel="">linked text</a> b</p>',
    });
    selectText(m, 6, 6);
    m.ctx.link!.open();
    expect(urlInput(m).value).toBe('https://x.test/p');
    expect(field(m, 'newTab')!.checked).toBe(false);
    expect(field(m, 'follow')!.checked).toBe(true);
    expect(action(m, 'remove').hidden).toBe(false);
    const { from, to } = m.ctx.editor.state.selection;
    expect(m.ctx.editor.state.doc.textBetween(from, to)).toBe('linked text');
  });

  it('does not open while the editor is read-only', () => {
    const m = make({ preset: presets.full, value: TEXT, editable: false });
    m.ctx.link!.open();
    expect(m.ctx.link!.isOpen).toBe(false);
    expect(isShown(dialog(m))).toBe(false);
  });

  it('marks the target range with an inline decoration while open (B36)', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    expect(m.ctx.textbox.querySelector('[data-rte-target]')).toBeNull();
    m.ctx.link!.open();
    const marked = m.ctx.textbox.querySelector('[data-rte-target]');
    expect(marked?.textContent).toBe('hello');
    m.ctx.link!.close(true);
    expect(m.ctx.textbox.querySelector('[data-rte-target]')).toBeNull();
  });

  it('closes when the editor becomes read-only, and on destroy', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    m.ctx.link!.open();
    m.instance.setEditable(false);
    expect(m.ctx.link!.isOpen).toBe(false);
    expect(isShown(dialog(m))).toBe(false);

    m.instance.setEditable(true);
    selectText(m, 1, 6);
    m.ctx.link!.open();
    const { overlays } = m.ctx;
    m.instance.destroy();
    expect(m.root.querySelector('dialog')).toBeNull();
    expect(overlays.top()).toBeUndefined();
    mounted.pop();
    m.root.remove();
  });
});

describe('B1: explicit target and rel round-trip', () => {
  const cases = [
    { newTab: true, follow: false, target: '_blank', rel: 'noopener noreferrer nofollow' },
    { newTab: true, follow: true, target: '_blank', rel: 'noopener' },
    { newTab: false, follow: false, target: '_self', rel: 'noreferrer nofollow' },
    { newTab: false, follow: true, target: '_self', rel: '' },
  ];
  it.each(cases)('newTab=$newTab follow=$follow', ({ newTab, follow, target, rel }) => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    applyLink(m, 'https://example.com/page', { newTab, follow });
    expect(linkAttrs(m)).toMatchObject({ href: 'https://example.com/page', target, rel });
    const saved = html(m);
    expect(saved).toContain(`target="${target}"`);
    expect(saved).toContain(`rel="${rel}"`);

    m.instance.setValue('<p>reset</p>');
    m.instance.setValue(saved);
    expect(html(m)).toBe(saved);
    selectText(m, 3, 3);
    m.ctx.link!.open();
    expect(urlInput(m).value).toBe('https://example.com/page');
    expect(field(m, 'newTab')!.checked).toBe(newTab);
    expect(field(m, 'follow')!.checked).toBe(follow);
    expect(linkAttrs(m)).toMatchObject({ target, rel });
  });
});

describe('B35: what Apply accepts', () => {
  it('keeps /path, #frag and ?q relative when the preset allows it', () => {
    for (const href of ['/path', '#frag', '?q=1']) {
      const m = make({ preset: presets.full, value: TEXT });
      selectText(m, 1, 6);
      applyLink(m, href);
      expect(linkAttrs(m).href).toBe(href);
      expect(m.ctx.link!.isOpen).toBe(false);
    }
  });

  it('prefixes https:// to a bare domain only', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    applyLink(m, 'example.com/docs');
    expect(linkAttrs(m).href).toBe('https://example.com/docs');
  });

  it.each(['/path', '#frag'])('rejects %s in a preset without relative links, and stays open', (href) => {
    const notify = vi.fn();
    const m = make({ preset: presets.post, value: TEXT, notify });
    selectText(m, 1, 6);
    applyLink(m, href);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.lastCall![0]).toMatchObject({ code: 'unsafe-url' });
    expect(m.ctx.link!.isOpen).toBe(true);
    expect(html(m)).not.toContain('<a ');
  });

  it('rejects a javascript: URL once, flags the input, and clears the flag when the user types', () => {
    const notify = vi.fn();
    const m = make({ preset: presets.full, value: TEXT, notify });
    selectText(m, 1, 6);
    applyLink(m, 'javascript:alert(1)');
    expect(notify).toHaveBeenCalledTimes(1);
    expect(m.ctx.link!.isOpen).toBe(true);
    expect(urlInput(m).getAttribute('aria-invalid')).toBe('true');
    expect(urlInput(m).hasAttribute('data-rte-invalid')).toBe(true);
    expect(html(m)).not.toContain('<a ');

    urlInput(m).value = 'https://ok.test';
    urlInput(m).dispatchEvent(new Event('input', { bubbles: true }));
    expect(urlInput(m).hasAttribute('aria-invalid')).toBe(false);
    expect(urlInput(m).hasAttribute('data-rte-invalid')).toBe(false);
    action(m, 'apply').click();
    expect(linkAttrs(m).href).toBe('https://ok.test');
    expect(m.ctx.link!.isOpen).toBe(false);
  });

  it('in a force preset writes the href only and leaves target and rel to the rule', () => {
    const m = make({ preset: presets.post, value: TEXT });
    selectText(m, 1, 6);
    applyLink(m, 'https://example.com');
    expect(html(m)).toContain('href="https://example.com"');
    expect(html(m)).toContain('target="_blank"');
    expect(html(m)).toContain('rel="noopener noreferrer nofollow"');
  });
});

describe('popover state beyond the link itself', () => {
  it('a custom force rule decides target and rel, whatever the hidden switches say', () => {
    const rule = presets.post.marks.link!;
    const preset = { ...presets.post, marks: { ...presets.post.marks, link: { ...rule, force: { target: '_self' as const, rel: 'nofollow' } } } };
    const m = make({ preset, value: TEXT });
    selectText(m, 1, 6);
    applyLink(m, 'https://example.com');
    expect(html(m)).toContain('target="_self"');
    expect(html(m)).toContain('rel="nofollow"');
    expect(html(m)).not.toContain('_blank');
  });

  it('links the text it was opened on after the document changes in front of it', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 7, 12);
    m.ctx.link!.open();
    const view = m.ctx.editor.view;
    view.dispatch(view.state.tr.insertText('XX', 1));
    urlInput(m).value = 'https://example.com';
    action(m, 'apply').click();
    expect(html(m)).toMatch(/XXhello <a [^>]*>world<\/a>/);
  });

  it('closes when the input is blurred because its range scrolled out of view, but not for a window blur', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    m.ctx.link!.open();
    expect(dialog(m).hasAttribute('data-rte-active')).toBe(true);
    const blur = () => m.root.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    blur();
    expect(m.ctx.link!.isOpen).toBe(true);
    dialog(m).removeAttribute('data-rte-active');
    blur();
    expect(m.ctx.link!.isOpen).toBe(false);
  });

  it.each(['toolbar', 'bubble'])('the %s link button announces a dialog and follows whether it is open', (slotName) => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    const button = () => m.root.querySelector<HTMLElement>(`[data-rte-slot=${slotName}] [data-rte-item=link]`)!;
    const bold = m.root.querySelector<HTMLElement>(`[data-rte-slot=${slotName}] [data-rte-item=bold]`)!;
    expect(button().getAttribute('aria-haspopup')).toBe('dialog');
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(bold.hasAttribute('aria-haspopup')).toBe(false);
    expect(bold.hasAttribute('aria-expanded')).toBe(false);
    m.ctx.link!.open();
    // The bubble hides while the popover is open, so only the toolbar button can be read then.
    if (slotName === 'toolbar') expect(button().getAttribute('aria-expanded')).toBe('true');
    m.ctx.link!.close(true);
    expect(button().getAttribute('aria-expanded')).toBe('false');
  });
});

describe('editing and removing', () => {
  const LINKED = '<p>a <a href="https://x.test" target="_blank" rel="noopener">linked</a> b</p>';

  it('an empty URL removes the link', () => {
    const m = make({ preset: presets.full, value: LINKED });
    selectText(m, 4, 4);
    applyLink(m, '   ');
    expect(html(m)).not.toContain('<a ');
    expect(m.ctx.link!.isOpen).toBe(false);
  });

  it('Remove unlinks and closes', () => {
    const m = make({ preset: presets.full, value: LINKED });
    selectText(m, 4, 4);
    m.ctx.link!.open();
    action(m, 'remove').click();
    expect(html(m)).not.toContain('<a ');
    expect(m.ctx.link!.isOpen).toBe(false);
  });

  it('applying a new address replaces the old one on the whole link', () => {
    const m = make({ preset: presets.full, value: LINKED });
    selectText(m, 4, 4);
    applyLink(m, 'https://y.test');
    expect(html(m)).toContain('>linked</a>');
    expect(html(m)).toContain('href="https://y.test"');
    expect(html(m)).not.toContain('x.test');
  });
});

describe('keys', () => {
  const open = () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    m.ctx.link!.open();
    urlInput(m).value = 'https://example.com';
    return m;
  };

  it('Enter applies, and its default is prevented so a host form is not submitted', () => {
    const m = open();
    const e = keydown(urlInput(m), 'Enter');
    expect(e.defaultPrevented).toBe(true);
    expect(linkAttrs(m).href).toBe('https://example.com');
    expect(m.ctx.link!.isOpen).toBe(false);
  });

  it.each([
    ['isComposing', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }],
  ])('Enter during an IME composition (%s) does not apply', (_n, init) => {
    const m = open();
    keydown(urlInput(m), 'Enter', init);
    expect(m.ctx.link!.isOpen).toBe(true);
    expect(html(m)).not.toContain('<a ');
  });

  it('Mod+Enter applies', () => {
    for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
      const m = open();
      keydown(urlInput(m), 'Enter', mod);
      expect(linkAttrs(m).href).toBe('https://example.com');
    }
  });

  it('Mod+Enter applies with no composition guard', () => {
    const m = open();
    keydown(urlInput(m), 'Enter', { ctrlKey: true, isComposing: true });
    expect(linkAttrs(m).href).toBe('https://example.com');
  });

  it('other keys do nothing', () => {
    const m = open();
    keydown(urlInput(m), 'a');
    expect(m.ctx.link!.isOpen).toBe(true);
  });
});

describe('closing', () => {
  const open = () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    m.ctx.link!.open();
    return m;
  };

  it('Cancel restores the original selection and focus without changing the document', () => {
    const m = make({ preset: presets.full, value: '<p>a <a href="https://x.test">linked</a> b</p>' });
    selectText(m, 5, 5);
    m.ctx.link!.open();
    expect(m.ctx.editor.state.selection.empty).toBe(false);
    action(m, 'cancel').click();
    expect(m.ctx.link!.isOpen).toBe(false);
    expect(isShown(dialog(m))).toBe(false);
    expect(m.ctx.editor.state.selection.from).toBe(5);
    expect(m.ctx.editor.state.selection.empty).toBe(true);
    expect(document.activeElement).toBe(m.ctx.textbox);
    expect(m.ctx.overlays.top()).toBeUndefined();
  });

  it('Apply puts focus back in the editor with the selection kept', () => {
    const m = open();
    urlInput(m).value = 'https://example.com';
    action(m, 'apply').click();
    expect(document.activeElement).toBe(m.ctx.textbox);
    expect(m.ctx.editor.state.selection.from).toBe(1);
    expect(m.ctx.editor.state.selection.to).toBe(6);
  });

  it('Escape closes it and returns focus to the editor', () => {
    const m = open();
    keydown(urlInput(m), 'Escape');
    expect(m.ctx.link!.isOpen).toBe(false);
    expect(document.activeElement).toBe(m.ctx.textbox);
  });

  it('an outside pointerdown closes it without moving focus into the editor', () => {
    const m = open();
    const focus = vi.spyOn(m.ctx.editor.view, 'focus');
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(m.ctx.link!.isOpen).toBe(false);
    expect(focus).not.toHaveBeenCalled();
    outside.remove();
  });

  it('a pointerdown on the editor chrome closes it and keeps focus in the editor', () => {
    const m = open();
    m.ctx.textbox.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(m.ctx.link!.isOpen).toBe(false);
    expect(document.activeElement).toBe(m.ctx.textbox);
  });

  it('closes, with the bubble menu, when focus moves to an element outside the editor', () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    m.ctx.link!.open();
    const bubble = m.root.querySelector<HTMLElement>('[data-rte-slot=bubble]')!;
    expect(isShown(dialog(m))).toBe(true);
    expect(isShown(bubble)).toBe(false);
    outside.focus();
    expect(m.ctx.link!.isOpen).toBe(false);
    expect(isShown(dialog(m))).toBe(false);
    expect(isShown(bubble)).toBe(false);
    outside.remove();
  });

  it('stays open when focus moves inside the editor or leaves the window', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    m.ctx.link!.open();
    action(m, 'cancel').focus();
    expect(m.ctx.link!.isOpen).toBe(true);
    m.root.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    expect(m.ctx.link!.isOpen).toBe(true);
  });

  it('leaves no focusout listener behind once destroyed', () => {
    const live = new Map<EventListener, number>();
    const add = Element.prototype.addEventListener;
    const remove = Element.prototype.removeEventListener;
    const key = (fn: EventListenerOrEventListenerObject) => fn as EventListener;
    vi.spyOn(Element.prototype, 'addEventListener').mockImplementation(function (this: Element, type: string, fn: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) {
      if (type === 'focusout') live.set(key(fn), (live.get(key(fn)) ?? 0) + 1);
      return add.call(this, type, fn, o);
    });
    vi.spyOn(Element.prototype, 'removeEventListener').mockImplementation(function (this: Element, type: string, fn: EventListenerOrEventListenerObject, o?: boolean | EventListenerOptions) {
      if (type === 'focusout') live.set(key(fn), (live.get(key(fn)) ?? 0) - 1);
      return remove.call(this, type, fn, o);
    });
    const m = make({ preset: presets.full, value: TEXT });
    expect(live.size).toBeGreaterThan(0);
    m.instance.destroy();
    expect([...live.values()].filter((n) => n > 0)).toEqual([]);
  });

  it('a pointerdown inside the dialog leaves it open', () => {
    const m = open();
    dialog(m).dispatchEvent(new Event('pointerdown', { bubbles: true }));
    field(m, 'follow')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(m.ctx.link!.isOpen).toBe(true);
  });

  it('stops listening for pointerdown once closed', () => {
    const m = open();
    m.ctx.link!.close(true);
    m.ctx.link!.open();
    m.ctx.link!.close(true);
    const focus = vi.spyOn(m.ctx.editor.view, 'focus');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(focus).not.toHaveBeenCalled();
  });

  it('open twice keeps one overlay entry, and close twice is harmless', () => {
    const m = open();
    m.ctx.link!.open();
    expect(m.ctx.overlays.top()?.kind).toBe('dialog');
    m.ctx.link!.close(true);
    expect(m.ctx.overlays.top()?.kind).not.toBe('dialog');
    expect(() => m.ctx.link!.close(true)).not.toThrow();
  });
});

describe('position', () => {
  it('is placed under the target range', () => {
    const m = make({ preset: presets.full, value: TEXT });
    vi.spyOn(m.ctx.scroller, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, right: 1000, bottom: 800 } as DOMRect);
    vi.spyOn(m.ctx.editor.view, 'coordsAtPos').mockImplementation(
      (pos) => ({ top: 100, bottom: 120, left: pos * 10, right: pos * 10 }) as ReturnType<typeof m.ctx.editor.view.coordsAtPos>,
    );
    selectText(m, 2, 8);
    m.ctx.link!.open();
    expect(dialog(m).style.top).toBe('128px');
    expect(dialog(m).hasAttribute('data-rte-active')).toBe(true);
  });
});

describe('browser closing the popover', () => {
  const browserCloses = (m: M) => {
    dialog(m).hidePopover();
    dialog(m).dispatchEvent(Object.assign(new Event('toggle'), { oldState: 'open', newState: 'closed' }));
  };

  it('resets the open state when a DOM move closes it, so the next open shows it again', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    m.ctx.link!.open();
    browserCloses(m);
    expect(m.ctx.link!.isOpen).toBe(false);
    m.ctx.link!.open();
    expect(isShown(dialog(m))).toBe(true);
  });

  it('stays open on the toggle event of its own opening (positive control)', () => {
    const m = make({ preset: presets.full, value: TEXT });
    selectText(m, 1, 6);
    m.ctx.link!.open();
    dialog(m).dispatchEvent(Object.assign(new Event('toggle'), { oldState: 'closed', newState: 'open' }));
    expect(m.ctx.link!.isOpen).toBe(true);
  });
});
