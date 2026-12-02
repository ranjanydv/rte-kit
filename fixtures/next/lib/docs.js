export const OUTSIDE_SRC = 'https://images.example.org/chart.png';
// The allowed host is the script's local server; the port reaches the build and the server through the environment.
export const allowedSrc = () => `http://127.0.0.1:${process.env.FIXTURE_IMG_PORT}/img/a.png`;

const text = (s, marks) => ({ type: 'text', text: s, ...(marks ? { marks } : {}) });
const p = (...c) => ({ type: 'paragraph', content: c });
const cell = (type, s) => ({ type, content: [p(text(s))] });

const image = (src, alt, title) => ({ type: 'image', attrs: { src, alt, title, width: 64, height: 40 } });

// The server document: two images (allowed host and outside host), a link, a heading and a table with a numeric column.
export function serverDoc() {
  return {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [text('RSC article')] },
      p(text('Read the '), text('guide', [{ type: 'link', attrs: { href: '/editor' } }]), text(' next.')),
      image(allowedSrc(), 'Allowed host image', 'Allowed title'),
      image(OUTSIDE_SRC, 'Outside host chart', 'Outside title'),
      {
        type: 'table',
        content: [
          { type: 'tableRow', content: [cell('tableHeader', 'Item'), cell('tableHeader', 'Price')] },
          { type: 'tableRow', content: [cell('tableCell', 'Tea'), cell('tableCell', '1,200')] },
        ],
      },
    ],
  };
}

// The client document has no images: the page proves hydration and local callbacks, not the optimizer.
export function clientDoc() {
  return {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [text('Client article')] },
      p(text('Open the '), text('editor', [{ type: 'link', attrs: { href: '/editor' } }]), text(' page.')),
      {
        type: 'table',
        content: [
          { type: 'tableRow', content: [cell('tableHeader', 'Item'), cell('tableHeader', 'Price')] },
          { type: 'tableRow', content: [cell('tableCell', 'Tea'), cell('tableCell', '1,200')] },
        ],
      },
    ],
  };
}
