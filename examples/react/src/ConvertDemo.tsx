import { useMemo, useState } from 'react';
import { escapeHtml, hasVisibleText, plainTextToHtml, presets, visibleTextLength, type RteNode } from '@theranzanydv/rte-kit';
import { htmlToJson } from '@theranzanydv/rte-kit/html';
import { renderToHtml } from '@theranzanydv/rte-kit/renderer';
import { RichText } from '@theranzanydv/rte-kit/renderer/react';
import { Select } from './controls';
import type { PresetName } from './settings';

const MESSY_HTML = `<h2 onclick="alert(1)" style="color:red">Pasted from somewhere</h2>
<p>A <a href="https://example.com/">safe link</a> and an <a href="javascript:alert(1)">unsafe one</a>.</p>
<script>alert(1)</script>
<p><span style="font-size:40px">Inline styles</span> and <b>bold</b> text, a <font color="red">font tag</font>.</p>
<table><tr><th>Name</th><th>Qty</th></tr><tr><td>Apples</td><td>3</td></tr></table>`;

const HOSTILE_JSON = JSON.stringify({
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2, id: 'x" onmouseover="alert(1)' }, content: [{ type: 'text', text: 'Stored JSON is not trusted' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'A link', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)', class: 'x', onclick: 'alert(1)' } }] },
        { type: 'text', text: ' and <b>markup</b> in text.' },
      ],
    },
    { type: 'image', attrs: { src: '//evil.example/x.png', alt: 'protocol-relative' } },
    { type: 'madeUpNode', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Unknown nodes are unwrapped.' }] }] },
  ],
}, null, 2);

const PRESET_OPTIONS: readonly (readonly [PresetName, string])[] = [['full', 'full'], ['article', 'article'], ['legal', 'legal'], ['post', 'post']];

function attempt<T>(fn: () => T): { ok: T } | { error: string } {
  try {
    return { ok: fn() };
  } catch (e) {
    return { error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }
}

/** The helpers that work without an editor: HTML to JSON, plain text to HTML, and rendering untrusted JSON. */
export function ConvertDemo() {
  const [html, setHtml] = useState(MESSY_HTML);
  const [name, setName] = useState<PresetName>('article');
  const [text, setText] = useState('First paragraph with <b>angle brackets</b> & an ampersand.\nSecond line, same paragraph.\n\nA second paragraph.');
  const [json, setJson] = useState(HOSTILE_JSON);
  const preset = presets[name];

  const converted = useMemo(() => attempt(() => htmlToJson(html, preset)), [html, preset]);
  const rendered = useMemo(() => attempt(() => renderToHtml(JSON.parse(json) as RteNode, { preset: presets.article })), [json]);

  return (
    <div className="convert">
      <section>
        <h2>HTML to JSON</h2>
        <p className="note">
          <code>htmlToJson</code> parses with the editor's own rules, so the result equals what the editor would hold for the same HTML. Scripts, event handlers and styles are gone. Links are not checked here: the editor and the renderer check them when they use the JSON.
        </p>
        <Select label="Preset" value={name} onChange={(v) => setName(v)} options={PRESET_OPTIONS} />
        <label className="field">
          <span>HTML</span>
          <textarea rows={9} value={html} onChange={(e) => setHtml(e.target.value)} spellCheck={false} />
        </label>
        {'error' in converted ? (
          <p role="alert" className="error">{converted.error}</p>
        ) : (
          <div className="two">
            <div data-rte-content className="preview"><RichText content={converted.ok} preset={preset} /></div>
            <pre className="code" tabIndex={0}>{JSON.stringify(converted.ok, null, 2)}</pre>
          </div>
        )}
      </section>

      <section>
        <h2>Plain text to HTML</h2>
        <p className="note">There is no plain-text input. Convert it first, which also escapes it.</p>
        <label className="field">
          <span>Text</span>
          <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
        </label>
        <dl className="facts">
          <dt><code>plainTextToHtml</code></dt>
          <dd><code>{plainTextToHtml(text) || '(empty)'}</code></dd>
          <dt><code>escapeHtml</code></dt>
          <dd><code>{escapeHtml(text)}</code></dd>
          <dt><code>hasVisibleText</code></dt>
          <dd>{String(hasVisibleText(plainTextToHtml(text)))}</dd>
          <dt><code>visibleTextLength</code></dt>
          <dd>{visibleTextLength(plainTextToHtml(text))}</dd>
        </dl>
      </section>

      <section>
        <h2>Rendering stored JSON you do not trust</h2>
        <p className="note">
          <code>renderToHtml</code> escapes text, allows only the preset's tags and attributes, drops unsafe links and images, and unwraps unknown nodes. It needs no DOM, so this is also what a server or an edge runtime produces.
        </p>
        <label className="field">
          <span>JSON</span>
          <textarea rows={10} value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} />
        </label>
        {'error' in rendered ? <p role="alert" className="error">{rendered.error}</p> : <pre className="code" tabIndex={0}>{rendered.ok}</pre>}
      </section>
    </div>
  );
}
