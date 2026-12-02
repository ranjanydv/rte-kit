import type { IconInput, IconKey } from '@theranzanydv/rte-kit';
import type { ReactNode } from 'react';

const SVG = 'http://www.w3.org/2000/svg';

// A function returning an Element works under Trusted Types, where a string icon would be parsed from markup.
const underline: IconInput = () => {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  svg.append(path);
  return svg;
};

// An icon takes a string of SVG, an Element, a function that returns one, or (in the component) a React node.
export const CUSTOM_ICONS: Partial<Record<IconKey, IconInput | ReactNode>> = {
  bold: <span style={{ fontWeight: 900, fontSize: 15 }}>B</span>,
  italic:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16"><path d="M10 4h8M6 20h8M14 4 10 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  underline,
};
