import Link from 'next/link';
import { SafeImage } from './safe-image.jsx';

const Heading = ({ level, id, children }) => {
  const Tag = `h${level}`;
  return (
    <Tag id={id} data-host="heading">
      {children}
    </Tag>
  );
};

const Table = ({ label, children }) => (
  <section aria-label={label} data-host="table" tabIndex={0}>
    <table>
      <tbody>{children}</tbody>
    </table>
  </section>
);

// Server components: they pass to <RichText> as `components` without crossing a client boundary.
export const hostComponents = { a: Link, img: SafeImage, heading: Heading, table: Table };
