import { afterEach, describe, expect, it } from 'vitest';
import type { Format } from '../../src/editor/contracts';
import { presets } from '../../src/schema/presets';
import { mount, typeText, type Mounted } from '../helpers/editor';

const mounted: Mounted<Format>[] = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
});

const images = (doc: { descendants(f: (n: { type: { name: string } }, pos: number) => void): void }) => {
  const at: number[] = [];
  doc.descendants((n, pos) => {
    if (n.type.name === 'image') at.push(pos);
  });
  return at;
};

describe('clearHistory (B9)', () => {
  it('undo after clearHistory brings the deleted image back once and cannot reach the state before the call', () => {
    const m = mount({ preset: presets.full, value: '<p>start</p>' });
    mounted.push(m as unknown as Mounted<Format>);
    const { editor } = m.instance;
    typeText(editor, '!');
    editor.commands.setImage({ src: 'https://example.com/a.png' });
    expect(images(editor.state.doc)).toHaveLength(1);
    expect(editor.can().undo()).toBe(true);

    m.instance.clearHistory();
    expect(editor.can().undo()).toBe(false);

    const [at] = images(editor.state.doc);
    editor.view.dispatch(editor.state.tr.delete(at!, at! + 1));
    expect(images(editor.state.doc)).toHaveLength(0);

    expect(editor.commands.undo()).toBe(true);
    expect(images(editor.state.doc)).toHaveLength(1);
    expect(editor.commands.undo()).toBe(false);
    expect(editor.can().undo()).toBe(false);
    // The text typed before the call is still there: nothing older than the call is reachable.
    expect(editor.state.doc.textContent).toContain('start!');
    expect(images(editor.state.doc)).toHaveLength(1);
  });

  it('typing after the call is undoable again, and redo works', () => {
    const m = mount({ preset: presets.full });
    mounted.push(m as unknown as Mounted<Format>);
    const { editor } = m.instance;
    typeText(editor, 'x');
    m.instance.clearHistory();
    typeText(editor, 'y');
    expect(editor.can().undo()).toBe(true);
    editor.commands.undo();
    expect(editor.state.doc.textContent).toBe('x');
    expect(editor.can().redo()).toBe(true);
    editor.commands.redo();
    expect(editor.state.doc.textContent).toBe('xy');
  });

  it('setValue replaces never enter the history, before or after a clear', () => {
    const m = mount({ preset: presets.full });
    mounted.push(m as unknown as Mounted<Format>);
    m.instance.setValue('<p>one</p>');
    m.instance.clearHistory();
    m.instance.setValue('<p>two</p>');
    expect(m.instance.editor.can().undo()).toBe(false);
  });
});
