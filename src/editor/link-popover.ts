import { Plugin, PluginKey, TextSelection, type Selection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { linkInput } from '../schema/url';
import type { LinkControl, LinkPlugin, MountLinkPopover, OverlayEntry } from './contracts';
import { rangeAnchor } from './overlays';

interface Target { from: number; to: number }
const targetKey = new PluginKey<Target | null>('rteLinkTarget');

/** Marks the range being linked while the popover holds the focus, so the selection stays visible (B36). */
export const linkPlugin: LinkPlugin = () =>
  new Plugin<Target | null>({
    key: targetKey,
    state: {
      init: () => null,
      apply(tr, prev) {
        const meta = tr.getMeta(targetKey) as Target | null | undefined;
        if (meta !== undefined) return meta;
        return prev && tr.docChanged ? { from: tr.mapping.map(prev.from), to: tr.mapping.map(prev.to) } : prev;
      },
    },
    props: {
      decorations(state) {
        const t = targetKey.getState(state);
        return t && t.from < t.to ? DecorationSet.create(state.doc, [Decoration.inline(t.from, t.to, { 'data-rte-target': '' })]) : null;
      },
    },
  });

/** Runs before the Editor exists, so ctx.editor is used only from event handlers. */
export const mountLinkPopover: MountLinkPopover = (ctx) => {
  const rule = ctx.preset.marks.link!;
  const doc = ctx.root.ownerDocument;
  const el = doc.createElement('dialog');
  el.setAttribute('popover', 'manual');
  el.dataset.rteSlot = 'link-popover';

  // No <form> and no input names: the editor sits inside host forms.
  const labelled = (name: string, kind: 'text' | 'switch') => {
    const label = doc.createElement('label');
    label.dataset.rteField = name;
    const input = doc.createElement('input');
    const text = doc.createElement('span');
    if (kind === 'switch') {
      input.type = 'checkbox';
      input.setAttribute('role', 'switch');
      label.append(input, text);
    } else {
      input.type = 'text';
      input.setAttribute('inputmode', 'url');
      input.autocomplete = 'off';
      input.spellcheck = false;
      label.append(text, input);
    }
    return { label, input, text };
  };
  const button = (name: string) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.dataset.rteAction = name;
    return b;
  };
  const url = labelled('url', 'text');
  const newTab = labelled('newTab', 'switch');
  const follow = labelled('follow', 'switch');
  const apply = button('apply');
  const cancel = button('cancel');
  const remove = button('remove');
  const actions = doc.createElement('div');
  actions.dataset.rteField = 'actions';
  actions.append(apply, cancel, remove);
  el.append(url.label);
  if (!rule.force) el.append(newTab.label, follow.label);
  el.append(actions);
  ctx.root.append(el);

  const relabel = () => {
    const l = ctx.labels();
    el.setAttribute('aria-label', l.linkDialog);
    url.text.textContent = l.linkUrl;
    newTab.text.textContent = l.linkNewTab;
    follow.text.textContent = l.linkFollow;
    apply.textContent = l.apply;
    cancel.textContent = l.cancel;
    remove.textContent = l.unlink;
  };
  relabel();

  let open = false;
  let origin: Selection | null = null;
  let untrack = () => {};

  const target = () => targetKey.getState(ctx.editor.state) ?? null;
  const clearInvalid = () => {
    url.input.removeAttribute('aria-invalid');
    url.input.removeAttribute('data-rte-invalid');
  };
  url.input.addEventListener('input', clearInvalid);

  const entry: OverlayEntry = {
    kind: 'dialog',
    el,
    close: () => close(true),
    focus() {
      url.input.focus();
      return true;
    },
  };

  const onPointerDown = (e: PointerEvent) => {
    const path = e.composedPath();
    if (path.includes(el)) return;
    // Focus stays with the editor when the press lands on its own content or menus.
    close(path.includes(ctx.root));
  };

  // Focus that leaves the editor (Tab past the last button) would strand the dialog over the page. A null target is a window blur
  // or a file picker, unless the dialog is hidden: scrolling its range out of view blurs the input and leaves it without focus.
  const onFocusOut = (e: FocusEvent) => {
    const to = e.relatedTarget as Node | null;
    if (open && (to ? !ctx.root.contains(to) : !el.hasAttribute('data-rte-active'))) close(false);
  };
  ctx.root.addEventListener('focusout', onFocusOut);

  // The browser closes a manual popover whose element moved in the DOM (PLAN 6.2), so the state must follow.
  const onToggle = (e: Event) => {
    if (open && (e as ToggleEvent).newState === 'closed') close(false);
  };
  el.addEventListener('toggle', onToggle);

  function close(restoreFocus: boolean) {
    if (!open) return;
    open = false;
    untrack();
    ctx.overlays.remove(entry);
    doc.removeEventListener('pointerdown', onPointerDown, true);
    el.hidePopover();
    el.removeAttribute('data-rte-active');
    clearInvalid();
    const view = ctx.editor.view;
    const tr = view.state.tr.setMeta(targetKey, null);
    if (restoreFocus && origin) {
      const size = tr.doc.content.size;
      const at = (p: number) => tr.doc.resolve(Math.min(p, size));
      tr.setSelection(TextSelection.between(at(origin.anchor), at(origin.head)));
    }
    view.dispatch(tr);
    if (restoreFocus) view.focus();
  }

  function submit() {
    const e = ctx.editor;
    const range = target();
    if (!range) return;
    const chain = () => e.chain().setTextSelection(range);
    const value = url.input.value.trim();
    if (!value) {
      chain().unsetLink().run();
      return close(true);
    }
    const href = linkInput(value, rule);
    if (href === null) {
      url.input.setAttribute('aria-invalid', 'true');
      url.input.setAttribute('data-rte-invalid', '');
      ctx.notify('unsafe-url');
      return;
    }
    // target and rel are always explicit, so an unchecked switch survives the save and reload (B1).
    const attrs = rule.force
      ? { href }
      : {
          href,
          target: newTab.input.checked ? '_blank' : '_self',
          rel: [...(newTab.input.checked ? ['noopener'] : []), ...(follow.input.checked ? [] : ['noreferrer', 'nofollow'])].join(' '),
        };
    chain().setLink(attrs).run();
    close(true);
  }

  url.input.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    // Mod+Enter cannot confirm an IME candidate, so it needs no composition guard.
    if (ev.ctrlKey || ev.metaKey || (!ev.isComposing && ev.keyCode !== 229)) submit();
  });
  apply.addEventListener('click', submit);
  cancel.addEventListener('click', () => close(true));
  remove.addEventListener('click', () => {
    const range = target();
    if (range) ctx.editor.chain().setTextSelection(range).unsetLink().run();
    close(true);
  });

  const control: LinkControl = {
    get isOpen() {
      return open;
    },
    open() {
      const e = ctx.editor;
      if (!e.isEditable) return;
      if (open) return void url.input.focus();
      origin = e.state.selection;
      const existing = e.isActive('link');
      if (existing) e.commands.extendMarkRange('link');
      const { from, to } = e.state.selection;
      const attrs = e.getAttributes('link');
      url.input.value = existing ? String(attrs.href ?? '') : '';
      newTab.input.checked = existing ? attrs.target === '_blank' : true;
      follow.input.checked = existing ? !String(attrs.rel ?? '').includes('nofollow') : false;
      remove.hidden = !existing;
      clearInvalid();
      // Set before the transaction below, so a menu that re-evaluates sees the popover as open.
      open = true;
      e.view.dispatch(e.state.tr.setMeta(targetKey, { from, to }));
      el.showPopover();
      ctx.overlays.push(entry);
      untrack = ctx.overlays.track(el, () => {
        const t = target();
        return t && rangeAnchor(ctx.editor.view, t.from, t.to);
      });
      doc.addEventListener('pointerdown', onPointerDown, true);
      url.input.focus();
      url.input.select();
    },
    close,
    editable(on) {
      if (!on) close(false);
    },
    options(changed) {
      if (changed.has('labels')) relabel();
    },
    destroy() {
      open = false;
      untrack();
      ctx.overlays.remove(entry);
      doc.removeEventListener('pointerdown', onPointerDown, true);
      ctx.root.removeEventListener('focusout', onFocusOut);
      el.removeEventListener('toggle', onToggle);
      el.remove();
    },
  };
  return control;
};
