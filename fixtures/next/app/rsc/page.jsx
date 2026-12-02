import { RichText } from '@theranzanydv/rte-kit/renderer/react';
import { prepare, presets } from '@theranzanydv/rte-kit/renderer';
import { hostComponents } from '../../components/host-components.jsx';
import { serverDoc } from '../../lib/docs.js';

export default function Page() {
  const content = prepare(serverDoc(), { preset: presets.article, headingIds: true });
  return (
    <main data-page="rsc">
      <RichText content={content} preset={presets.article} components={hostComponents} isNumericCell={(t) => /^[\d,.]+$/.test(t)} />
    </main>
  );
}
