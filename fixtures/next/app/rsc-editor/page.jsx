import { RichTextEditor } from '@theranzanydv/rte-kit/react';
import { presets } from '@theranzanydv/rte-kit/renderer';

// Compile check for the 'use client' directive on /react. Not the pattern to copy: a preset passed from a server page is a new
// object on every refresh and rebuilds the editor, so a real page imports presets inside its client module.
export default function Page() {
  return (
    <main data-page="rsc-editor">
      <RichTextEditor preset={presets.article} value="<p>x</p>" attributes={{ 'aria-label': 'Server-rendered editor' }} />
    </main>
  );
}
