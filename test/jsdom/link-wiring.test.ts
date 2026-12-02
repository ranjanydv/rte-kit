import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NotifyEvent, Format } from '../../src/editor/contracts';
import { presets } from '../../src/schema/presets';
import type { Preset, RteNode } from '../../src/schema/types';
import { dataTransfer, mount, pasteEvent, typeText, type Mounted } from '../helpers/editor';

const mounted: Mounted<Format>[] = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
});

function setup(preset: Preset, value = '<p></p>') {
  const notify = vi.fn<(e: NotifyEvent) => void>();
  const m = mount({ preset, value, notify });
  mounted.push(m as unknown as Mounted<Format>);
  // The guard calls ctx.notify directly, so this is its strip counter.
  const strips = vi.spyOn(m.ctx, 'notify');
  return { ...m, notify, strips };
}

const linkHrefs = (doc: RteNode): string[] => {
  const out: string[] = [];
  const walk = (n: RteNode) => {
    for (const m of n.marks ?? []) if (m.type === 'link') out.push(String(m.attrs?.href));
    n.content?.forEach(walk);
  };
  walk(doc);
  return out;
};
const hrefsOf = (i: ReturnType<typeof setup>['instance']) => linkHrefs(i.editor.getJSON() as RteNode);

// Selects all text of the first paragraph and pastes plain text over it, through the view like a clipboard paste.
function pasteOverSelection(s: ReturnType<typeof setup>, plain: string) {
  const { editor } = s.instance;
  editor.commands.setTextSelection({ from: 1, to: editor.state.doc.firstChild!.nodeSize - 1 });
  const dt = dataTransfer({ plain });
  editor.view.pasteText(plain, pasteEvent(dt) as ClipboardEvent);
}

describe('typing (post preset: https only, nothing relative)', () => {
  it("'a@b.com ' makes no link, and neither notify nor the guard fires", () => {
    const s = setup(presets.post);
    typeText(s.instance.editor, 'a@b.com ');
    expect(hrefsOf(s.instance)).toEqual([]);
    expect(s.instance.getValue()).toBe('<p>a@b.com </p>');
    expect(s.notify).not.toHaveBeenCalled();
    expect(s.strips).not.toHaveBeenCalled();
  });

  it("'example.com ' becomes an https://example.com link with the forced attributes", () => {
    const s = setup(presets.post);
    typeText(s.instance.editor, 'example.com ');
    expect(hrefsOf(s.instance)).toEqual(['https://example.com']);
    expect(s.instance.getValue()).toContain('target="_blank" rel="noopener noreferrer nofollow" href="https://example.com"');
    expect(s.notify).not.toHaveBeenCalled();
  });

  it('pasting mailto:a@b.com over a selection makes no link, and neither notify nor the guard fires', () => {
    const s = setup(presets.post, '<p>hello</p>');
    pasteOverSelection(s, 'mailto:a@b.com');
    expect(hrefsOf(s.instance)).toEqual([]);
    expect(s.instance.editor.state.doc.textContent).toBe('mailto:a@b.com');
    expect(s.notify).not.toHaveBeenCalled();
    expect(s.strips).not.toHaveBeenCalled();
  });

  it('positive control: pasting an https URL over a selection links it, so the handler did run', () => {
    const s = setup(presets.post, '<p>hello</p>');
    pasteOverSelection(s, 'https://example.com/a');
    expect(hrefsOf(s.instance)).toEqual(['https://example.com/a']);
    expect(s.notify).not.toHaveBeenCalled();
    expect(s.strips).not.toHaveBeenCalled();
  });
});

describe('typing (full preset)', () => {
  it("'a@b.com ' becomes a mailto: link", () => {
    const s = setup(presets.full);
    typeText(s.instance.editor, 'a@b.com ');
    expect(hrefsOf(s.instance)).toEqual(['mailto:a@b.com']);
    expect(s.notify).not.toHaveBeenCalled();
  });

  it.each(['localhost ', '10.0.0.1 '])('%j stays text', (typed) => {
    const s = setup(presets.full);
    typeText(s.instance.editor, typed);
    expect(hrefsOf(s.instance)).toEqual([]);
    expect(s.instance.getValue()).toBe(`<p>${typed}</p>`);
  });

  it('pasting mailto:a@b.com over a selection links it', () => {
    const s = setup(presets.full, '<p>hello</p>');
    pasteOverSelection(s, 'mailto:a@b.com');
    expect(hrefsOf(s.instance)).toEqual(['mailto:a@b.com']);
  });
});

describe('extension wiring', () => {
  const option = (m: { instance: { editor: import('@tiptap/core').Editor } }, name: string, key: string) =>
    (m.instance.editor.extensionManager.extensions.find((x) => x.name === name)!.options as Record<string, unknown>)[key];

  it('a custom forced target and rel reach the stored link HTML', () => {
    const post = presets.post;
    const preset: Preset = { ...post, marks: { ...post.marks, link: { ...post.marks.link!, force: { target: '_self', rel: 'nofollow ugc' } } } };
    const s = setup(preset);
    typeText(s.instance.editor, 'example.com ');
    expect(s.instance.getValue()).toContain('target="_self" rel="nofollow ugc" href="https://example.com"');
  });

  it('links never open on a click, so a read-only editor does not navigate away from the form', () => {
    expect(option(setup(presets.full), 'link', 'openOnClick')).toBe(false);
  });

  it.each([
    ['top', presets.article],
    ['anywhere', { ...presets.full, nodes: { ...presets.full.nodes, table: { placement: 'anywhere' as const } } }],
  ])('tables are not resizable (%s placement)', (_name, preset) => {
    expect(option(setup(preset), 'table', 'resizable')).toBe(false);
  });
});
