import { Editor } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { renderToHtml } from '../../src/renderer';
import { RULES, shapeOf } from '../../src/renderer/policy';
import { MARK_RANK, hasMark } from '../../src/schema/presets';
import { pruneDoc } from '../../src/schema/prune';
import { canon } from '../helpers/canon';
import { extensionsFor } from '../helpers/extensions';
import { aligned, cases, doc, link, mark, p, text } from '../fixtures/docs';
import { presets } from '../../src/schema/presets';

const make = (preset: (typeof cases)[number]['preset'], content: unknown) =>
  new Editor({ element: document.createElement('div'), extensions: extensionsFor(preset), content: content as never, injectCSS: false });

describe.each(cases)('round trip: $name', ({ preset, doc: fixture }) => {
  it('the fixture is a valid document for the preset (the editor keeps all of it)', () => {
    const ed = make(preset, fixture);
    expect(ed.getJSON()).toEqual(fixture);
    ed.destroy();
  });

  it('editor HTML and renderer HTML agree under canon', () => {
    const ed = make(preset, fixture);
    expect(canon(renderToHtml(fixture, { preset }))).toBe(canon(ed.getHTML()));
    ed.destroy();
  });

  it('getJSON after setContent(getHTML()) returns the input', () => {
    const ed = make(preset, fixture);
    const html = ed.getHTML();
    ed.commands.setContent(html);
    expect(ed.getJSON()).toEqual(fixture);
    ed.destroy();
  });

  it('MARK_RANK is the order of the editor schema marks', () => {
    const ed = make(preset, fixture);
    expect(Object.keys(ed.schema.marks)).toEqual(MARK_RANK.filter((m) => hasMark(preset, m)));
    ed.destroy();
  });
});

describe('align fixture', () => {
  it('renders each alignment as a generated text-align and survives the editor round trip', () => {
    const html = renderToHtml(doc(aligned), { preset: presets.article });
    expect(html).toContain('<th style="text-align:left">');
    expect(html).toContain('<th style="text-align:center">');
    expect(html).toContain('<th style="text-align:right">');
    expect(html).toContain('<td colspan="2" style="text-align:center">');
    expect(html).toContain('<td rowspan="2">');
    const ed = make(presets.article, doc(aligned));
    expect(canon(ed.getHTML())).toBe(canon(html));
    ed.destroy();
  });
});

describe('duplicate mark types in raw JSON', () => {
  const raw = doc(p(text('x', mark('bold'), mark('bold')), text('y', link('https://example.com/a'), link('https://example.com/b'))));
  const preset = presets.full;

  it('the editor, loaded as M2 loadJson will (pruned first), agrees with the renderer: the first of each wins', () => {
    const ed = make(preset, pruneDoc(raw, shapeOf(preset), RULES).doc);
    const [x, y] = ed.getJSON().content![0]!.content!;
    expect(x!.marks!.map((m) => m.type)).toEqual(['bold']);
    expect(y!.marks!.map((m) => [m.type, m.attrs!.href])).toEqual([['link', 'https://example.com/a']]);
    expect(canon(renderToHtml(raw, { preset }))).toBe(canon(ed.getHTML()));
    ed.destroy();
  });
});
