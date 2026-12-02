import { useId, useRef, useState, type FormEvent } from 'react';
import { hasVisibleText, presets, visibleTextLength, type RteNode } from '@theranzanydv/rte-kit';
import { htmlToJson } from '@theranzanydv/rte-kit/html';
import { RichText } from '@theranzanydv/rte-kit/renderer/react';
import { useRichTextEditor } from '@theranzanydv/rte-kit/react';
import { useNotify } from './toast';

const LIMIT = 280;

interface Post { id: number; title: string; html: string; json: RteNode; files: File[] }

const kb = (n: number) => `${Math.max(1, Math.round(n / 1024))} KB`;

/** A form that owns an HTML value: validation, a counter, attachments through onFiles and Mod+Enter to submit. */
export function FormDemo() {
  const ids = { title: useId(), body: useId(), help: useId(), error: useId() };
  const notify = useNotify();
  const titleRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [touched, setTouched] = useState(false);
  const [posts, setPosts] = useState<Post[]>([]);
  const nextId = useRef(1);

  const length = visibleTextLength(body);
  const error = !hasVisibleText(body) ? 'Write something before posting.' : length > LIMIT ? `Keep it under ${LIMIT} characters.` : null;
  const shown = touched ? error : null;

  const { ref, instance, pending } = useRichTextEditor({
    preset: presets.post,
    value: body,
    onChange: setBody,
    onBlur: () => setTouched(true),
    // The post preset takes no images, so files go to the host. Returning true claims them.
    onFiles: (dropped) => {
      setFiles((all) => [...all, ...dropped]);
      return true;
    },
    onModEnter: () => submit(),
    notify,
    placeholder: 'What is on your mind?',
    // A <label for> cannot name a contenteditable element, so the textbox is named and flagged with ARIA.
    attributes: {
      'aria-labelledby': `${ids.body}-label`,
      'aria-describedby': `${ids.help}${shown ? ` ${ids.error}` : ''}`,
      'aria-invalid': String(!!shown),
    },
  });

  function submit() {
    setTouched(true);
    if (!title.trim()) return void titleRef.current?.focus();
    if (error) return void instance?.focus();
    if (pending > 0) return;
    // The stored HTML must be converted to JSON before the renderer can read it.
    const json = htmlToJson(body, presets.post);
    setPosts((all) => [{ id: nextId.current++, title: title.trim(), html: body, json, files }, ...all]);
    setTitle('');
    setBody('');
    setFiles([]);
    setTouched(false);
    instance?.clearHistory();
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit();
  };

  return (
    <div className="form-demo">
      <form onSubmit={onSubmit} noValidate>
        <h2>New post</h2>
        <p className="note">
          <code>useRichTextEditor</code> with the <code>post</code> preset and <code>format: 'html'</code>. Press <kbd>Ctrl</kbd>/<kbd>Cmd</kbd> + <kbd>Enter</kbd> in the editor to post. Drop a file on it to attach it: <code>onFiles</code> claims it.
        </p>
        <label className="field" htmlFor={ids.title}>
          <span>Title</span>
          <input id={ids.title} ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)} aria-required="true" />
        </label>
        <div className="field">
          <span id={`${ids.body}-label`}>Body</span>
          <div ref={ref} className="demo-editor" />
          <small id={ids.help} className={length > LIMIT ? 'over' : undefined}>{length} of {LIMIT} characters</small>
          {shown && <small id={ids.error} role="alert" className="error">{shown}</small>}
        </div>
        {files.length > 0 && (
          <ul className="chips" aria-label="Attachments">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`}>
                {f.name} <small>{kb(f.size)}</small>
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}>×</button>
              </li>
            ))}
          </ul>
        )}
        <div className="actions">
          <button type="submit" className="primary" disabled={pending > 0}>Post</button>
          {pending > 0 && <span className="note">Waiting for {pending} upload{pending === 1 ? '' : 's'}…</span>}
        </div>
      </form>

      <section aria-label="Posts">
        <h2>Posts</h2>
        {posts.length === 0 && <p className="note">Posts you submit are stored as HTML, converted with <code>htmlToJson</code> and shown with <code>&lt;RichText&gt;</code>.</p>}
        {posts.map((post) => (
          <article key={post.id} className="post">
            <h3>{post.title}</h3>
            <div data-rte-content>
              <RichText content={post.json} preset={presets.post} />
            </div>
            {post.files.length > 0 && <p className="note">Attachments: {post.files.map((f) => f.name).join(', ')}</p>}
            <details>
              <summary>Stored HTML</summary>
              <pre className="code" tabIndex={0}>{post.html}</pre>
            </details>
          </article>
        ))}
      </section>
    </div>
  );
}
