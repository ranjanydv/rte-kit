import {
  Fragment, createElement as h, useCallback, useInsertionEffect, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore,
} from 'react';
import type { JSX, ReactNode, Ref, RefCallback } from 'react';
import { createPortal } from 'react-dom';
import { createEditor } from '@theranzanydv/rte-kit';
import type { EditorOptions, Format, IconInput, IconKey, LiveKey, LiveOptions, RteInstance, RteNode } from '@theranzanydv/rte-kit';

type Icons = Partial<Record<IconKey, IconInput>>;
type Options<F extends Format> = Omit<EditorOptions<F>, 'element' | 'icons'>;
type Live = Partial<LiveOptions<Format>>;

export type RichTextEditorProps<F extends Format = 'html'> = Omit<EditorOptions<F>, 'element' | 'icons'> & {
  icons?: Partial<Record<IconKey, IconInput | ReactNode>>;
  className?: string;
  instanceRef?: Ref<RteInstance<F>>;
};

// Only the keys that read props at create are absent here: format, toolbar, bubbleMenu, imageMenu, tableMenu, fullscreen
// and extensions. A different record is the host's key={id}.
const LIVE_KEYS = ['onChange', 'onBlur', 'onModEnter', 'notify', 'onFiles', 'resolveSrc', 'labels', 'upload', 'placeholder', 'icons', 'attributes'] as const satisfies readonly LiveKey[];
// Inline objects are the norm for these, so one level of equality keeps a re-render from repainting the editor.
const SHALLOW = new Set<LiveKey>(['labels', 'upload', 'icons', 'attributes']);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
function unchanged(key: LiveKey, a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!SHALLOW.has(key) || !isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.is(a[k], b[k]));
}

// Everything one editor needs between renders. Props are read from `o`, which is written before refs attach.
interface Core {
  o: Options<Format>;
  icons: Icons | undefined;
  inst: RteInstance<Format> | null;
  applied: Live;
  editable: boolean;
  // lastEmittedRef and lastAppliedRef of PLAN §6.4.
  emitted: string | RteNode | null;
  value: string | RteNode | null | undefined;
  tramp: Required<Pick<Live, 'onChange' | 'onBlur' | 'onModEnter' | 'notify' | 'onFiles' | 'resolveSrc'>>;
}

function makeCore(): Core {
  const c: Core = {
    o: undefined as never,
    icons: undefined,
    inst: null,
    applied: {},
    editable: true,
    emitted: null,
    value: undefined,
    // Stable functions read the latest props, so a new callback each render costs nothing.
    tramp: {
      onChange(v, i) {
        c.emitted = v;
        c.value = null;
        c.o.onChange?.(v, i);
      },
      onBlur: (i) => c.o.onBlur?.(i),
      onModEnter: () => c.o.onModEnter?.(),
      notify: (e) => c.o.notify?.(e),
      onFiles: (files, source) => c.o.onFiles?.(files, source) ?? false,
      resolveSrc: (src) => (c.o.resolveSrc ? c.o.resolveSrc(src) : src),
    },
  };
  return c;
}

// A callback is passed only while the host has one: without onChange the editor serializes nothing per keystroke.
function liveOf(c: Core): Live {
  const { o, tramp } = c;
  return {
    onChange: o.onChange || o.value !== undefined ? tramp.onChange : undefined,
    onBlur: o.onBlur && tramp.onBlur,
    onModEnter: o.onModEnter && tramp.onModEnter,
    notify: o.notify && tramp.notify,
    onFiles: o.onFiles && tramp.onFiles,
    resolveSrc: o.resolveSrc && tramp.resolveSrc,
    labels: o.labels,
    upload: o.upload,
    placeholder: o.placeholder,
    icons: c.icons,
    attributes: o.attributes,
  };
}

function useCore<F extends Format>(o: Options<F>, icons: Icons | undefined, onRoot?: (el: HTMLElement | null) => void) {
  const box = useRef<Core | null>(null);
  box.current ??= makeCore();
  const c = box.current;
  const [instance, setInstance] = useState<RteInstance<Format> | null>(null);

  // Insertion effects run in the mutation phase, before refs attach, and never for a render that did not commit.
  useInsertionEffect(() => {
    c.o = o as Options<Format>;
    c.icons = icons;
  });

  // Created after mount, never during render. React 19 calls the returned function instead of ref(null).
  const ref = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      onRoot?.(el);
      const live = liveOf(c);
      const inst = createEditor({ ...c.o, ...live, element: el } as EditorOptions<Format>);
      c.inst = inst;
      c.applied = live;
      c.editable = c.o.editable ?? true;
      c.emitted = null;
      c.value = c.o.value;
      setInstance(inst);
      return () => {
        c.inst = null;
        inst.destroy();
        onRoot?.(null);
        setInstance(null);
      };
    },
    // A new preset object rebuilds the editor with the latest props.
    [o.preset],
  );

  // A layout effect runs in the commit that wrote c.o, so a keystroke cannot land between the committed props and this sync.
  // It reads c.inst, not the state, so a render that swapped the preset never touches the old editor.
  useLayoutEffect(() => {
    const inst = c.inst;
    if (!inst) return;
    const next = liveOf(c);
    const diff: Record<string, unknown> = {};
    for (const k of LIVE_KEYS) if (!unchanged(k, next[k], c.applied[k])) diff[k] = next[k];
    if (Object.keys(diff).length) {
      c.applied = { ...c.applied, ...diff };
      inst.setOptions(diff as Live);
    }
    const editable = c.o.editable ?? true;
    if (editable !== c.editable) {
      c.editable = editable;
      inst.setEditable(editable);
    }
    const value = c.o.value;
    // A value the editor just emitted, or one already applied, must not be parsed again, even when setValue refused it.
    if (value !== undefined && value !== c.emitted && value !== c.value) {
      inst.setValue(value);
      c.value = value;
      c.emitted = null;
    }
  });

  return { ref: ref as RefCallback<HTMLElement>, instance: instance as RteInstance<F> | null };
}

