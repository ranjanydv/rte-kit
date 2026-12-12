import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import Composer from './examples/Composer';
import Outline from './examples/Outline';
import Table from './examples/Table';
import composer from './examples/Composer.tsx?raw';
import outline from './examples/Outline.tsx?raw';
import table from './examples/Table.tsx?raw';
import { Code, repo } from './ui';
import './guides.css';

const examples = [
  { name: 'Post form', Component: Composer, source: composer, tip: 'Submit with Ctrl or Cmd + Enter. The last post appears below the form and stays in this tab.' },
  { name: 'Live outline', Component: Outline, source: outline, tip: 'Rename a heading or add a duplicate. The renderer assigns each heading its own anchor.' },
  { name: 'Table editor', Component: Table, source: table, tip: 'Place the cursor in a cell to open the table menu. Try adding a row or a column.' },
];

export default function Examples() {
  const [active, choose] = useState(examples[0]!);
  return (
    <>
      <div className="intro">
        <div><h1>Examples</h1><p>Try a working React component and copy its source.</p></div>
        <a className="source-link" href={repo + '/tree/main/examples'}>All examples on GitHub <ArrowUpRight size={16} /></a>
      </div>
      <div className="choices" role="group" aria-label="Example">
        {examples.map(item =>
          <button type="button" key={item.name} aria-pressed={item === active} onClick={() => choose(item)}>{item.name}</button>)}
      </div>
      <div className="example-grid">
        <section className="panel demo">
          <h2>{active.name}</h2>
          <p>{active.tip}</p>
          <active.Component />
        </section>
        <Code label={`${active.name} · React`} text={active.source} />
      </div>
    </>
  );
}
