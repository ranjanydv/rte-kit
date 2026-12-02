import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createEditor } from '@theranzanydv/rte-kit';
import { RichTextEditor, useRichTextEditor } from '../../src/react';
import { presets } from '../../src/schema/presets';

vi.mock('@theranzanydv/rte-kit', async (importOriginal) => {
  const real = await importOriginal<typeof import('@theranzanydv/rte-kit')>();
  return { ...real, createEditor: vi.fn(real.createEditor) };
});

describe('react SSR', () => {
  it('runs with no DOM at all', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  });

  it('renders only the root element, and never creates an editor', () => {
    const html = renderToString(
      h(RichTextEditor, {
        preset: presets.full,
        value: '<p>stored</p>',
        className: 'field',
        icons: { bold: h('b', null, 'B'), italic: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
        onChange: () => {},
      }),
    );
    expect(html).toBe('<div class="field"></div>');
    expect(createEditor).not.toHaveBeenCalled();
  });

  it('the hook renders on the server with no instance and no pending uploads', () => {
    let seen: { instance: unknown; pending: number } | undefined;
    function Hooked() {
      const r = useRichTextEditor({ preset: presets.full, value: '<p>x</p>' });
      seen = r;
      return h('div', { ref: r.ref });
    }
    expect(renderToString(h(Hooked))).toBe('<div></div>');
    expect(seen).toMatchObject({ instance: null, pending: 0 });
    expect(createEditor).not.toHaveBeenCalled();
  });

  it('the spy sees a real call (positive control)', () => {
    expect(() => createEditor({} as never)).toThrow(TypeError);
    expect(createEditor).toHaveBeenCalledTimes(1);
  });
});
