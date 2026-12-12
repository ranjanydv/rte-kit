import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Bold, Braces, CodeXml, Eye, Image, Italic, Link2, List, ListOrdered, Maximize,
  Minimize, PenLine, Quote, Redo2, RotateCcw, Strikethrough, Table2, Terminal, Underline, Undo2,
} from 'lucide-react';
import { RichTextEditor } from '@theranzanydv/rte-kit/react';
import { RichText } from '@theranzanydv/rte-kit/renderer/react';
import { renderToHtml, type Preset, type RteNode } from '@theranzanydv/rte-kit/renderer';
import type { RteInstance } from '@theranzanydv/rte-kit';
import { Configuration } from './Configuration';
import { colors, defaults, demoPreset, sample, toolbar, type Name } from './playgroundModel';
import { localUpload } from './localUpload';
import { packageName } from './install';
import { Code, CopyButton, Dialog } from './ui';
import { Setup } from './Setup';
import './playground.css';

const views = { Editor: PenLine, Preview: Eye, HTML: CodeXml, JSON: Braces };
const icons = {
  bold: <Bold />, italic: <Italic />, underline: <Underline />, strike: <Strikethrough />,
  code: <CodeXml />, bulletList: <List />, orderedList: <ListOrdered />, blockquote: <Quote />,
  link: <Link2 />, image: <Image />, table: <Table2 />, undo: <Undo2 />, redo: <Redo2 />,
  fullscreen: <Maximize />, exitFullscreen: <Minimize />,
};
const install = `npm i ${packageName}`;
const initial = sample('article');

function Source({ view, doc, preset }: { view: 'HTML' | 'JSON'; doc: RteNode; preset: Preset }) {
  const text = view === 'HTML' ? renderToHtml(doc, { preset }) : JSON.stringify(doc, null, 2);
  const display = text.replace(/((?:"src": "|<img src=")data:image\/\w+;base64,)[A-Za-z0-9+/=]{80,}/g, '$1…');
  return <Code label={view} text={text} display={display} />;
}

export default function Playground() {
  const [s, change] = useState(defaults);
  const [drafts, setDrafts] = useState<Partial<Record<Name, RteNode>>>({});
  const [view, setView] = useState('Editor');
  const [dialog, setDialog] = useState<'reset' | 'code'>();
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const timeout = useRef<number>(undefined);
  const [instance, setInstance] = useState<RteInstance<'json'> | null>(null);
  const preset = useMemo(() => demoPreset(s.preset), [s.preset]);
  const start = useMemo(() => s.preset === 'article' ? initial : sample(s.preset), [s.preset]);
  const doc = drafts[s.preset] ?? start;
  const hasImages = !!preset.nodes.image;
  const editing = view === 'Editor';
  const text = instance?.editor.getText() ?? '';
  const words = text.match(/\S+/g)?.length ?? 0;
  const close = () => setDialog(undefined);
  const reset = () => {
    change(defaults);
    setDrafts({});
    setRevision(n => n + 1);
    setView('Editor');
    close();
  };
  useEffect(() => () => clearTimeout(timeout.current), []);
  const tell = (message: string) => {
    setNotice(message);
    clearTimeout(timeout.current);
    timeout.current = window.setTimeout(() => setNotice(''), 4000);
  };

  return (
    <>
      <div className="intro">
        <div>
          <h1>Playground</h1>
          <p>Try the rich text editor, customize its look, and inspect HTML or JSON.</p>
        </div>
        <CopyButton name={install} text={install}><Terminal size={17} /><code>{install}</code></CopyButton>
      </div>
      <div className="workspace">
        <section className="panel workspace-main" aria-label="Playground" data-font={s.font}
          style={{ '--accent': colors[s.accent] } as CSSProperties}>
          <div className="view-row">
            <div className="views" role="group" aria-label="Document view">
              {Object.entries(views).map(([name, Icon]) => (
                <button type="button" key={name} aria-pressed={view === name} onClick={() => setView(name)}>
                  <Icon size={16} />{name}
                </button>
              ))}
            </div>
            <button type="button" className="reset" aria-label="Reset playground" title="Reset playground"
              onClick={() => setDialog('reset')}><RotateCcw size={15} /><span>Reset</span></button>
          </div>
          <div hidden={!editing}>
            <RichTextEditor
              key={`${s.preset}-${s.toolbar}-${s.bubble}-${s.images}-${revision}`}
              className="writer" instanceRef={setInstance}
              preset={preset} format="json" value={doc}
              onChange={value => setDrafts(current => ({ ...current, [s.preset]: value }))}
              editable={!s.readOnly} placeholder="Start writing…"
              attributes={{ 'aria-label': 'Playground document' }}
              toolbar={s.toolbar ? toolbar : false} bubbleMenu={s.bubble ? undefined : false}
              icons={icons}
              upload={s.images && hasImages ? localUpload : undefined}
              notify={({ message }) => tell(message)}
            />
          </div>
          {view === 'Preview' && <div className="rendered" tabIndex={0} role="region" aria-label="Preview">
            <RichText content={doc} preset={preset} />
          </div>}
          {(view === 'HTML' || view === 'JSON') && <Source key={view} view={view} doc={doc} preset={preset} />}
          <div className="counts">
            <span>{words} {words === 1 ? 'word' : 'words'}</span>
            <span>{text.length} characters</span>
            <span>{s.readOnly ? 'Read-only' : 'Local to this tab'}</span>
          </div>
        </section>
        <Configuration settings={s} hasImages={hasImages} change={change} showCode={() => setDialog('code')} />
      </div>
      <div className="toast" role="status">{notice}</div>
      {dialog === 'code' && <Setup settings={s} hasImages={hasImages} close={close} />}
      {dialog === 'reset' && (
        <Dialog title="Reset playground?" close={close}>
          <p>This restores the original settings and sample documents. Edits and local images in all four presets will be lost.</p>
          <div className="dialog-actions">
            <button type="button" className="secondary" onClick={close}>Cancel</button>
            <button type="button" className="primary" onClick={reset}>Reset playground</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
