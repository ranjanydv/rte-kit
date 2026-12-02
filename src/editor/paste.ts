import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { imageSrc } from '../schema/url';
import type { Ctx, PastePlugin } from './contracts';

export type PasteRoute = 'native' | 'copy-image' | 'files';

/**
 * PLAN 6.2 steps 3 to 5, from the clipboard types and whether text/plain is empty only. The HTML is never parsed
 * here: DOMParser is a Trusted Types sink.
 */
export function route(i: { types: readonly string[]; hasFiles: boolean; plainEmpty: boolean }): PasteRoute {
  if (!i.hasFiles) return 'native';
  if (!i.types.includes('text/html')) return 'files';
  return i.plainEmpty ? 'copy-image' : 'native';
}

// True when the event was handled and the default paste or drop must be skipped.
function take(ctx: Ctx, dt: DataTransfer | null, source: 'paste' | 'drop', at: () => number | undefined): boolean {
  if (!dt?.files.length) return false;
  const kind = route({ types: dt.types, hasFiles: true, plainEmpty: dt.getData('text/plain') === '' });
  if (kind === 'native') return false;
  const files = Array.from(dt.files);
  if (ctx.opts().onFiles?.(files, source)) return true;
  const up = ctx.upload?.enabled() ? ctx.upload : null;
  if (kind === 'copy-image' && !(up && ctx.opts().upload?.pastedImages === 'strip')) return false;
  if (!up) {
    ctx.notify('files-not-allowed');
    return true;
  }
  const pos = at();
  if (pos === undefined) up.enqueue(files, source);
  else up.enqueue(files, source, pos);
  return true;
}

// Judged on the value the image policy accepts (trimmed), so leading whitespace cannot hide a remote URL.
const remoteImage = (n: PMNode) => n.type.name === 'image' && /^https?:/i.test(imageSrc(n.attrs.src, true) ?? '');

// Rebuilds only the branches that lost an image; a parent left with invalid content is refilled or dropped.
function withoutRemoteImages(frag: Fragment): Fragment {
  const out: PMNode[] = [];
  let changed = false;
  frag.forEach((n) => {
    if (remoteImage(n)) {
      changed = true;
      return;
    }
    const content = withoutRemoteImages(n.content);
    if (content === n.content) {
      out.push(n);
      return;
    }
    changed = true;
    const next = n.type.validContent(content) ? n.copy(content) : n.type.createAndFill(n.attrs, null, n.marks);
    if (next) out.push(next);
  });
  return changed ? Fragment.fromArray(out) : frag;
}

export const pastePlugin: PastePlugin = (ctx) =>
  new Plugin({
    props: {
      handlePaste: (_view, event) => take(ctx, (event as ClipboardEvent).clipboardData, 'paste', () => undefined),
      handleDrop: (view, event) => {
        if (view.dragging) return false;
        const e = event as DragEvent;
        return take(ctx, e.dataTransfer, 'drop', () => view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos);
      },
      transformPasted(slice) {
        if (ctx.opts().upload?.pastedImages !== 'strip') return slice;
        const content = withoutRemoteImages(slice.content);
        if (content === slice.content) return slice;
        const open = Slice.maxOpen(content);
        return new Slice(content, Math.min(slice.openStart, open.openStart), Math.min(slice.openEnd, open.openEnd));
      },
    },
    // Every external file drag over the root is claimed, so a miss on the content or a drop on the toolbar never
    // navigates the page. Internal drags are left alone.
    view(view: EditorView) {
      const claim = (e: DragEvent) => {
        if (!view.dragging && e.dataTransfer?.types.includes('Files')) e.preventDefault();
      };
      ctx.root.addEventListener('dragover', claim);
      ctx.root.addEventListener('drop', claim);
      return {
        destroy() {
          ctx.root.removeEventListener('dragover', claim);
          ctx.root.removeEventListener('drop', claim);
        },
      };
    },
  });
