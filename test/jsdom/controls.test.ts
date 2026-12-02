import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ButtonDef, Controls, ControlDef, SelectDef, EditorOptions } from '../../src/editor/contracts';
import { renderControls } from '../../src/editor/controls';
import { DEFAULT_LABELS, MESSAGES, mergeLabels } from '../../src/editor/labels';
import { presets } from '../../src/schema/presets';
import { mount, typeText, type Mounted } from '../helpers/editor';

const mounted: Mounted<'html'>[] = [];
const hosts: HTMLElement[] = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
  while (hosts.length) hosts.pop()!.remove();
});

function setup(opts: Partial<Omit<EditorOptions<'html'>, 'element'>> = {}) {
  const m = mount<'html'>({ preset: presets.full, toolbar: false, value: '<p>hello</p>', ...opts });
  mounted.push(m);
  return m;
}
function host(): HTMLElement {
  const h = document.createElement('div');
  document.body.append(h);
  hosts.push(h);
  return h;
}
const GOOD = (id: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" data-id="${id}"><circle cx="12" cy="12" r="4"/></svg>`;

const btn = (o: Partial<ButtonDef> = {}): ButtonDef => ({ kind: 'button', id: 'b', label: () => 'B', icon: 'bold', run: () => {}, ...o });
const sel = (o: Partial<SelectDef> = {}): SelectDef => ({
  kind: 'select',
  id: 's',
  label: () => 'Pick',
  options: () => [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }],
  value: () => 'a',
  choose: () => {},
  ...o,
});

function render(defs: ControlDef[], m = setup()) {
  const h = host();
  const controls = renderControls(m.ctx, defs, h);
  return { m, h, controls, el: (id: string) => h.querySelector<HTMLElement>(`[data-rte-item="${id}"]`)! };
}
function tick(m: Mounted<'html'>, c: Controls) {
  c.sync!(m.instance.editor.state.tr);
}
function writes(target: Node, fn: () => void): number {
  const mo = new MutationObserver(() => {});
  mo.observe(target, { attributes: true, childList: true, subtree: true, characterData: true });
  fn();
  const n = mo.takeRecords().length;
  mo.disconnect();
  return n;
}

