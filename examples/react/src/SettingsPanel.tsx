import { Check, Group, Range, Select, Text } from './controls';
import { SAMPLES, type SampleId } from './samples';
import type { Settings } from './settings';

interface Props {
  s: Settings;
  set<K extends keyof Settings>(key: K, value: Settings[K]): void;
  onSample(id: SampleId): void;
}

const SAMPLE_OPTIONS = Object.entries(SAMPLES).map(([id, v]) => [id as SampleId, v.title] as const);

export function SettingsPanel({ s, set, onSample }: Props) {
  const hasImages = s.preset === 'full' || s.preset === 'article';
  return (
    <aside className="settings" aria-label="Editor settings">
      <h2>Settings</h2>
      <p className="note">
        Most options change the live editor. Options marked <b>rebuild</b> are read once at create, so changing them builds a new editor from the current content and drops the undo history.
      </p>

      <Group title="Content" open>
        <Select label="Preset (rebuild)" value={s.preset} onChange={(v) => set('preset', v)} options={[['full', 'full'], ['article', 'article'], ['legal', 'legal'], ['post', 'post']]}
          hint="What the editor and the renderer allow. Switch to legal or post to see unsupported content dropped, with a notice." />
        <Select label="Load a sample" value={s.sample} onChange={onSample} options={SAMPLE_OPTIONS} />
        <Check label="Editable" checked={s.editable} onChange={(v) => set('editable', v)} hint="Toolbar goes inert, menus close, no change is emitted." />
        <Text label="Placeholder" value={s.placeholder} onChange={(v) => set('placeholder', v)} />
      </Group>

      <Group title="Toolbar and menus (rebuild)">
        <Select label="Toolbar" value={s.toolbar} onChange={(v) => set('toolbar', v)} options={[['default', 'Default'], ['extended', 'Default plus a host item'], ['minimal', 'Minimal list'], ['off', 'Off']]} />
        <Select label="Bubble menu" value={s.bubble} onChange={(v) => set('bubble', v)} options={[['default', 'Default'], ['extended', 'More marks'], ['off', 'Off']]} />
        <Check label="Image menu" checked={s.imageMenu} onChange={(v) => set('imageMenu', v)} />
        <Check label="Table menu" checked={s.tableMenu} onChange={(v) => set('tableMenu', v)} />
        <Check label="Fullscreen button" checked={s.fullscreen} onChange={(v) => set('fullscreen', v)} />
      </Group>

      <Group title="Language and icons">
        <Select label="Labels" value={s.lang} onChange={(v) => set('lang', v)} options={[['en', 'English (defaults)'], ['es', 'Español (host labels)']]}
          hint="Labels and notices are translated by the host: `labels`, and `notify` by code." />
        <Select label="Icons" value={s.icons} onChange={(v) => set('icons', v)} options={[['default', 'Built in'], ['custom', 'Custom: React node, SVG string, function']]} />
      </Group>

      <Group title="Look">
        <Select label="Editor theme" value={s.theme} onChange={(v) => set('theme', v)} options={[['inherit', 'Follow the page'], ['light', 'Force light'], ['dark', 'Force dark']]}
          hint="Sets data-rte-theme on the editor root." />
        <Select label="Corner radius" value={s.radius} onChange={(v) => set('radius', v)} options={[['default', 'Default'], ['square', 'Square'], ['soft', 'Soft']]} />
        <Select label="Focus ring" value={s.accent} onChange={(v) => set('accent', v)} options={[['default', 'System highlight'], ['violet', 'Violet'], ['teal', 'Teal'], ['orange', 'Orange']]} />
        <Select label="Minimum height" value={s.height} onChange={(v) => set('height', v)} options={[['default', 'Default'], ['tall', 'Tall']]} />
      </Group>

      <Group title="Images and uploads" open>
        <Select label="Upload target" value={s.target} onChange={(v) => set('target', v)}
          options={[['endpoint', 'Multipart endpoint (stores a key)'], ['data-url', 'Base64 data URL (rebuild)'], ['failing', 'Endpoint that fails'], ['off', 'Uploads off']]}
          hint={hasImages ? 'Use the image button, paste or drop an image. Leaving the data URL target drops its base64 images, which no preset allows by default.' : 'This preset has no image node, so an image file is refused.'} />
        <Range label="Server delay" value={s.delay} min={0} max={3000} step={100} onChange={(v) => set('delay', v)} format={(v) => `${v} ms`} />
        <Check label="Compress before upload" checked={s.compress} onChange={(v) => set('compress', v)} hint="compressImage: 1280 px, WebP at 0.8. The activity log shows the sizes." />
        <Select label="Remote images in pasted HTML" value={s.pasted} onChange={(v) => set('pasted', v)} options={[['keep', 'Keep'], ['strip', 'Strip and upload']]} />
        <Select label="Accepted types" value={s.accept} onChange={(v) => set('accept', v)} options={[['default', 'JPEG, PNG, WebP, GIF, AVIF'], ['png', 'PNG only']]} />
        <Select label="Size limit after transform" value={s.maxBytes} onChange={(v) => set('maxBytes', v)} options={[['default', '5 MB'], ['small', '100 KB']]} />
        <Check label="Alt text from the file name" checked={s.altFromName} onChange={(v) => set('altFromName', v)} />
        <Check label="Claim dropped or pasted text files" checked={s.claimText} onChange={(v) => set('claimText', v)} hint="onFiles: a .txt file is inserted as text and no upload starts." />
      </Group>
    </aside>
  );
}
