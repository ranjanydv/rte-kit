import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, ArrowUpRight, Moon, Sun } from 'lucide-react';
import { version } from '@theranzanydv/rte-kit/package.json';
import { npm, repo } from './ui';
import { pages, type Page } from './pages';
import '@fontsource-variable/geist';
import '@fontsource-variable/newsreader';
import '@theranzanydv/rte-kit/styles.css';
import './site.css';

const Playground = lazy(() => import('./Playground'));
const Docs = lazy(() => import('./Docs'));
const Examples = lazy(() => import('./Examples'));

function route(): Page {
  const name = location.hash.slice(1);
  return Object.hasOwn(pages, name) ? name as Page : 'playground';
}

function ThemeButton() {
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);
  return (
    <button type="button" className="icon-button" aria-label={`Switch to ${dark ? 'light' : 'dark'} mode`}
      onClick={() => setDark(!dark)}>{dark ? <Sun size={19} /> : <Moon size={19} />}</button>
  );
}

function Header({ page }: { page: Page }) {
  const section = page.startsWith('docs') ? 'docs' : page;
  return (
    <header className="masthead">
      <div className="wrap nav-wrap">
        <div className="brand">
          <a className="wordmark" href="#playground"><img src="./rte.svg" width="34" height="34" alt="" />rte-kit</a>
          <a className="version" href={npm}>v{version}</a>
        </div>
        <nav aria-label="Main">
          {(['playground', 'docs', 'examples'] as const).map(key =>
            <a key={key} href={`#${key}`} aria-current={key === section ? 'page' : undefined}>
              {key === 'docs' ? 'Documentation' : pages[key]}
            </a>
          )}
        </nav>
        <div className="nav-actions">
          <a className="icon-button" href={repo} aria-label="GitHub repository" title="GitHub repository">
            <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="currentColor">
              <path d="M12 .5a11.8 11.8 0 0 0-3.73 23c.59.11.8-.26.8-.57v-2.2c-3.29.72-3.98-1.38-3.98-1.38-.54-1.37-1.31-1.73-1.31-1.73-1.07-.73.08-.72.08-.72 1.19.09 1.81 1.22 1.81 1.22 1.05 1.81 2.76 1.28 3.43.98.1-.76.41-1.28.75-1.57-2.62-.3-5.38-1.31-5.38-5.83 0-1.29.46-2.34 1.22-3.17-.12-.3-.53-1.5.12-3.12 0 0 1-.32 3.25 1.21a11.2 11.2 0 0 1 5.93 0c2.25-1.53 3.24-1.21 3.24-1.21.65 1.62.24 2.82.12 3.12.77.83 1.22 1.88 1.22 3.17 0 4.54-2.76 5.53-5.39 5.82.43.37.8 1.09.8 2.2v3.21c0 .31.21.69.81.57A11.8 11.8 0 0 0 12 .5Z"/>
            </svg>
          </a>
          <ThemeButton />
          <a className="primary" href="#docs">Get started <ArrowRight size={16} /></a>
        </div>
      </div>
    </header>
  );
}

function App() {
  const [page, setPage] = useState(route);
  const [visited, setVisited] = useState(page === 'playground');
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    const navigate = () => {
      const next = route();
      setPage(next);
      if (next === 'playground') setVisited(true);
      main.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => { document.title = `${pages[page]} · rte-kit`; }, [page]);

  return (
    <>
      <a className="skip" href="#main" onClick={e => { e.preventDefault(); main.current?.focus(); }}>Skip to content</a>
      <Header page={page} />
      <main ref={main} tabIndex={-1} className="wrap" id="main">
        {visited && <div hidden={page !== 'playground'}>
          <Suspense fallback={<p>Loading the editor…</p>}><Playground /></Suspense>
        </div>}
        <Suspense fallback={<p>Loading…</p>}>
          {page === 'examples' ? <Examples /> : page !== 'playground' && <Docs page={page} />}
        </Suspense>
      </main>
      <footer className="wrap">
        <span>rte-kit <span className="dot">·</span> MIT license</span>
        <a href={npm}>npm <ArrowUpRight size={14} /></a>
        <a href={repo}>GitHub <ArrowUpRight size={14} /></a>
        <a href={repo + '/issues'}>Report an issue <ArrowUpRight size={14} /></a>
      </footer>
    </>
  );
}

createRoot(document.getElementById('app')!).render(<App />);
