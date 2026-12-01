import { renderToHtml, presets, type RteNode } from '@theranzanydv/rte-kit/renderer';

export const html: string = renderToHtml({ type: 'doc' } satisfies RteNode, { preset: presets.full });
