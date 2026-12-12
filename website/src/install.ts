export const packageName = '@theranzanydv/rte-kit';
const peers = ['core', 'pm', 'starter-kit', 'extension-image', 'extension-table', 'extensions'];
export const editorPackages = [packageName, ...peers.map(p => `@tiptap/${p}@3.35.1`)].join(' ');
