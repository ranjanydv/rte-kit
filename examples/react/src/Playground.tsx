import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Extension } from '@tiptap/core';
import { plainTextToHtml, type Notify, type RteInstance, type RteNode, type UploadOptions } from '@theranzanydv/rte-kit';
import { RichTextEditor } from '@theranzanydv/rte-kit/react';
import { CUSTOM_ICONS } from './icons';
import { LABELS_ES } from './labels';
import { OutputPane } from './OutputPane';
import { sampleDoc, type SampleId } from './samples';
import { SettingsPanel } from './SettingsPanel';
import { ACCENTS, DEFAULTS, RADII, bubbleFor, presetFor, todayText, toolbarFor, type Settings } from './settings';
import { useNotify, useToast } from './toast';
import { altFromName, compressStep, dataUrlAdapter, endpointAdapter, resolveMedia } from './upload';
import { usePending } from './usePending';

const STORE = 'rte-kit-react-example:doc';

function load(): RteNode {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return JSON.parse(raw) as RteNode;
  } catch {
    // Blocked storage or a damaged value: start from the sample.
  }
  return sampleDoc('welcome');
}

// A TipTap extension from the host. `extensions` is read once, so keep the array outside the component.
const TodayShortcut = Extension.create({
  name: 'todayShortcut',
  addKeyboardShortcuts() {
    return { 'Mod-Shift-d': () => this.editor.commands.insertContent(todayText()) };
  },
});
const EXTENSIONS = [TodayShortcut];
const ATTRIBUTES = { 'aria-label': 'Document' };

