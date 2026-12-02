// The package shows no toasts: this is the host's own toaster, fed by the editor's `notify` callback.
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Notify, NotifyCode } from '@theranzanydv/rte-kit';
import { MESSAGES_ES, type Lang } from './labels';

interface Toast { id: number; type: 'info' | 'success' | 'error'; message: string; code?: NotifyCode }
interface ToastApi { push(type: Toast['type'], message: string, code?: NotifyCode): void }

const Ctx = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const push = useCallback<ToastApi['push']>((type, message, code) => {
    const id = next.current++;
    setToasts((all) => [...all.slice(-3), { id, type, message, code }]);
    setTimeout(() => dismiss(id), 6000);
  }, [dismiss]);
  const api = useMemo(() => ({ push }), [push]);
  return (
    <Ctx value={api}>
      {children}
      {/* z-index sits above --rte-z-overlay (1000), so a toast still shows over a fullscreen editor. */}
      <div className="toasts" role="region" aria-label="Notifications" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast" data-type={t.type}>
            <span>
              {t.message}
              {t.code && <code>{t.code}</code>}
            </span>
            <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)}>×</button>
          </div>
        ))}
      </div>
    </Ctx>
  );
}

export function useToast(): ToastApi {
  const api = useContext(Ctx);
  if (!api) throw new Error('useToast needs a ToastProvider');
  return api;
}

/** The editor's `message` is English. A host translates by `code`. */
export function useNotify(lang: Lang = 'en'): Notify {
  const { push } = useToast();
  return useCallback<Notify>((e) => push(e.type, lang === 'es' ? MESSAGES_ES[e.code] : e.message, e.code), [push, lang]);
}
