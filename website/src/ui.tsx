import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, X } from 'lucide-react';

export const repo = 'https://github.com/ranjanydv/rte-kit';
export const npm = 'https://www.npmjs.com/package/@theranzanydv/rte-kit';

export function CopyButton({ text, name, children }: { text: string; name: string; children?: ReactNode }) {
  const [status, setStatus] = useState('');
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('Copied');
    } catch {
      setStatus('Select the text to copy manually');
    }
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setStatus(''), 2400);
  }

  return (
    <button type="button" className={children ? 'command' : 'icon-button copy'} onClick={copy}
      aria-label={`Copy ${name}`} title={`Copy ${name}`}>
      {children}
      {status === 'Copied' ? <Check size={16} /> : <Copy size={16} />}
      <span className="feedback" role="status">{status}</span>
    </button>
  );
}

export function Code({ text, label, display = text }: { text: string; label: string; display?: string }) {
  return (
    <div className="code-block">
      <div className="code-title">
        {label}{display !== text && <span>Image data shortened. Copy includes the full value.</span>}
        <CopyButton name={label} text={text} />
      </div>
      <pre tabIndex={0} aria-label={label}><code>{display}</code></pre>
    </div>
  );
}

export function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const modal = ref.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="dialog-title" onClose={close}>
      <div className="dialog-heading">
        <h2 id="dialog-title">{title}</h2>
        <button type="button" className="icon-button" aria-label="Close" onClick={close}><X size={19} /></button>
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
