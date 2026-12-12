import adapter from './localUpload.ts?raw';
import { editorPackages } from './install';
import { colors, fonts, toolbar, type Settings } from './playgroundModel';
import { Code, Dialog } from './ui';

export function Setup({ settings: s, hasImages, close }: {
  settings: Settings;
  hasImages: boolean;
  close: () => void;
}) {
  const upload = s.images && hasImages;
  const react = `import { useState } from 'react';
import { presets, type RteNode } from '@theranzanydv/rte-kit';
import { RichTextEditor } from '@theranzanydv/rte-kit/react';
import '@theranzanydv/rte-kit/styles.css';
import './editor.css';${upload ? "\nimport { localUpload } from './localUpload';" : ''}

const base = presets.${s.preset};
const preset = ${upload ? '{ ...base, nodes: { ...base.nodes, image: { dataUrls: true } } }' : 'base'};

export function Editor() {
  const [doc, setDoc] = useState<RteNode>({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello, world!' }] }],
  });

  return (
    <RichTextEditor
      className="editor"
      preset={preset}
      format="json"
      value={doc}
      onChange={setDoc}
      attributes={{ 'aria-label': 'Body' }}
      editable={${!s.readOnly}}
      toolbar={${s.toolbar ? JSON.stringify(toolbar) : 'false'}}${s.bubble ? '' : '\n      bubbleMenu={false}'}${upload ? '\n      upload={localUpload}' : ''}
    />
  );
}`;
  const css = `.editor {
  --rte-ring: ${colors[s.accent]};
  --rte-link-fg: light-dark(var(--rte-ring), color-mix(in srgb, var(--rte-ring), white 48%));
  --rte-pressed-bg: var(--rte-ring);
  --rte-pressed-fg: white;
}

.editor [data-rte-content] {
  font-family: ${fonts[s.font]};
}`;
  return (
    <Dialog title="Your editor setup" close={close}>
      <p>Start with a React 19 project. This starter uses your preset, controls and colors with a fresh document.</p>
      <Code label="Terminal" text={`npm install ${editorPackages}`} />
      <Code label="Editor.tsx" text={react} />
      <Code label="editor.css" text={css} />
      {upload && <>
        <p>This demo embeds files in the document. For production, use the <a href="#docs/uploads" onClick={close}>upload guide</a> to store them on your server.</p>
        <Code label="localUpload.ts" text={adapter} />
      </>}
    </Dialog>
  );
}
