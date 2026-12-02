import { presets, type ItemRef, type Preset, type ToolbarConfig, type ToolbarItem } from '@theranzanydv/rte-kit';
import type { Lang } from './labels';
import type { SampleId } from './samples';
import type { Target } from './upload';

export type PresetName = keyof typeof presets;

export interface Settings {
  preset: PresetName;
  sample: SampleId;
  editable: boolean;
  placeholder: string;
  toolbar: 'default' | 'extended' | 'minimal' | 'off';
  bubble: 'default' | 'extended' | 'off';
  imageMenu: boolean;
  tableMenu: boolean;
  fullscreen: boolean;
  lang: Lang;
  icons: 'default' | 'custom';
  theme: 'inherit' | 'light' | 'dark';
  radius: 'default' | 'square' | 'soft';
  accent: 'default' | 'violet' | 'teal' | 'orange';
  height: 'default' | 'tall';
  target: Target;
  compress: boolean;
  delay: number;
  pasted: 'keep' | 'strip';
  accept: 'default' | 'png';
  maxBytes: 'default' | 'small';
  altFromName: boolean;
  claimText: boolean;
}

export const DEFAULTS: Settings = {
  preset: 'article',
  sample: 'welcome',
  editable: true,
  placeholder: 'Write something',
  toolbar: 'default',
  bubble: 'default',
  imageMenu: true,
  tableMenu: true,
  fullscreen: true,
  lang: 'en',
  icons: 'default',
  theme: 'inherit',
  radius: 'default',
  accent: 'default',
  height: 'default',
  target: 'endpoint',
  compress: true,
  delay: 800,
  pasted: 'keep',
  accept: 'default',
  maxBytes: 'default',
  altFromName: true,
  claimText: true,
};

export const ACCENTS = { violet: 'rebeccapurple', teal: 'teal', orange: 'darkorange' } as const;
export const RADII = { square: '0px', soft: '12px' } as const;

// A host item: the editor passes the TipTap editor to `run`, so a command or any extension API is available.
export const todayText = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

export const todayItem: ToolbarItem = {
    id: 'today',
    label: "Insert today's date",
    icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16"><path d="M7 3v4M17 3v4M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    run: (editor) => void editor.chain().focus().insertContent(todayText()).run(),
};

export function toolbarFor(mode: Settings['toolbar']): ToolbarConfig | false | undefined {
  const today = todayItem;
  switch (mode) {
    case 'off':
      return false;
    case 'minimal':
      return ['bold', 'italic', '|', 'link', 'image', '|', today];
    case 'extended':
      // A function gets the default list and the preset: here it adds the host item before the fullscreen button.
      return (defaults: ItemRef[]) => [...defaults.slice(0, -2), '|', today, '|', 'fullscreen'];
    default:
      return undefined;
  }
}

export function bubbleFor(mode: Settings['bubble']): ItemRef[] | false | undefined {
  if (mode === 'off') return false;
  return mode === 'extended' ? ['bold', 'italic', 'underline', 'strike', 'code', 'link'] : undefined;
}

// No preset allows base64 images. The data-URL target opts in with `image.dataUrls`, for the editor and the renderer alike.
export function presetFor(name: PresetName, dataUrls: boolean): Preset {
  const base = presets[name];
  if (!dataUrls || !base.nodes.image) return base;
  return { ...base, name: `${base.name}-data`, nodes: { ...base.nodes, image: { dataUrls: true } } };
}
