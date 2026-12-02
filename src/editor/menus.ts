import type { Editor } from '@tiptap/core';
import { NodeSelection, TextSelection, type Selection } from '@tiptap/pm/state';
import type { ResolvedPos } from '@tiptap/pm/model';
import type { Anchor, ButtonDef, Controls, Ctx, IconKey, LabelKey, MountMenus, OverlayEntry, Part } from './contracts';
import { renderControls } from './controls';
import { resolveItems } from './items';
import { rangeAnchor } from './overlays';
import { roving } from './toolbar';

type Getter = () => Anchor | null;

interface Spec {
  slot: string;
  label: LabelKey;
  /** The menu hides while the link popover is open, which would otherwise sit over it and take Tab. */
  withLink?: boolean;
  /** An anchor getter while the menu should be up for this state, else null. */
  want(e: Editor): Getter | null;
  /** Builds the contents into the popover. */
  fill(el: HTMLElement): Controls;
  /** Runs when the menu hides. */
  hidden?(): void;
  /** Runs on every evaluation while shown. */
  update?(e: Editor): void;
}

interface Menu extends Part {
  evaluate(focus?: Element | null): void;
}

const isImage = (s: Selection): s is NodeSelection => s instanceof NodeSelection && s.node.type.name === 'image';

function popoverOpen(el: Element): boolean {
  try {
    return el.matches(':popover-open');
  } catch {
    return true;
  }
}

function makeMenu(ctx: Ctx, spec: Spec): Menu {
  const doc = ctx.root.ownerDocument;
  const el = doc.createElement('div');
  el.setAttribute('popover', 'manual');
  el.setAttribute('role', 'toolbar');
  el.dataset.rteSlot = spec.slot;
  const name = () => el.setAttribute('aria-label', ctx.labels()[spec.label]);
  name();
  ctx.root.append(el);
  const controls = spec.fill(el);
  const resetStop = roving(el, controls.items);

  // Presses on the menu's padding must not blur the editor, which would hide the menu.
  el.addEventListener('mousedown', (e) => {
    if (!(e.target as Element).closest('input, select, label')) e.preventDefault();
  });

  let shown = false;
  let getAnchor: Getter = () => null;
  let untrack = () => {};
  let dismissed: Selection | null = null;

  const entry: OverlayEntry = {
    kind: 'menu',
    el,
    close() {
      dismissed = ctx.editor.state.selection;
      hide();
      ctx.editor.view.focus();
    },
    focus() {
      const first = el.querySelector<HTMLElement>('input, button, select');
      first?.focus();
      // A menu hidden by scrolling cannot take focus, so Alt+F10 must fall back to the toolbar.
      return !!first && (ctx.root.getRootNode() as Document | ShadowRoot).activeElement === first;
    },
  };

  function hide() {
    if (!shown) return;
    shown = false;
    untrack();
    ctx.overlays.remove(entry);
    el.hidePopover();
    el.removeAttribute('data-rte-active');
    spec.hidden?.();
  }

  const focusedIn = (at: Element | null) => !!at && (ctx.textbox.contains(at) || el.contains(at));

  const evaluate = (focus?: Element | null) => {
    const e = ctx.editor;
    if (dismissed && !e.state.selection.eq(dismissed)) dismissed = null;
    const at = focus === undefined ? ((ctx.root.getRootNode() as Document | ShadowRoot).activeElement) : focus;
    const linkOpen = !!spec.withLink && !!ctx.link?.isOpen;
    const anchor = e.isEditable && !dismissed && !linkOpen && focusedIn(at) ? spec.want(e) : null;
    if (!anchor) {
      // Hiding a focused button would blur to nowhere, which the link popover reads as focus leaving.
      if (linkOpen && at && el.contains(at)) e.view.focus();
      return hide();
    }
    getAnchor = anchor;
    if (!shown) {
      shown = true;
      resetStop();
      el.showPopover();
      ctx.overlays.push(entry);
      untrack = ctx.overlays.track(el, () => getAnchor());
    } else if (!popoverOpen(el)) {
      // The browser closes a popover whose element was moved in the DOM.
      el.showPopover();
    }
    spec.update?.(e);
  };

  return {
    evaluate,
    sync(tr) {
      evaluate();
      if (shown) controls.sync?.(tr);
    },
    editable(on) {
      if (on) evaluate();
      else hide();
    },
    options(changed) {
      if (changed.has('labels')) name();
      controls.options?.(changed);
    },
    destroy() {
      hide();
      controls.destroy();
      el.remove();
    },
  };
}

function tableDepth($pos: ResolvedPos): number {
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === 'table') return d;
  return -1;
}

const TABLE_COMMANDS: readonly { key: IconKey; command: string }[] = [
  { key: 'rowAddBefore', command: 'addRowBefore' },
  { key: 'rowAddAfter', command: 'addRowAfter' },
  { key: 'rowDelete', command: 'deleteRow' },
  { key: 'colAddBefore', command: 'addColumnBefore' },
  { key: 'colAddAfter', command: 'addColumnAfter' },
  { key: 'colDelete', command: 'deleteColumn' },
  { key: 'mergeCells', command: 'mergeCells' },
  { key: 'splitCell', command: 'splitCell' },
  { key: 'headerRow', command: 'toggleHeaderRow' },
  { key: 'tableDelete', command: 'deleteTable' },
];

