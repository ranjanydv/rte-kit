import { presets, type ItemRef, type Preset } from '@theranzanydv/rte-kit';
import { htmlToJson } from '@theranzanydv/rte-kit/html';

export const names = { article: 'Article', full: 'Full', post: 'Post', legal: 'Legal' };
export type Name = keyof typeof names;
export const fonts = { Sans: 'system-ui, sans-serif', Serif: 'Georgia, serif', Mono: 'ui-monospace, monospace' };
export const colors = {
  Violet: '#6946ed', Blue: '#2563eb', Teal: '#00816b', Orange: '#c54c12', Rose: '#d3295e', Slate: '#344055',
};
export const toolbar: ItemRef[] = [
  'undo', 'redo', '|', 'block', '|', 'bold', 'italic', 'underline', 'strike', 'code', '|',
  'bulletList', 'orderedList', 'blockquote', '|', 'link', 'image', 'table', '|', 'fullscreen',
];

export type Settings = {
  preset: Name;
  font: keyof typeof fonts;
  accent: keyof typeof colors;
  toolbar: boolean;
  bubble: boolean;
  images: boolean;
  readOnly: boolean;
};
export const defaults: Settings = {
  preset: 'article', font: 'Sans', accent: 'Violet', toolbar: true, bubble: true, images: true, readOnly: false,
};

// Keep image nodes readable if the visitor turns off new uploads.
export function demoPreset(name: Name): Preset {
  const original = presets[name];
  if (!original.nodes.image) return original;
  return { ...original, nodes: { ...original.nodes, image: { dataUrls: true } } };
}

const photo = new URL('dolomites.webp', document.baseURI).pathname;
const samples: Record<Name, string> = {
  article: `<h2>A weekend in the Dolomites</h2>
    <p>We took the first cable car up to <a href="https://www.seiseralm.it/en/" target="_blank">Alpe di Siusi</a> with two coffees and <strong>no fixed plans</strong>. By the time the clouds lifted, we had the whole trail to ourselves.</p>
    <img src="${photo}" alt="Alpine cabins on the green meadows of Alpe di Siusi beneath the Dolomites" width="1440" height="540">
    <h3>Across the plateau</h3>
    <p>We followed a gravel lane past the last few cabins. Every bend opened onto another meadow, and the only sound was the <em>clink of cowbells</em> somewhere below.</p>
    <blockquote><p>Leave a little room in the day for the long way back.</p></blockquote>
    <h3>What we packed</h3>
    <ul><li><p>Rain jackets and an extra layer</p></li><li><p>A paper map and a small camera</p></li><li><p>Apples, bread and a wedge of mountain cheese</p></li></ul>
    <p>Next time, we’ll stay for the last light on the peaks.</p>`,
  full: `<h2>Notes from the studio</h2>
    <p>For our next print run, we’re pairing <strong>field sketches</strong> with short essays from the artists.</p>
    <blockquote><p>A good first draft gives you something to disagree with.</p></blockquote>
    <h3>Before we go to press</h3>
    <ol><li><p>Test the photographs on uncoated paper.</p></li><li><p>Check the captions against the originals.</p></li><li><p>Send a proof to each artist.</p></li></ol>`,
  post: `<h2>Saturday photo walk</h2><p>Meet at the <strong>old station</strong> at 7 am. Bring a camera, a flask and your most comfortable shoes.</p><p>This week’s theme is <em>reflections</em>. Who’s in?</p>`,
  legal: `<p><strong>Photo submission terms</strong></p><p>You keep the rights to your photographs. When you send a photograph for our monthly newsletter, you agree to the following terms.</p>
    <ol><li><p>We may publish it in one issue.</p></li><li><p>We will credit you by your chosen name.</p></li><li><p>You may withdraw it before publication.</p></li></ol>`,
};

export function sample(name: Name) {
  return htmlToJson(samples[name], presets[name]);
}
