import '@theranzanydv/rte-kit/styles.css';
import { renderToHtml, presets } from '@theranzanydv/rte-kit/renderer';

const doc = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'hello' }] },
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '1' }] }] }] }] },
  ],
};
document.getElementById('out').innerHTML = renderToHtml(doc, { preset: presets.article, classNames: { root: 'rte' } });