type Cmd = Record<string, () => { run(): boolean }>;

function bubbleSpec(ctx: Ctx, items: Parameters<typeof resolveItems>[1]): Spec {
  return {
    slot: 'bubble',
    label: 'bubbleMenu',
    withLink: true,
    want(e) {
      const s = e.state.selection;
      if (!(s instanceof TextSelection) || s.empty) return null;
      return () => {
        const { from, to } = e.state.selection;
        return rangeAnchor(e.view, from, to);
      };
    },
    fill: (el) => renderControls(ctx, resolveItems(ctx, items), el),
  };
}

function imageSpec(ctx: Ctx): Spec {
  const doc = ctx.root.ownerDocument;
  const field = doc.createElement('label');
  const altText = doc.createElement('span');
  const alt = doc.createElement('input');
  field.append(altText, alt);
  alt.type = 'text';
  alt.autocomplete = 'off';
  alt.spellcheck = false;
  const apply = (e: Editor) => {
    e.chain().updateAttributes('image', { alt: alt.value.trim() || null }).run();
    e.view.focus();
  };
  alt.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    // The popover sits inside host forms, so Enter must not reach implicit submission.
    ev.preventDefault();
    if (!ev.isComposing && ev.keyCode !== 229) apply(ctx.editor);
  });
  // The draft is re-seeded when another node is selected or the menu comes back, not on unrelated transactions (B36).
  let seeded: { pos: number; node: unknown } | null = null;
  return {
    slot: 'image-menu',
    label: 'imageMenu',
    want(e) {
      const s = e.state.selection;
      if (!isImage(s)) return null;
      return () => {
        const dom = e.view.nodeDOM(e.state.selection.from);
        return dom instanceof Element ? dom.getBoundingClientRect() : null;
      };
    },
    hidden() {
      seeded = null;
    },
    fill(host) {
      altText.textContent = ctx.labels().altText;
      host.append(field);
      const defs: ButtonDef[] = [
        { kind: 'button', id: 'apply', label: (l) => l.apply, run: apply },
        {
          kind: 'button',
          id: 'remove',
          label: (l) => l.remove,
          icon: 'remove',
          run: (e) => void e.chain().focus().deleteSelection().run(),
        },
      ];
      const controls = renderControls(ctx, defs, host);
      return {
        ...controls,
        options(changed) {
          if (changed.has('labels')) altText.textContent = ctx.labels().altText;
          controls.options?.(changed);
        },
      };
    },
    update(e) {
      const s = e.state.selection as NodeSelection;
      if (seeded && seeded.pos === s.from && seeded.node === s.node) return;
      seeded = { pos: s.from, node: s.node };
      alt.value = typeof s.node.attrs.alt === 'string' ? s.node.attrs.alt : '';
    },
  };
}

function tableSpec(ctx: Ctx): Spec {
  const defs: ButtonDef[] = TABLE_COMMANDS.map(({ key, command }) => ({
    kind: 'button',
    id: key,
    label: (l) => l[key],
    icon: key,
    isEnabled: (e) => !!(e.can() as unknown as Record<string, () => boolean>)[command]!(),
    run: (e) => void (e.chain().focus() as unknown as Cmd)[command]!().run(),
  }));
  return {
    slot: 'table-menu',
    label: 'tableMenu',
    want(e) {
      const s = e.state.selection;
      if (isImage(s) || tableDepth(s.$from) < 0) return null;
      return () => {
        const { $from } = e.state.selection;
        const d = tableDepth($from);
        const dom = d < 0 ? null : e.view.nodeDOM($from.before(d));
        return dom instanceof Element ? dom.getBoundingClientRect() : null;
      };
    },
    fill: (el) => renderControls(ctx, defs, el),
  };
}

export const mountMenus: MountMenus = (ctx) => {
  const { config } = ctx;
  const menus: Menu[] = [];
  if (config.bubbleMenu) menus.push(makeMenu(ctx, bubbleSpec(ctx, config.bubbleMenu)));
  if (config.imageMenu) menus.push(makeMenu(ctx, imageSpec(ctx)));
  if (config.tableMenu) menus.push(makeMenu(ctx, tableSpec(ctx)));

  // Focus moving in or out changes whether a menu is wanted, with no transaction to say so.
  const onFocusIn = (e: FocusEvent) => menus.forEach((m) => m.evaluate(e.target as Element));
  const onFocusOut = (e: FocusEvent) => menus.forEach((m) => m.evaluate(e.relatedTarget as Element | null));
  ctx.root.addEventListener('focusin', onFocusIn);
  ctx.root.addEventListener('focusout', onFocusOut);

  return {
    sync: (tr) => menus.forEach((m) => m.sync?.(tr)),
    editable: (on) => menus.forEach((m) => m.editable?.(on)),
    options: (changed) => menus.forEach((m) => m.options?.(changed)),
    destroy() {
      ctx.root.removeEventListener('focusin', onFocusIn);
      ctx.root.removeEventListener('focusout', onFocusOut);
      menus.forEach((m) => m.destroy());
    },
  };
};
