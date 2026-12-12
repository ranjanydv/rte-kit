import { Check, ChevronDown, CodeXml, FileText, SlidersHorizontal } from 'lucide-react';
import { colors, fonts, names, type Name, type Settings } from './playgroundModel';

const switches = {
  toolbar: 'Toolbar', bubble: 'Bubble menu', images: 'Image uploads', readOnly: 'Read-only mode',
};

export function Configuration({ settings: s, change, showCode, hasImages }: {
  settings: Settings;
  change: (next: Settings) => void;
  showCode: () => void;
  hasImages: boolean;
}) {
  return (
    <aside className="panel settings" aria-labelledby="customize">
      <h2 id="customize"><SlidersHorizontal size={18} />Customize</h2>
      <div className="fields">
        <label>Preset
          <span className="select-box">
            <FileText size={17} />
            <select value={s.preset} onChange={e => change({ ...s, preset: e.target.value as Name })}>
              {Object.entries(names).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <ChevronDown size={16} />
          </span>
        </label>
        <fieldset>
          <legend>Font family</legend>
          <div className="fonts">
            {Object.keys(fonts).map(font => (
              <label key={font} data-font={font}>
                <input type="radio" name="font" checked={font === s.font}
                  onChange={() => change({ ...s, font: font as Settings['font'] })} />
                <span aria-hidden="true">Aa</span>{font}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Accent color</legend>
          <div className="swatches">
            {Object.entries(colors).map(([name, color]) =>
              <label key={name} title={name} style={{ color }}>
                <input type="radio" name="accent" aria-label={name} checked={name === s.accent}
                  onChange={() => change({ ...s, accent: name as Settings['accent'] })} />
                <Check size={15} strokeWidth={3} />
              </label>
            )}
          </div>
        </fieldset>
        <div className="switches">
          {Object.entries(switches).map(([id, text]) => {
            const key = id as keyof typeof switches;
            const disabled = key === 'images' && !hasImages;
            return (
              <label key={id}>{text}
                <input type="checkbox" role="switch" checked={!disabled && s[key]} disabled={disabled}
                  onChange={e => change({ ...s, [id]: e.target.checked })} />
              </label>
            );
          })}
          {!hasImages && <small>Choose Article or Full to add images.</small>}
        </div>
        <button type="button" className="primary" onClick={showCode}><CodeXml size={18} />View code</button>
      </div>
    </aside>
  );
}
