import { useEffect, useState } from 'react';
import { ConvertDemo } from './ConvertDemo';
import { FormDemo } from './FormDemo';
import { Playground } from './Playground';
import { ToastProvider } from './toast';

type Page = 'editor' | 'form' | 'convert';
type Scheme = 'system' | 'light' | 'dark';
const PAGES: readonly (readonly [Page, string])[] = [['editor', 'Editor and renderer'], ['form', 'Form'], ['convert', 'Convert and render']];

export function App() {
  const [page, setPage] = useState<Page>('editor');
  const [scheme, setScheme] = useState<Scheme>('system');

  // The editor follows the page's color-scheme, so this one attribute (see app.css) switches both.
  useEffect(() => {
    if (scheme === 'system') document.documentElement.removeAttribute('data-scheme');
    else document.documentElement.dataset.scheme = scheme;
  }, [scheme]);

  return (
    <ToastProvider>
      <header className="top">
        <h1>rte-kit <span>React demo</span></h1>
        <nav aria-label="Demos">
          {PAGES.map(([id, label]) => (
            <button key={id} type="button" aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}>{label}</button>
          ))}
        </nav>
        <label className="scheme">
          <span>Page theme</span>
          <select value={scheme} onChange={(e) => setScheme(e.target.value as Scheme)}>
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
      </header>
      <main>
        {/* Every page stays mounted, so switching keeps its editor and state. */}
        <div hidden={page !== 'editor'}><Playground /></div>
        <div hidden={page !== 'form'}><FormDemo /></div>
        <div hidden={page !== 'convert'}><ConvertDemo /></div>
      </main>
    </ToastProvider>
  );
}
