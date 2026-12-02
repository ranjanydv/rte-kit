import type { Editor } from '@tiptap/core';
import type { ButtonDef, ControlDef, Controls, IconKey, RenderControls, SelectDef } from './contracts';
import { buildIcon } from './icons';

/** Buttons and selects for a list of defs. Every control's DOM is written only when its state changes. */
export const renderControls: RenderControls = (ctx, defs, host) => {
  const doc = host.ownerDocument;
  const nodes: HTMLElement[] = [];
  const items: HTMLElement[] = [];
  const syncs: (() => void)[] = [];
  const relabels: (() => void)[] = [];
  const redraws: (() => void)[] = [];

  // Read-only wins over a def's own isEnabled (B12).
  const enabled = (e: Editor, def: ButtonDef | SelectDef) => e.isEditable && (def.isEnabled ? !!def.isEnabled(e) : true);
  const setDisabled = (el: HTMLElement, on: boolean) => (on ? el.removeAttribute('aria-disabled') : el.setAttribute('aria-disabled', 'true'));

  const button = (def: ButtonDef) => {
    const el = doc.createElement('button');
    el.type = 'button';
    el.dataset.rteSlot = def.slot ?? 'button';
    el.dataset.rteItem = def.id;
    // What the DOM shows now: no aria-pressed and not aria-disabled, until the first sync says otherwise.
    let active: boolean | null = null;
    let on = true;
    let expanded: boolean | null = null;
    if (def.isOpen) el.setAttribute('aria-haspopup', 'dialog');
    const draw = () => {
      if (def.customIcon !== undefined) el.replaceChildren(buildIcon(def.id as IconKey, def.customIcon));
      else if (def.icon) el.replaceChildren(ctx.icon(active && def.activeIcon ? def.activeIcon : def.icon));
    };
    const label = () => {
      const text = def.label(ctx.labels());
      el.setAttribute('aria-label', text);
      el.title = text;
      if (def.icon === undefined && def.customIcon === undefined) el.textContent = text;
    };
    syncs.push(() => {
      const e = ctx.editor;
      const nextActive = def.isActive ? !!def.isActive(e) : null;
      const nextOn = enabled(e, def);
      if (nextActive !== active) {
        if (nextActive === null) el.removeAttribute('aria-pressed');
        else el.setAttribute('aria-pressed', String(nextActive));
      }
      if (nextOn !== on) setDisabled(el, nextOn);
      const nextExpanded = def.isOpen ? !!def.isOpen(e) : null;
      if (nextExpanded !== expanded && nextExpanded !== null) el.setAttribute('aria-expanded', String(nextExpanded));
      expanded = nextExpanded;
      const swap = !!def.activeIcon && !!nextActive !== !!active;
      active = nextActive;
      on = nextOn;
      if (swap) draw();
    });
    relabels.push(label);
    redraws.push(draw);
    label();
    draw();
    el.addEventListener('mousedown', (ev) => ev.preventDefault());
    el.addEventListener('click', () => {
      const e = ctx.editor;
      if (enabled(e, def)) def.run(e);
    });
    return el;
  };

  const select = (def: SelectDef) => {
    const el = doc.createElement('select');
    el.dataset.rteSlot = 'select';
    el.dataset.rteItem = def.id;
    let shown: string | null = null;
    let on = true;
    const fill = () => {
      const l = ctx.labels();
      el.setAttribute('aria-label', def.label(l));
      el.replaceChildren(...def.options(l).map((o) => Object.assign(doc.createElement('option'), { value: o.value, textContent: o.label })));
      shown = null;
    };
    const update = () => {
      const e = ctx.editor;
      const value = def.value(e);
      const nextOn = enabled(e, def);
      if (value !== shown) {
        el.value = value;
        shown = value;
      }
      if (nextOn !== on) setDisabled(el, nextOn);
      on = nextOn;
    };
    syncs.push(update);
    relabels.push(() => {
      fill();
      update();
    });
    fill();
    el.addEventListener('change', () => {
      const e = ctx.editor;
      if (enabled(e, def)) def.choose(e, el.value);
      // The pick is not the state yet: show what the document says, or the pick when it took.
      shown = null;
      update();
    });
    return el;
  };

  // Separators split the controls into labelled groups. A list with no separator stays flat: one group would only add noise.
  const grouped = defs.some((d) => d.kind === 'separator');
  type Group = { el: HTMLElement; defs: (ButtonDef | SelectDef)[] };
  let group: Group | null = null;
  const groupLabel = (g: Group) => ctx.labels()[g.defs.find((d) => d.group)?.group ?? 'groupOther'];
  const groups: Group[] = [];
  relabels.push(() => groups.forEach((g) => g.el.setAttribute('aria-label', groupLabel(g))));
  for (const def of defs) {
    let el: HTMLElement;
    if (def.kind === 'separator') {
      el = doc.createElement('span');
      el.dataset.rteSlot = 'separator';
      el.setAttribute('role', 'separator');
      el.setAttribute('aria-orientation', 'vertical');
      group = null;
      nodes.push(el);
      continue;
    }
    el = def.kind === 'button' ? button(def) : select(def);
    items.push(el);
    if (!grouped) {
      nodes.push(el);
      continue;
    }
    if (!group) {
      const box = doc.createElement('div');
      box.dataset.rteSlot = 'group';
      box.setAttribute('role', 'group');
      group = { el: box, defs: [] };
      groups.push(group);
      nodes.push(box);
    }
    group.defs.push(def);
    group.el.append(el);
  }
  groups.forEach((g) => g.el.setAttribute('aria-label', groupLabel(g)));
  host.append(...nodes);
  const sync = () => syncs.forEach((s) => s());
  sync();

  const controls: Controls = {
    items,
    sync,
    editable: sync,
    options: (changed) => {
      if (changed.has('labels')) relabels.forEach((r) => r());
      if (changed.has('icons')) redraws.forEach((r) => r());
      // The image button reads upload.enabled(), which a new upload option changes.
      if (changed.has('upload')) sync();
    },
    destroy: () => nodes.forEach((n) => n.remove()),
  };
  return controls;
};