export function Playground() {
  const [s, setS] = useState<Settings>(DEFAULTS);
  const set = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => setS((prev) => ({ ...prev, [key]: value })), []);
  const [doc, setDoc] = useState<RteNode>(load);
  const [instance, setInstance] = useState<RteInstance<'json'> | null>(null);
  const [activity, setActivity] = useState<string[]>([]);
  const log = useCallback((line: string) => setActivity((all) => [line, ...all].slice(0, 40)), []);
  const { push } = useToast();
  const toast = useNotify(s.lang);
  const notify = useCallback<Notify>((e) => {
    toast(e);
    log(`notify ${e.code}${e.file ? ` (${e.file.name})` : ''}`);
  }, [toast, log]);
  const pending = usePending(instance);

  const dataUrls = s.target === 'data-url';
  const preset = useMemo(() => presetFor(s.preset, dataUrls), [s.preset, dataUrls]);
  // These are read when the editor is created. A different value builds a new one.
  const rebuildKey = [s.preset, dataUrls, s.toolbar, s.bubble, s.imageMenu, s.tableMenu, s.fullscreen].join('|');
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else log(`editor rebuilt (${rebuildKey})`);
  }, [rebuildKey, log]);

  const upload = useMemo<UploadOptions | undefined>(() => {
    if (s.target === 'off') return undefined;
    return {
      adapter: dataUrls ? dataUrlAdapter : endpointAdapter({ delay: s.delay, fail: s.target === 'failing' }),
      pastedImages: s.pasted,
      ...(s.accept === 'png' && { accept: ['image/png'] }),
      ...(s.maxBytes === 'small' && { maxBytes: 100 * 1024 }),
      ...(s.altFromName && { defaultAlt: altFromName }),
      ...(s.compress && { transform: compressStep(log) }),
    };
  }, [s.target, dataUrls, s.delay, s.pasted, s.accept, s.maxBytes, s.altFromName, s.compress, log]);

  const toolbar = useMemo(() => toolbarFor(s.toolbar), [s.toolbar]);
  const bubbleMenu = useMemo(() => bubbleFor(s.bubble), [s.bubble]);

  // Returning true claims the files. Here a text file becomes paragraphs and image files fall through to the upload.
  const onFiles = (files: File[], source: 'paste' | 'drop') => {
    const texts = files.filter((f) => f.type.startsWith('text/'));
    if (!s.claimText || texts.length === 0 || texts.length !== files.length) return false;
    void Promise.all(texts.map((f) => f.text())).then((parts) => {
      instance?.editor.commands.insertContent(plainTextToHtml(parts.join('\n\n')));
      push('success', `Inserted ${texts.length === 1 ? texts[0]!.name : `${texts.length} text files`} (${source}).`);
    });
    return true;
  };

  useEffect(() => {
    if (!instance) return;
    const offs = [
      instance.on('uploadInserted', (r) => log(`uploadInserted ${r.src.length > 60 ? `${r.src.slice(0, 40)}…` : r.src}`)),
      instance.on('uploadAbandoned', (e) => log(`uploadAbandoned (${e.reason}), ${e.result ? 'the adapter discard ran' : 'nothing was stored'}`)),
    ];
    return () => offs.forEach((off) => off());
  }, [instance, log]);

  // Persist the stored JSON, not the HTML. A blocked or full storage just skips the save.
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORE, JSON.stringify(doc));
      } catch {
        // ignore
      }
    }, 400);
    return () => clearTimeout(t);
  }, [doc]);

  // Theme and tokens are plain data attributes and custom properties on the editor root.
  useEffect(() => {
    if (!instance) return;
    const el = instance.root;
    if (s.theme === 'inherit') el.removeAttribute('data-rte-theme');
    else el.dataset.rteTheme = s.theme;
    const token = (name: string, value: string | undefined) => (value ? el.style.setProperty(name, value) : el.style.removeProperty(name));
    token('--rte-radius', s.radius === 'default' ? undefined : RADII[s.radius]);
    token('--rte-ring', s.accent === 'default' ? undefined : ACCENTS[s.accent]);
    token('--rte-content-min-h', s.height === 'tall' ? '24rem' : undefined);
  }, [instance, s.theme, s.radius, s.accent, s.height]);

  const loadSample = (id: SampleId) => {
    set('sample', id);
    setDoc(sampleDoc(id));
  };

  const text = instance?.editor.getText() ?? '';
  return (
    <div className="playground">
      <div className="main">
        <p className="note">
          The editor holds <b>JSON</b> (<code>format="json"</code>), the recommended storage. The renderer below reads the same JSON with no editor.
          Press <kbd>Ctrl</kbd>/<kbd>Cmd</kbd> + <kbd>Shift</kbd> + <kbd>D</kbd> for a date, from a host TipTap extension.
        </p>
        <RichTextEditor
          key={rebuildKey}
          className="demo-editor"
          format="json"
          preset={preset}
          value={doc}
          onChange={setDoc}
          editable={s.editable}
          placeholder={s.placeholder}
          attributes={ATTRIBUTES}
          toolbar={toolbar}
          bubbleMenu={bubbleMenu}
          imageMenu={s.imageMenu}
          tableMenu={s.tableMenu}
          fullscreen={s.fullscreen}
          icons={s.icons === 'custom' ? CUSTOM_ICONS : undefined}
          labels={s.lang === 'es' ? LABELS_ES : undefined}
          notify={notify}
          upload={upload}
          onFiles={onFiles}
          resolveSrc={resolveMedia}
          extensions={EXTENSIONS}
          instanceRef={setInstance}
        />
        <div className="statusbar" aria-live="off">
          <span>{text.length} characters</span>
          <span>{instance?.isEmpty() ? 'Empty' : 'Has content'}</span>
          <span>{pending} {pending === 1 ? 'upload' : 'uploads'} in flight</span>
        </div>
        <div className="actions">
          <button type="button" onClick={() => instance?.focus('start')}>Focus start</button>
          <button type="button" onClick={() => instance?.focus('end')}>Focus end</button>
          <button type="button" onClick={() => instance?.clearHistory()}>Clear undo history</button>
          <button type="button" onClick={() => instance?.uploads.abortAll()} disabled={pending === 0}>Cancel uploads</button>
          <button type="button" onClick={() => loadSample('welcome')}>Reset content</button>
        </div>
        <OutputPane doc={doc} preset={preset} />
        <section className="activity" aria-label="Activity">
          <h2>Activity</h2>
          {activity.length ? (
            <ol>
              {activity.map((line, i) => (
                <li key={`${activity.length - i}`}>{line}</li>
              ))}
            </ol>
          ) : (
            <p className="note">Upload events, compression results and notices appear here.</p>
          )}
        </section>
      </div>
      <SettingsPanel s={s} set={set} onSample={loadSample} />
    </div>
  );
}
