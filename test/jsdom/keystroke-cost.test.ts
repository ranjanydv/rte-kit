import { Editor } from '@tiptap/core';
import { DOMSerializer, Node as PMNode } from '@tiptap/pm/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Format } from '../../src/editor/contracts';
import { presets } from '../../src/schema/presets';
import { mount, typeText, type Mounted } from '../helpers/editor';

const mounted: Mounted<Format>[] = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.cleanup();
  vi.restoreAllMocks();
});

// One serialization is one HTML fragment serialization (core builds a DOMSerializer per getHTMLFromFragment call)
// or one toJSON of a doc node; toJSON recurses through children, so only doc nodes count.
function counters() {
  const real = PMNode.prototype.toJSON;
  const docJson = vi.spyOn(PMNode.prototype, 'toJSON').mockImplementation(function (this: PMNode) {
    if (this.type.name === 'doc') calls.json++;
    return real.call(this);
  });
  const html = vi.spyOn(DOMSerializer, 'fromSchema');
  const getHTML = vi.spyOn(Editor.prototype, 'getHTML');
  const getJSON = vi.spyOn(Editor.prototype, 'getJSON');
  const calls = { json: 0 };
  return {
    total: () => calls.json + html.mock.calls.length + getHTML.mock.calls.length + getJSON.mock.calls.length,
    reset: () => {
      calls.json = 0;
      html.mockClear();
      getHTML.mockClear();
      getJSON.mockClear();
    },
    docJson,
  };
}

describe('per-keystroke cost (PLAN §8)', () => {
  it.each(['html', 'json'] as const)('%s: at most one serialization per change event over 100 keystrokes', (format) => {
    const onChange = vi.fn();
    const m = mount({ preset: presets.full, format, onChange } as never);
    mounted.push(m as unknown as Mounted<Format>);
    const c = counters();
    c.reset();
    typeText(m.instance.editor, 'x'.repeat(100));
    expect(onChange).toHaveBeenCalledTimes(100);
    expect(c.total()).toBeGreaterThan(0); // the spies see the serializer, so a zero cannot hide a broken spy
    expect(c.total()).toBeLessThanOrEqual(100);
  });

  it('without onChange, typing serializes nothing', () => {
    const m = mount({ preset: presets.full });
    mounted.push(m as unknown as Mounted<Format>);
    const c = counters();
    c.reset();
    typeText(m.instance.editor, 'x'.repeat(100));
    expect(c.total()).toBe(0);
  });

  it.each(['html', 'json'] as const)('%s: an echo setValue after an emit reuses the emitted serialization and serializes only the input', (format) => {
    const onChange = vi.fn();
    const m = mount({ preset: presets.full, format, onChange } as never);
    mounted.push(m as unknown as Mounted<Format>);
    typeText(m.instance.editor, 'abc');
    const emitted = onChange.mock.lastCall![0] as string;
    const c = counters();
    c.reset();
    m.instance.setValue(emitted);
    expect(c.total()).toBe(1);
  });

  it.each(['html', 'json'] as const)('%s: getValue after an emit reuses it', (format) => {
    const onChange = vi.fn();
    const m = mount({ preset: presets.full, format, onChange } as never);
    mounted.push(m as unknown as Mounted<Format>);
    typeText(m.instance.editor, 'abc');
    const c = counters();
    c.reset();
    m.instance.getValue();
    m.instance.getValue();
    expect(c.total()).toBe(0);
  });
});
