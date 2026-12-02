import Link from 'next/link';

export default function Index() {
  return (
    <main>
      <h1>RTE Next fixture</h1>
      <ul>
        {['/rsc', '/rsc-editor', '/client-renderer', '/editor'].map((href) => (
          <li key={href}>
            <Link href={href}>{href}</Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
