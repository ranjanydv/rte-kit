import { useState } from 'react';
import { presets, type RteNode } from '@theranzanydv/rte-kit';
import { useRichTextEditor } from '@theranzanydv/rte-kit/react';
import { RichText } from '@theranzanydv/rte-kit/renderer/react';
import '@theranzanydv/rte-kit/styles.css';

export default function Composer() {
  const [post, setPost] = useState<RteNode>();
  const [error, setError] = useState('');
  const { ref, instance, pending } = useRichTextEditor({
    preset: presets.post,
    format: 'json',
    placeholder: 'Write a short post…',
    attributes: { 'aria-label': 'Post', 'aria-invalid': String(!!error) },
    onChange: () => setError(''),
    onModEnter: submit,
  });

  function submit() {
    if (!instance || pending) return;
    if (instance.isEmpty()) {
      setError('Write something before submitting.');
      instance.focus();
      return;
    }
    setPost(instance.getValue());
    instance.setValue('');
    instance.clearHistory();
  }

  return (
    <form onSubmit={event => { event.preventDefault(); submit(); }}>
      <div ref={ref} />
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={pending > 0}>
        Submit locally
      </button>
      {post && <section data-rte-content aria-label="Submitted post">
        <RichText content={post} preset={presets.post} />
      </section>}
    </form>
  );
}
