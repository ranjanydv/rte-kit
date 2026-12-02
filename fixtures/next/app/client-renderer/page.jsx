'use client';

import Link from 'next/link';
import { RichText } from '@theranzanydv/rte-kit/renderer/react';
import { presets } from '@theranzanydv/rte-kit/renderer';
import { clientDoc } from '../../lib/docs.js';

// Functions do not cross the RSC boundary, so the callbacks and components are built here.
const isNumericCell = (t) => /^[\d,.]+$/.test(t);
const components = { a: ({ href, children }) => <Link href={href} data-host="client-link">{children}</Link> };

export default function Page() {
  return (
    <main data-page="client-renderer">
      <RichText content={clientDoc()} preset={presets.article} components={components} isNumericCell={isNumericCell} headingIds />
    </main>
  );
}
