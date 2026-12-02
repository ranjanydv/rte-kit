import { presets, type RteNode } from '@theranzanydv/rte-kit';
import { htmlToJson } from '@theranzanydv/rte-kit/html';

export type SampleId = 'welcome' | 'notes' | 'terms';

export const SAMPLES: Record<SampleId, { title: string; html: string }> = {
  welcome: {
    title: 'Welcome',
    html:
      '<h2>Try the editor</h2>' +
      '<p>Select some text to get the <strong>bubble menu</strong>, or use the toolbar. Paste or drop an image, or use the image button. Use the link button to add a <a href="https://example.com/">link</a>.</p>' +
      '<h3>What is in the preset</h3>' +
      '<ul><li><p>Bold, <em>italic</em>, <u>underline</u>, <s>strikethrough</s> and <code>code</code></p></li><li><p>Lists, block quotes and rules</p></li><li><p>Images, and tables at the top level</p></li></ul>' +
      '<blockquote><p>Content is checked at load, paste, every command, upload and render.</p></blockquote>' +
      '<hr>' +
      '<p>Switch the preset in the settings to see what each one allows.</p>',
  },
  notes: {
    title: 'Release notes',
    html:
      '<h2>Release notes</h2>' +
      '<p>A table sits at the top level of the document. Click a cell for the table menu.</p>' +
      '<table><tbody>' +
      '<tr><th><p>Version</p></th><th><p>Change</p></th><th><p>Size</p></th></tr>' +
      '<tr><td><p>0.1.0</p></td><td><p>First release</p></td><td><p>12</p></td></tr>' +
      '<tr><td><p>0.1.1</p></td><td><p>First release published from CI</p></td><td><p>12</p></td></tr>' +
      '</tbody></table>' +
      '<p></p>',
  },
  terms: {
    title: 'Terms',
    html:
      '<h2>Terms of use</h2>' +
      '<ol><li><p>You keep the rights to what you write.</p></li><li><p>We may remove content that breaks the law.</p></li><li><p>These terms can change. We will say so on this page.</p></li></ol>' +
      '<p>Questions? Write to <a href="mailto:hello@example.com">hello@example.com</a>.</p>',
  },
};

// Stored content is JSON. This turns the sample HTML into it once, with the same rules the editor uses.
export const sampleDoc = (id: SampleId): RteNode => htmlToJson(SAMPLES[id].html, presets.article);
