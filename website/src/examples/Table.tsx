import { presets } from '@theranzanydv/rte-kit';
import { RichTextEditor } from '@theranzanydv/rte-kit/react';
import '@theranzanydv/rte-kit/styles.css';

const plan = `<h2>Reading list</h2>
  <table>
    <tr><th>Book</th><th>Author</th></tr>
    <tr><td>Middlemarch</td><td>George Eliot</td></tr>
    <tr><td>Persuasion</td><td>Jane Austen</td></tr>
  </table><p></p>`;

export default function Table() {
  return (
    <RichTextEditor
      preset={presets.article}
      attributes={{ 'aria-label': 'Reading list' }}
      value={plan}
      toolbar={['bold', 'italic', 'link', '|', 'table', '|', 'undo', 'redo']}
    />
  );
}
