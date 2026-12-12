export const guides = {
  docs: 'Installation',
  'docs/react': 'React',
  'docs/vanilla': 'Vanilla JavaScript',
  'docs/next': 'Next.js',
  'docs/presets': 'Presets and toolbar',
  'docs/theming': 'Theming',
  'docs/uploads': 'Image uploads',
  'docs/renderer': 'Rendering content',
  'docs/api': 'API reference',
} as const;

export const pages = { playground: 'Playground', examples: 'Examples', ...guides };
export type Page = keyof typeof pages;
