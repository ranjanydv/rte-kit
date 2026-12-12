import { useState } from 'react';
import { presets, type RteNode } from '@theranzanydv/rte-kit';
import { RichTextEditor } from '@theranzanydv/rte-kit/react';
import { htmlToJson } from '@theranzanydv/rte-kit/html';
import { prepare } from '@theranzanydv/rte-kit/renderer';
import '@theranzanydv/rte-kit/styles.css';

const preset = presets.article;
const draft = '<h2>Field guide</h2><h3>Getting there</h3><h3>Where to stay</h3>';

export default function Outline() {
  const [doc, setDoc] = useState<RteNode>(() => htmlToJson(draft, preset));
  const { outline } = prepare(doc, { preset, headingIds: true });
  return (
    <>
      <RichTextEditor
        attributes={{ 'aria-label': 'Guide' }}
        preset={preset} format="json"
        value={doc} onChange={setDoc}
        toolbar={['block', '|', 'bold', 'italic', '|', 'undo', 'redo']}
      />
      <h3>Document outline</h3>
      {outline.length ? <ol>
        {outline.map(entry =>
          <li key={entry.id}>
            {entry.text} <code>#{entry.id}</code>
          </li>
        )}
      </ol> : <p>Add a heading to see its anchor.</p>}
    </>
  );
}
