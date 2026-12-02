import { useMemo, useState } from 'react';
import type { Preset, RteNode } from '@theranzanydv/rte-kit';
import { prepare, renderToHtml } from '@theranzanydv/rte-kit/renderer';
import { RichText } from '@theranzanydv/rte-kit/renderer/react';
import { resolveMedia } from './upload';

type View = 'preview' | 'outline' | 'html' | 'json';
const VIEWS: readonly (readonly [View, string])[] = [['preview', 'Preview'], ['outline', 'Outline'], ['html', 'HTML'], ['json', 'JSON']];

// Long strings (a base64 image) would bury the rest of the document.
const shorten = (_: string, v: unknown) => (typeof v === 'string' && v.length > 120 ? `${v.slice(0, 48)}… (${v.length} characters)` : v);

/** The stored JSON through the renderer, with no editor involved. */
export function OutputPane({ doc, preset }: { doc: RteNode; preset: Preset }) {
  const [view, setView] = useState<View>('preview');
  // One pass gives the body and the table of contents the same heading ids.
  const result = useMemo(() => {
    try {
      const prepared = prepare(doc, { preset, headingIds: true });
      return { prepared, html: renderToHtml(prepared, { preset, resolveSrc: resolveMedia }) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }, [doc, preset]);

  return (
    <section className="output" aria-label="Renderer output">
      <div className="tabs" role="group" aria-label="Output view">
        {VIEWS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>
        ))}
      </div>
      {'error' in result ? (
        <p role="alert" className="error">{result.error}</p>
      ) : view === 'preview' ? (
        // data-rte-content gives <RichText> output the editor's content styles.
        <div className="preview" data-rte-content>
          <RichText
            content={result.prepared}
            preset={preset}
            resolveSrc={resolveMedia}
            components={{
              // Host components stand in for a router link or an image component.
              a: ({ href, target, rel, title, children }) => (
                <a href={href} target={target} rel={rel} title={title}>
                  {children}
                  {target === '_blank' && <span aria-hidden="true" className="ext">↗</span>}
                </a>
              ),
              img: ({ src, alt, title, width, height, loading, decoding }) => (
                <figure>
                  <img src={src} alt={alt} title={title} width={width} height={height} loading={loading} decoding={decoding} />
                  {alt && <figcaption>{alt}</figcaption>}
                </figure>
              ),
            }}
          />
        </div>
      ) : view === 'outline' ? (
        result.prepared.outline.length ? (
          <nav aria-label="Outline" className="outline">
            <ol>
              {result.prepared.outline.map((entry) => (
                <li key={entry.id} data-level={entry.level}>
                  <a href={`#${entry.id}`}>{entry.text}</a>
                </li>
              ))}
            </ol>
          </nav>
        ) : (
          <p className="note">No headings yet. <code>prepare()</code> collects them, with ids, for a table of contents.</p>
        )
      ) : view === 'html' ? (
        <pre className="code" tabIndex={0}>{result.html}</pre>
      ) : (
        <pre className="code" tabIndex={0}>{JSON.stringify(doc, shorten, 2)}</pre>
      )}
    </section>
  );
}