describe('controls: buttons', () => {
  it('renders a typed button with name, tooltip, slot, item id and an icon', () => {
    const { el } = render([btn({ id: 'bold', label: (l) => l.bold })]);
    const b = el('bold') as HTMLButtonElement;
    expect(b.tagName).toBe('BUTTON');
    expect(b.type).toBe('button');
    expect(b.getAttribute('aria-label')).toBe('Bold');
    expect(b.title).toBe('Bold');
    expect(b.dataset.rteSlot).toBe('button');
    expect(b.querySelector('span[data-rte-icon="bold"] > svg')).not.toBeNull();
    expect(b.textContent).toBe('');
  });

  it('honours the slot override', () => {
    const { el } = render([btn({ id: 'fs', slot: 'fullscreen' })]);
    expect(el('fs').dataset.rteSlot).toBe('fullscreen');
  });

  it('shows a custom icon inside span[data-rte-icon], and the label as text when there is no icon', () => {
    const { el } = render([btn({ id: 'x', icon: undefined, customIcon: GOOD('x') }), btn({ id: 'y', icon: undefined, label: () => 'Why' })]);
    expect(el('x').querySelector('span[data-rte-icon] > svg[data-id="x"]')).not.toBeNull();
    expect(el('y').textContent).toBe('Why');
    expect(el('y').getAttribute('aria-label')).toBe('Why');
  });

  it('aria-pressed exists only when the def has isActive', () => {
    const state = { on: false };
    const { m, controls, el } = render([btn({ id: 'tog', isActive: () => state.on }), btn({ id: 'act' })]);
    expect(el('tog').getAttribute('aria-pressed')).toBe('false');
    expect(el('act').hasAttribute('aria-pressed')).toBe(false);
    state.on = true;
    tick(m, controls);
    expect(el('tog').getAttribute('aria-pressed')).toBe('true');
    expect(el('act').hasAttribute('aria-pressed')).toBe(false);
  });

  it('swaps to activeIcon while active and keeps the label', () => {
    const state = { on: false };
    const { m, controls, el } = render([btn({ id: 'fs', icon: 'fullscreen', activeIcon: 'exitFullscreen', isActive: () => state.on, label: () => 'Full screen' })]);
    expect(el('fs').querySelector('[data-rte-icon]')!.getAttribute('data-rte-icon')).toBe('fullscreen');
    state.on = true;
    tick(m, controls);
    expect(el('fs').querySelector('[data-rte-icon]')!.getAttribute('data-rte-icon')).toBe('exitFullscreen');
    expect(el('fs').getAttribute('aria-label')).toBe('Full screen');
  });

  it('aria-disabled follows isEnabled, the button stays focusable and a click is ignored', () => {
    const state = { on: false };
    const run = vi.fn();
    const { m, controls, el } = render([btn({ id: 'b', isEnabled: () => state.on, run })]);
    const b = el('b') as HTMLButtonElement;
    expect(b.getAttribute('aria-disabled')).toBe('true');
    expect(b.disabled).toBe(false);
    b.click();
    expect(run).not.toHaveBeenCalled();
    state.on = true;
    tick(m, controls);
    expect(b.getAttribute('aria-disabled')).not.toBe('true');
    b.click();
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]![0]).toBe(m.instance.editor);
  });

  it('a read-only editor disables every control and ignores clicks (B12)', () => {
    const run = vi.fn();
    const choose = vi.fn();
    const m = setup();
    const { controls, el } = render([btn({ id: 'b', run }), sel({ choose })], m);
    m.instance.setEditable(false);
    controls.editable!(false);
    expect(el('b').getAttribute('aria-disabled')).toBe('true');
    expect(el('s').getAttribute('aria-disabled')).toBe('true');
    el('b').click();
    expect(run).not.toHaveBeenCalled();
    const s = el('s') as HTMLSelectElement;
    s.value = 'b';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    expect(choose).not.toHaveBeenCalled();
    expect(s.value).toBe('a');
    m.instance.setEditable(true);
    controls.editable!(true);
    expect(el('b').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('mousedown is default-prevented so the editor keeps its selection', () => {
    const { el } = render([btn({ id: 'b' })]);
    const e = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    el('b').dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });

  it('a mousedown on the select is not prevented, so it can open', () => {
    const { el } = render([sel()]);
    const e = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    el('s').dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });
});

describe('controls: select', () => {
  it('is a native select with a name, options and the current value', () => {
    const { el } = render([sel({ value: () => 'b' })]);
    const s = el('s') as HTMLSelectElement;
    expect(s.tagName).toBe('SELECT');
    expect(s.dataset.rteSlot).toBe('select');
    expect(s.getAttribute('aria-label')).toBe('Pick');
    expect([...s.options].map((o) => [o.value, o.textContent])).toEqual([['a', 'A'], ['b', 'B']]);
    expect(s.value).toBe('b');
  });

  it('change calls choose with the editor and the value', () => {
    const choose = vi.fn();
    const { m, el } = render([sel({ choose })]);
    const s = el('s') as HTMLSelectElement;
    s.value = 'b';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    expect(choose).toHaveBeenCalledWith(m.instance.editor, 'b');
  });

  it('follows the value on sync', () => {
    const state = { v: 'a' };
    const { m, controls, el } = render([sel({ value: () => state.v })]);
    state.v = 'b';
    tick(m, controls);
    expect((el('s') as HTMLSelectElement).value).toBe('b');
  });
});

describe('controls: structure and diffing', () => {
  it('separators carry role and orientation but are not focus items', () => {
    const { h, controls } = render([btn({ id: 'a' }), { kind: 'separator' }, btn({ id: 'c' })]);
    const sep = h.querySelector('[data-rte-slot=separator]')!;
    expect(sep.getAttribute('role')).toBe('separator');
    expect(sep.getAttribute('aria-orientation')).toBe('vertical');
    expect(controls.items.map((i) => i.dataset.rteItem)).toEqual(['a', 'c']);
    expect([...h.children].map((c) => c.getAttribute('data-rte-slot'))).toEqual(['group', 'separator', 'group']);
  });

  it('groups only when there is a separator, and a group is named by its first control\'s group key', () => {
    const flat = render([btn({ id: 'a' }), btn({ id: 'b' })]);
    expect(flat.h.querySelector('[role=group]')).toBeNull();
    const { h } = render([btn({ id: 'a' }), btn({ id: 'b' }), { kind: 'separator' }, sel()]);
    const [g1, g2] = [...h.querySelectorAll('[role=group]')];
    expect(g1!.querySelectorAll('[data-rte-item]').length).toBe(2);
    expect(g2!.querySelectorAll('select').length).toBe(1);
    expect(g1!.getAttribute('aria-label')).toBe('More tools');
    expect(g2!.getAttribute('aria-label')).toBe('More tools');
    const named = render([btn({ id: 'a' }), btn({ id: 'b', group: 'groupLists' }), { kind: 'separator' }, btn({ id: 'c', group: 'groupView' })]);
    expect([...named.h.querySelectorAll('[role=group]')].map((g) => g.getAttribute('aria-label'))).toEqual(['Lists', 'View']);
  });

  it('writes nothing to the DOM when no control changed', () => {
    const { m, h, controls } = render([btn({ id: 'a', isActive: () => false, isEnabled: () => true }), sel()]);
    expect(writes(h, () => { for (let i = 0; i < 20; i++) tick(m, controls); })).toBe(0);
  });

  it('writes only the control whose state changed', () => {
    const state = { on: false };
    const { m, controls, el } = render([btn({ id: 'a', isActive: () => state.on }), btn({ id: 'b', isActive: () => false })]);
    state.on = true;
    const other = writes(el('b'), () => tick(m, controls));
    expect(other).toBe(0);
    expect(el('a').getAttribute('aria-pressed')).toBe('true');
  });

  it('stays quiet over 100 keystrokes after the first sync (§8)', () => {
    const m = setup();
    const { h, controls } = render([btn({ id: 'u', isEnabled: (e) => e.can().undo(), isActive: (e) => e.isActive('bold') }), sel()], m);
    typeText(m.instance.editor, 'x');
    tick(m, controls);
    const n = writes(h, () => {
      for (const ch of 'a'.repeat(100)) {
        typeText(m.instance.editor, ch);
        tick(m, controls);
      }
    });
    expect(n).toBe(0);
  });

  it('destroy removes every node it added', () => {
    const { h, controls } = render([btn({ id: 'a' }), { kind: 'separator' }, sel()]);
    expect(h.children.length).toBe(3);
    controls.destroy();
    expect(h.children.length).toBe(0);
  });
});

describe('controls: live options', () => {
  it("options('labels') relabels in place", () => {
    const m = setup();
    const { controls, el } = render([btn({ id: 'bold', label: (l) => l.bold }), sel({ label: (l) => l.block, options: (l) => [{ value: 'p', label: l.paragraph }, { value: 'h', label: l.heading(2) }], value: () => 'h' })], m);
    const b = el('bold');
    m.instance.setOptions({ labels: { bold: 'Gras', paragraph: 'Texte', heading: (n) => `Titre ${n}` } });
    controls.options!(new Set(['labels']));
    expect(el('bold')).toBe(b);
    expect(b.getAttribute('aria-label')).toBe('Gras');
    expect(b.title).toBe('Gras');
    const s = el('s') as HTMLSelectElement;
    expect([...s.options].map((o) => o.textContent)).toEqual(['Texte', 'Titre 2']);
    expect(s.value).toBe('h');
  });

  it("options('icons') rebuilds the icon span inside the same button", () => {
    const m = setup();
    const { controls, el } = render([btn({ id: 'bold', icon: 'bold' })], m);
    const b = el('bold');
    const before = b.querySelector('[data-rte-icon]');
    m.instance.setOptions({ icons: { bold: GOOD('mine') } });
    controls.options!(new Set(['icons']));
    expect(el('bold')).toBe(b);
    const after = b.querySelector('[data-rte-icon]')!;
    expect(after).not.toBe(before);
    expect(after.querySelector('svg[data-id="mine"]')).not.toBeNull();
    expect(b.querySelectorAll('[data-rte-icon]')).toHaveLength(1);
  });

  it('one Element override shows in two renders (toolbar and bubble) without moving', () => {
    const el = new DOMParser().parseFromString(GOOD('shared'), 'image/svg+xml').documentElement;
    const m = setup({ icons: { bold: el } });
    const a = render([btn({ id: 'bold' })], m);
    const b = render([btn({ id: 'bold' })], m);
    const ia = a.el('bold').querySelector('svg')!;
    const ib = b.el('bold').querySelector('svg')!;
    expect(ia.getAttribute('data-id')).toBe('shared');
    expect(ib.getAttribute('data-id')).toBe('shared');
    expect(ia).not.toBe(ib);
    expect(a.h.contains(ia) && b.h.contains(ib)).toBe(true);
  });

  it('a custom icon is not replaced by the host icon map', () => {
    const m = setup({ icons: { bold: GOOD('map') } });
    const { controls, el } = render([btn({ id: 'bold', icon: undefined, customIcon: GOOD('own') })], m);
    expect(el('bold').querySelector('svg')!.getAttribute('data-id')).toBe('own');
    controls.options!(new Set(['icons']));
    expect(el('bold').querySelector('svg')!.getAttribute('data-id')).toBe('own');
  });

  it("options('upload') re-reads isEnabled without a transaction", () => {
    const state = { on: true };
    const { controls, el } = render([btn({ id: 'img', isEnabled: () => state.on })]);
    state.on = false;
    controls.options!(new Set(['upload']));
    expect(el('img').getAttribute('aria-disabled')).toBe('true');
  });
});

describe('labels', () => {
  it('has a non-empty English string for every key, and a heading function', () => {
    for (const [k, v] of Object.entries(DEFAULT_LABELS)) {
      if (k === 'heading') continue;
      expect(typeof v, k).toBe('string');
      expect(v as string, k).not.toBe('');
    }
    expect(DEFAULT_LABELS.heading(3)).toBe('Heading 3');
  });

  it('has a message for every notify code', () => {
    const codes = ['unsafe-url', 'invalid-content', 'not-accepted', 'too-large', 'upload-failed', 'upload-cancelled', 'files-not-allowed', 'insert-failed'];
    expect(Object.keys(MESSAGES).sort()).toEqual([...codes].sort());
    for (const c of codes) expect(MESSAGES[c as keyof typeof MESSAGES]).not.toBe('');
  });

  it('mergeLabels keeps defaults for undefined, keeps heading callable and ignores unknown keys', () => {
    const merged = mergeLabels({ bold: 'Gras', italic: undefined, heading: (n: number) => `H${n}`, nope: 'x' } as never);
    expect(merged.bold).toBe('Gras');
    expect(merged.italic).toBe('Italic');
    expect(merged.heading(2)).toBe('H2');
    expect('nope' in merged).toBe(false);
    expect(mergeLabels().heading(2)).toBe('Heading 2');
    expect(mergeLabels({ heading: undefined }).heading(2)).toBe('Heading 2');
    expect(DEFAULT_LABELS.bold).toBe('Bold');
  });

  it('a __proto__ key from JSON cannot change the label object', () => {
    const merged = mergeLabels(JSON.parse('{"__proto__":{"bold":"pwned"},"italic":"I"}') as never);
    expect(merged.italic).toBe('I');
    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
    expect(merged.bold).toBe('Bold');
  });
});
