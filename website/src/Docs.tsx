import { useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight } from 'lucide-react';
import { guides } from './pages';
import { editorPackages, packageName } from './install';
import { Code, repo } from './ui';
import './guides.css';

type Topic = keyof typeof guides;
const topics = Object.keys(guides) as Topic[];

function Installation() {
  const [target, setTarget] = useState('React');
  const [command, setCommand] = useState('npm install');
  const renderer = target === 'Renderer';
  return (
    <>
      <p>rte-kit pairs a TipTap editor with a renderer that reads the same document. Choose what your application needs to load.</p>
      <div role="group" className="choices" aria-label="Integration">
        {['React', 'Vanilla JS', 'Renderer'].map(t =>
          <button type="button" key={t} onClick={() => setTarget(t)} aria-pressed={t === target}>{t}</button>)}
      </div>
      <h2>{renderer ? 'Render stored JSON' : target === 'React' ? 'Add to a React 19 app' : 'Add to a JavaScript app'}</h2>
      <p>{renderer
        ? 'Use the renderer entry in a server, a static build or a client app. It needs neither TipTap nor a browser DOM.'
        : 'The editor needs six TipTap peers. This command pins them together to keep a single version of ProseMirror in your project.'}</p>
      <div role="group" className="choices small" aria-label="Package manager">
        {['npm install', 'pnpm add', 'yarn add', 'bun add'].map(c =>
          <button type="button" key={c} onClick={() => setCommand(c)} aria-pressed={command === c}>{c.split(' ')[0]}</button>)}
      </div>
      <Code label="Terminal" text={`${command} ${renderer ? packageName : editorPackages}`} />
      {target === 'React' ? <p>The React wrapper uses the React 19 and React DOM 19 already in your app. Continue with <a href="#docs/react">React</a> or <a href="#docs/next">Next.js</a>.</p>
        : <p>Continue with {renderer ? <a href="#docs/renderer">Rendering content</a> : <a href="#docs/vanilla">Vanilla JavaScript</a>}.</p>}
      <h2>Requirements</h2>
      <ul>
        <li>Use ESM. On a server, run Node.js 20.9 or later.</li>
        <li>Already using TipTap? Match every <code>@tiptap/*</code> package to the same patch within <code>^3.35.1</code>. Check the version of <code>@tiptap/pm</code> if installation fails.</li>
        <li>Import <code>@theranzanydv/rte-kit/styles.css</code> once for the editor and styled content.</li>
      </ul>
      <p>The browser target starts at Chrome and Edge 123, Firefox 125, Safari 17.5 and iOS Safari 18.3. Image compression has been verified in Chromium.</p>
    </>
  );
}

function ReactGuide() {
  return <>
    <p>Use <code>RichTextEditor</code> for a controlled field. Store the document it emits and pass that same value back. This example displays a read-only copy below the field.</p>
    <Code label="Body.tsx" text={`import { useState } from 'react';
import { presets, type RteNode } from '@theranzanydv/rte-kit';
import { RichTextEditor } from '@theranzanydv/rte-kit/react';
import { RichText } from '@theranzanydv/rte-kit/renderer/react';
import '@theranzanydv/rte-kit/styles.css';

export function Body() {
  const [doc, setDoc] = useState<RteNode>({
    type: 'doc', content: [{ type: 'paragraph' }],
  });

  return <>
    <RichTextEditor
      preset={presets.article}
      format="json"
      attributes={{ 'aria-label': 'Article body' }}
      value={doc}
      onChange={setDoc}
    />
    <div data-rte-content>
      <RichText preset={presets.article} content={doc} />
    </div>
  </>;
}`} />
    <h2>Editing an existing record</h2>
    <p>Keep the document in local state and debounce the save request. Passing stale data back to <code>value</code> replaces the current edit. Give the component a new React key when the user opens a different record.</p>
    <h2>Using the hook</h2>
    <p><code>useRichTextEditor(options)</code> returns <code>ref</code>, <code>instance</code> and <code>pending</code>. Attach the ref to an empty div. Check <code>instance?.isEmpty()</code> and block submission while uploads are pending. See the <a href="#examples">live form example</a>.</p>
    <p>For form libraries, pass a ref through <code>instanceRef</code> to access <code>focus()</code>. Use <code>attributes</code> to pass a label and validation state to the editable textbox.</p>
  </>;
}

function Vanilla() {
  return <>
    <p>Give the editor an empty element in a page built with an ESM bundler. The instance owns its toolbar, menus and editable content.</p>
    <Code label="index.html" text={`<div id="editor"></div>
<script type="module" src="/src/main.js"></script>`} />
    <Code label="src/main.js" text={`import { createEditor, presets } from '@theranzanydv/rte-kit';
import '@theranzanydv/rte-kit/styles.css';

const editor = createEditor({
  element: document.querySelector('#editor'),
  preset: presets.article,
  format: 'json',
  value: '<p>My first draft</p>',
  attributes: { 'aria-label': 'Draft' },
  onChange(doc) {
    console.log(JSON.stringify(doc));
  },
});

editor.focus('end');`} />
    <h2>Managing the lifecycle</h2>
    <p>Read the draft with <code>editor.getValue()</code>. Use <code>editor.setValue(doc)</code> to replace it without firing a change event. After a successful save, call <code>editor.clearHistory()</code> if undo must stop at the saved version.</p>
    <p>Call <code>editor.destroy()</code> when removing the editor from your app. This also abandons pending uploads.</p>
    <a href={repo + '/tree/main/examples/vanilla'}>Open the vanilla example on GitHub <ArrowUpRight size={15} /></a>
  </>;
}

function NextGuide() {
  return <>
    <p>Keep authoring in a client component and render stored JSON in a server component. Import the stylesheet once in your root layout.</p>
    <Code label="app/editor.tsx" text={`'use client';

import { useState } from 'react';
import { RichTextEditor } from '@theranzanydv/rte-kit/react';
import { presets, type RteNode } from '@theranzanydv/rte-kit';

export function Editor({ initial }: { initial: RteNode }) {
  const [doc, setDoc] = useState(initial);
  return <RichTextEditor
    format="json" preset={presets.article}
    value={doc} onChange={setDoc}
    attributes={{ 'aria-label': 'Article' }}
  />;
}`} />
    <p>Import the preset inside the client module. Passing a new preset object on every server refresh can rebuild the editor and discard undo history.</p>
    <Code label="app/article.tsx" text={`import { RichText } from '@theranzanydv/rte-kit/renderer/react';
import { presets, type RteNode } from '@theranzanydv/rte-kit/renderer';

export function Article({ doc }: { doc: RteNode }) {
  return <article data-rte-content>
    <RichText content={doc} preset={presets.article} />
  </article>;
}`} />
    <p>The reading page imports both the types and preset from the renderer entry. Importing the package root pulls the editor peers into module resolution.</p>
  </>;
}

function Presets() {
  return <>
    <p>A preset describes the nodes, marks and link rules allowed in a document. Pass the same preset to the editor and the renderer.</p>
    <dl>
      <dt>article</dt><dd>Headings 2–6, lists, quotes, links, inline code, images, rules and top-level tables.</dd>
      <dt>full</dt><dd>The same rich formatting and images as Article, without tables.</dd>
      <dt>post</dt><dd>Headings 2–3, quotes, lists and HTTPS links that open in a new tab. No images.</dd>
      <dt>legal</dt><dd>Paragraphs, basic emphasis, lists and links. No headings or images.</dd>
    </dl>
    <h2>Change the allowed content</h2>
    <Code label="preset.ts" text={`import { presets, type Preset } from '@theranzanydv/rte-kit';

export const notes: Preset = {
  ...presets.post,
  name: 'notes',
  nodes: {
    ...presets.post.nodes,
    heading: { levels: [2] },
  },
};`} />
    <h2>Choose the controls</h2>
    <p>The toolbar accepts a list of controls, a function of the defaults and preset, or <code>false</code>. A vertical bar separates groups. Unsupported items disappear automatically.</p>
    <Code label="Editor options" text={`toolbar: ['block', '|', 'bold', 'italic', 'link', '|', 'undo', 'redo'],
bubbleMenu: ['bold', 'italic', 'link'],`} />
    <p>Hiding controls only changes the interface. Remove a mark from the preset to restrict what the document can contain. In React, change the component key to apply new toolbar or menu definitions.</p>
    <p>Use Tab to reach the toolbar, then the arrow keys to choose a control. Alt+F10 moves focus to an open contextual menu. Escape dismisses the innermost popup first.</p>
  </>;
}

function Theming() {
  return <>
    <p>Import the package stylesheet and set CSS variables on the editor root. In React, give <code>RichTextEditor</code> a <code>className</code>. With vanilla JavaScript, add the class to the mount element.</p>
    <Code label="editor.css" text={`.notes-editor {
  --rte-radius: 12px;
  --rte-control-size: 2.25rem;
  --rte-ring: light-dark(#6644df, #b8aaff);
  --rte-link-fg: var(--rte-ring);
  --rte-content-min-h: 18rem;
}

.notes-editor [data-rte-content] {
  font: 1.1rem/1.7 Georgia, serif;
}

.dark .notes-editor {
  color-scheme: dark;
}`} />
    <h2>Matching light and dark themes</h2>
    <p>By default, the editor follows the host color scheme. Set it in a stylesheet rule so production builds that transform <code>light-dark()</code> can switch the generated colors too.</p>
    <p>Package styles have zero selector specificity. Scope global button and input styles to your own controls. Wrap read-only output in an element with <code>data-rte-content</code> to apply the same typography.</p>
    <h2>Labels and icons</h2>
    <Code label="React props" text={`labels={{ bold: 'Negrita', italic: 'Cursiva' }}
icons={{ bold: <strong>B</strong> }}`} />
    <p>The React component accepts React nodes. The hook and vanilla editor take an SVG element, a factory or a trusted SVG string. Keep document data out of icon strings.</p>
    <a href={repo + '#theming'}>See every CSS token <ArrowUpRight size={15} /></a>
  </>;
}

function Uploads() {
  return <>
    <p>Article and Full can accept image files from the picker, clipboard and drag-and-drop. Supply an adapter that returns the stored source.</p>
    <Code label="upload.ts" text={`import { multipartPost, type UploadOptions } from '@theranzanydv/rte-kit/upload';
import { compressImage } from '@theranzanydv/rte-kit/compress';

export const upload: UploadOptions = {
  adapter: multipartPost({
    url: '/api/upload',
    parse(body) {
      if (!body || typeof body !== 'object' ||
          !('url' in body) || typeof body.url !== 'string') {
        throw new Error('Expected an image URL');
      }
      return { src: body.url };
    },
  }),
  async transform(file, { signal }) {
    const image = await compressImage(file, { signal, maxWidth: 1600 });
    return image.file;
  },
};`} />
    <p>Pass <code>upload</code> to your editor. The endpoint receives a multipart POST with a <code>file</code> field and should return JSON like <code>{'{"url":"/media/river.webp"}'}</code>. Validate the file on your server. With storage keys, supply <code>resolveSrc</code> to the editor and renderer.</p>
    <h2>Handling slow requests</h2>
    <p>Disable submit while <code>instance.uploads.pending</code> is positive. Subscribe with <code>instance.uploads.subscribe(fn)</code> and call the returned function on cleanup. Add a <code>discard</code> callback for uploads that finished without being inserted.</p>
    <h2>What the playground does</h2>
    <p>The playground compresses supported files locally and opts into data URLs. It keeps image bytes in the draft for this session. Your app can keep documents smaller by storing a URL or key instead.</p>
    <a href={repo + '/tree/main/examples/react'}>See the multipart server example <ArrowUpRight size={15} /></a>
  </>;
}

function Rendering() {
  return <>
    <p>Choose <code>format="json"</code> when editing. The renderer converts that document to HTML without an editor, TipTap or a DOM.</p>
    <Code label="render.ts" text={`import {
  prepare, presets, renderToHtml, type RteNode,
} from '@theranzanydv/rte-kit/renderer';

export function render(doc: RteNode) {
  const preset = presets.article;
  const page = prepare(doc, { preset, headingIds: true });
  return {
    html: renderToHtml(page, { preset }),
    outline: page.outline,
  };
}`} />
    <p>Use <code>prepare</code> once to keep headings and outline links in sync. For HTML alone, pass your stored document directly to <code>renderToHtml</code>. Only pass a prepared object you created yourself.</p>
    <h2>Starting with HTML</h2>
    <Code label="In a browser" text={`import { htmlToJson } from '@theranzanydv/rte-kit/html';
import { presets, renderToHtml } from '@theranzanydv/rte-kit/renderer';

const preset = presets.article;
const doc = htmlToJson('<h2>Notes</h2><p>Hello</p>', preset);
const html = renderToHtml(doc, { preset });`} />
    <p>Importing HTML requires TipTap peers and a DOM. On a server, pass a window with script execution and file loading disabled, then close it after parsing. See the <a href={repo + '#converting-html-on-a-server'}>server conversion recipe</a>.</p>
    <p>Conversion alone does not validate links. The editor and renderer apply the URL policy. In React, use <code>RichText</code> to render elements directly.</p>
  </>;
}

function Reference() {
  return <>
    <p>Public entry points for the editor, rendering and file handling. Paths below are relative to <code>@theranzanydv/rte-kit</code>.</p>
    <dl>
      <dt>Package root</dt><dd><code>createEditor(options)</code> returns an editor instance. <code>toExtensions(preset)</code> builds the schema extensions for an existing TipTap setup.</dd>
      <dt>/react</dt><dd><code>RichTextEditor</code> and <code>useRichTextEditor</code> for React 19 clients.</dd>
      <dt>/renderer</dt><dd><code>prepare</code>, <code>renderToHtml</code>, presets and document types. No DOM required.</dd>
      <dt>/renderer/react</dt><dd><code>RichText</code> accepts a document or prepared content, a preset and optional host components for links, images, headings and tables.</dd>
      <dt>/html</dt><dd><code>htmlToJson(html, preset, options?)</code> parses HTML into a document.</dd>
      <dt>/upload</dt><dd><code>multipartPost(options)</code> returns an upload adapter.</dd>
      <dt>/compress</dt><dd><code>compressImage(file, options?)</code> resolves to the file, dimensions and compression status.</dd>
      <dt>/styles.css</dt><dd>Editor and content styles. Import once in the host app.</dd>
    </dl>
    <h2>Editor options</h2>
    <dl>
      <dt>element · preset</dt><dd>Mount element and content rules. React supplies the element.</dd>
      <dt>format · value · onChange</dt><dd>HTML is the default output. Choose JSON to use the renderer. The callback receives the value and instance.</dd>
      <dt>editable · placeholder · attributes</dt><dd>Update the field state and accessible name without replacing content.</dd>
      <dt>toolbar · bubbleMenu · imageMenu · tableMenu · fullscreen</dt><dd>Configure controls at creation. Pass false to disable each one.</dd>
      <dt>upload · resolveSrc · onFiles</dt><dd>Handle image files, map stored keys to display URLs, or claim a paste or drop by returning true.</dd>
      <dt>notify · onBlur · onModEnter</dt><dd>Handle editor notices, focus leaving the entire editor and Ctrl or Cmd + Enter.</dd>
      <dt>icons · labels · extensions</dt><dd>Override control artwork and names. Register extra TipTap extensions at creation.</dd>
    </dl>
    <h2>Instance methods</h2>
    <dl>
      <dt>getValue() · setValue(value)</dt><dd>Read or replace a document. An external replacement skips change events and undo history.</dd>
      <dt>setEditable(boolean) · setOptions(patch)</dt><dd>Change editability or update live callbacks, labels, icons, placeholder, attributes and uploads.</dd>
      <dt>focus(position?) · isEmpty() · clearHistory()</dt><dd>Focus at the start or end, validate content, or clear undo and redo.</dd>
      <dt>uploads · on(event, handler)</dt><dd>Read pending uploads or abort them all. Listen for <code>uploadInserted</code> and <code>uploadAbandoned</code>.</dd>
      <dt>destroy()</dt><dd>Release an editor you mounted with <code>createEditor</code>.</dd>
    </dl>
    <a href={repo + '/tree/main/src'}>Browse source and public types <ArrowUpRight size={15} /></a>
  </>;
}

const articles = {
  docs: Installation,
  'docs/react': ReactGuide,
  'docs/vanilla': Vanilla,
  'docs/next': NextGuide,
  'docs/presets': Presets,
  'docs/theming': Theming,
  'docs/uploads': Uploads,
  'docs/renderer': Rendering,
  'docs/api': Reference,
};

export default function Docs({ page }: { page: Topic }) {
  const index = topics.indexOf(page);
  const Article = articles[page];
  const previous = topics[index - 1];
  const next = topics[index + 1];
  return (
    <div className="documentation">
      <nav className="doc-menu" aria-label="Documentation">
        {topics.map(topic => <div key={topic}>
          {topic === 'docs' && <h2>Getting started</h2>}
          {topic === 'docs/presets' && <h2>Guides</h2>}
          {topic === 'docs/api' && <h2>Reference</h2>}
          <a href={`#${topic}`} aria-current={topic === page ? 'page' : undefined}>{guides[topic]}</a>
        </div>)}
      </nav>
      <article className="guide">
        <h1>{guides[page]}</h1>
        <Article />
        <nav aria-label="Adjacent guides" className="pager">
          {previous && <a href={`#${previous}`}><ArrowLeft size={16} />{guides[previous]}</a>}
          {next && <a href={`#${next}`}>{guides[next]}<ArrowRight size={16} /></a>}
        </nav>
      </article>
    </div>
  );
}