const noop = () => {};

// A host function icon is called through a stable wrapper, so an inline one cannot make every render a setOptions.
// The wrapper calls the latest function, but the toolbar only draws again when something else changes.
interface FnIcons {
  fns: Map<IconKey, () => Element>;
  stable: Map<IconKey, () => Element>;
}
function stableIcon(st: FnIcons, key: IconKey, fn: () => Element): () => Element {
  st.fns.set(key, fn);
  if (!st.stable.has(key)) st.stable.set(key, () => st.fns.get(key)!());
  return st.stable.get(key)!;
}

export function useRichTextEditor<F extends Format = 'html'>(
  o: Omit<RichTextEditorProps<F>, 'className' | 'instanceRef' | 'icons'> & { icons?: Icons },
): { ref: RefCallback<HTMLElement>; instance: RteInstance<F> | null; pending: number } {
  const { icons: raw, ...options } = o;
  const fnIcons = useRef<FnIcons | null>(null);
  fnIcons.current ??= { fns: new Map(), stable: new Map() };
  let icons: Icons | undefined;
  for (const key of Object.keys(raw ?? {}) as IconKey[]) {
    const v = raw![key];
    if (v == null) continue;
    (icons ??= {})[key] = typeof v === 'function' ? stableIcon(fnIcons.current, key, v as () => Element) : v;
  }
  const { ref, instance } = useCore<F>(options as Options<F>, icons);
  const subscribe = useCallback((notify: () => void) => (instance ? instance.uploads.subscribe(() => notify()) : noop), [instance]);
  const pending = useSyncExternalStore(subscribe, () => instance?.uploads.pending ?? 0, () => 0);
  return { ref, instance, pending };
}

// A string, an Element and a function go to the vanilla editor as they are. Anything else is rendered by React.
const isVanilla = (v: unknown): v is IconInput => typeof v === 'string' || typeof v === 'function' || (isObject(v) && (v as { nodeType?: unknown }).nodeType === 1);
const isNode = (v: unknown): v is ReactNode => v != null && typeof v !== 'boolean' && !isVanilla(v);

interface Portals {
  root: HTMLElement | null;
  spans: Map<HTMLElement, { key: IconKey; id: number }>;
  makers: Map<IconKey, () => HTMLElement>;
  fn: FnIcons;
  watch: MutationObserver | null;
  next: number;
}

// The vanilla editor allocates a span each time it draws an icon. React fills it through a portal, and a span that left the
// editor (the fullscreen toggle swaps icons, setOptions rebuilds them) is dropped, which unmounts its portal.
function useIconPortals(raw: RichTextEditorProps['icons']) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const box = useRef<Portals | null>(null);
  box.current ??= { root: null, spans: new Map(), makers: new Map(), fn: { fns: new Map(), stable: new Map() }, watch: null, next: 0 };
  const st = box.current;

  const maker = (key: IconKey) => {
    let make = st.makers.get(key);
    if (!make) {
      make = () => {
        const span = document.createElement('span');
        st.spans.set(span, { key, id: ++st.next });
        if (st.root && !st.watch) {
          // Draws that put no new span in place (a swap to a built-in icon) leave the old portal behind, so watch for it.
          st.watch = new MutationObserver(() => {
            if ([...st.spans.keys()].some((s) => !st.root?.contains(s))) rerender();
          });
          st.watch.observe(st.root, { childList: true, subtree: true });
        }
        rerender();
        return span;
      };
      st.makers.set(key, make);
    }
    return make;
  };

  const icons: Icons = {};
  let any = false;
  for (const key of Object.keys(raw ?? {}) as IconKey[]) {
    const v = raw![key];
    if (v == null || typeof v === 'boolean') continue;
    if (typeof v === 'function') icons[key] = stableIcon(st.fn, key, v as () => Element);
    else icons[key] = isVanilla(v) ? v : maker(key);
    any = true;
  }

  const attach = useCallback((el: HTMLElement | null) => {
    st.root = el;
    if (!el) {
      st.watch?.disconnect();
      st.watch = null;
    }
  }, [st]);

  const portals: ReactNode[] = [];
  for (const [span, { key, id }] of st.spans) {
    if (!st.root?.contains(span)) st.spans.delete(span);
    else if (isNode(raw?.[key])) portals.push(createPortal(raw![key] as ReactNode, span, String(id)));
  }
  return { icons: any ? icons : undefined, attach, portals };
}

function bindRef<T>(ref: Ref<T>, value: T): () => void {
  if (typeof ref === 'function') {
    const cleanup = ref(value);
    return typeof cleanup === 'function' ? cleanup : () => ref(null);
  }
  ref!.current = value;
  return () => {
    ref!.current = null;
  };
}

export function RichTextEditor<F extends Format = 'html'>(p: RichTextEditorProps<F>): JSX.Element {
  const { className, instanceRef, icons: raw, ...options } = p;
  const { icons, attach, portals } = useIconPortals(raw);
  const { ref, instance } = useCore<F>(options as Options<F>, icons, attach);
  useLayoutEffect(() => (instance && instanceRef ? bindRef(instanceRef, instance) : undefined), [instance, instanceRef]);
  // React renders no children into the root: the vanilla editor owns it. The portals sit beside it.
  return h(Fragment, null, h('div', { ref, className }), ...portals);
}
