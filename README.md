# @theranzanydv/rte-kit

A customizable rich text editor built on Tiptap for React and vanilla JavaScript. The editor and renderer share one schema. Save a document as JSON, then render it as HTML or React elements without loading the editor. The renderer works in Node, on edge runtimes and in browsers.

**[Try the playground](https://ranjanydv.github.io/rte-kit/)** · [Documentation](https://ranjanydv.github.io/rte-kit/#docs) · [Live examples](https://ranjanydv.github.io/rte-kit/#examples) · [npm](https://www.npmjs.com/package/@theranzanydv/rte-kit)

- Zero runtime dependencies. TipTap, React and React DOM are optional peers, and each entry asks only for the ones it uses.
- Four ready presets (`full`, `article`, `legal`, `post`) that the editor and the renderer both read.
- Links and images are checked at every boundary: load, paste, commands, upload and render.
- Your own icons, labels, toaster, router and image component. The package ships no host services.

In the [playground](https://ranjanydv.github.io/rte-kit/), edit a sample and switch between Preview, HTML and JSON. Choose **View code** to copy a React starter with your settings.

[![rte-kit playground showing an editable travel article and controls for the preset, typography, colors and uploads](website/preview.png)](https://ranjanydv.github.io/rte-kit/)

## Install

For a **vanilla JavaScript editor** or an existing **React 19 or Next.js app** with React DOM 19, install the package and its six TipTap peers together.

```sh
npm install @theranzanydv/rte-kit @tiptap/core@3.35.1 @tiptap/pm@3.35.1 @tiptap/starter-kit@3.35.1 @tiptap/extension-image@3.35.1 @tiptap/extension-table@3.35.1 @tiptap/extensions@3.35.1
```

For **JSON to HTML rendering only**, install the package alone.

```sh
npm install @theranzanydv/rte-kit
```

The package is ESM only and needs Node 20.9 or later on a server. Install the peers that your entries need.

| You use | Install |
|---|---|
| `@theranzanydv/rte-kit` or `@theranzanydv/rte-kit/react` | `@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-image`, `@tiptap/extension-table`, `@tiptap/extensions` (all six, same version) |
| `@theranzanydv/rte-kit/react` and `@theranzanydv/rte-kit/renderer/react` | `react` and `react-dom`, version 19 |
| `@theranzanydv/rte-kit/html` | `@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-image`, `@tiptap/extension-table`, plus a DOM on the server (see below) |
| `@theranzanydv/rte-kit/renderer`, `/upload`, `/compress` | nothing |

Keep the patch version of every `@tiptap/*` package identical across your whole app. TipTap pins `@tiptap/pm` to an exact version, so two patch versions in one app cannot both satisfy it. This package asks for `^3.35.1`.

A host that only renders content must import `@theranzanydv/rte-kit/renderer`, never the package root. A static import of the root makes your bundler resolve the TipTap peers even when it later drops the editor code.

### If TipTap is already installed at an older version

Every peer is optional, but a peer that is present is still checked against the range. Tested with `@tiptap/core` and `@tiptap/pm` at 3.32.0, below `^3.35.1`, on npm 11.21.3 and pnpm 10.34.9:

```text
npm: @tiptap/core 3.32.0 present, exit 1, 4 peer or WARN lines (first: npm error   peer @tiptap/pm@"3.32.0" from @tiptap/core@3.32.0)
pnpm: @tiptap/core 3.32.0 present, exit 0, 3 peer or WARN lines (first: WARN  Issues with peer dependencies found)
```

npm 11 stops with `ERESOLVE`. pnpm 10 installs the older copy and warns about the unmet peers. Update TipTap to 3.35.1 or later instead of forcing the install. With `@tiptap/core` at 3.35.1 both managers resolve without a warning.

## Entries

| Entry | What it is | Needs |
|---|---|---|
| `@theranzanydv/rte-kit` | The vanilla editor: `createEditor`, `toExtensions`, the presets and types, and text helpers | the six TipTap packages |
| `@theranzanydv/rte-kit/renderer` | `prepare`, `renderToHtml`, the presets and types. JSON in, HTML string out. No DOM, no TipTap | nothing |
| `@theranzanydv/rte-kit/renderer/react` | `<RichText>`: the same output as React elements. Safe in server components, no directive, no hooks | `react` |
| `@theranzanydv/rte-kit/react` | `<RichTextEditor>` and `useRichTextEditor`. A client module (`"use client"`) | the editor's peers, `react`, `react-dom` |
| `@theranzanydv/rte-kit/html` | `htmlToJson`: HTML to the editor's JSON, in the browser or on a server with a DOM you pass in | the TipTap packages `toExtensions` uses |
| `@theranzanydv/rte-kit/upload` | The upload adapter types and `multipartPost` | nothing |
| `@theranzanydv/rte-kit/compress` | `compressImage`: resize and re-encode before upload | nothing |
| `@theranzanydv/rte-kit/styles.css` | Editor and content styles. Import it once | nothing |

## Quick start

```ts
import { createEditor, presets } from '@theranzanydv/rte-kit';
import '@theranzanydv/rte-kit/styles.css';

const instance = createEditor({
  element: document.querySelector<HTMLElement>('#editor')!,
  preset: presets.article,
  value: '<p>Hello</p>',
  onChange: (html) => save(html),
  notify: ({ type, message, code }) => toast(type, message),
});
```

Render stored JSON anywhere, with no DOM:

```ts
import { renderToHtml, presets } from '@theranzanydv/rte-kit/renderer';

const html = renderToHtml(json, { preset: presets.article });
```

The presets are plain data. Copy one and change it: `{ ...presets.article, name: 'article-read', nodes: { ...presets.article.nodes, table: { placement: 'anywhere' } } }`.

| Preset | Allows |
|---|---|
| `full` | headings 2 to 6, bold, italic, underline, strike, code, links, lists, block quotes, rules, images |
| `article` | `full` plus tables at the top level |
| `legal` | text marks, links and lists only |
| `post` | headings 2 and 3, text marks, lists, block quotes, and `https:` links that always open in a new tab with `rel="noopener noreferrer nofollow"` |

## Examples

- [Playground and docs](website/README.md) — run the site locally or [try the post form, live outline and table editor](https://ranjanydv.github.io/rte-kit/#examples) in your browser.
- [`examples/react`](examples/react): Vite + React app with every feature: JSON storage, the renderer, a form, uploads against a mock server, labels, icons and themes.
- [`examples/vanilla`](examples/vanilla): plain HTML, no framework.

## Browser support

The target is Baseline Newly available. The features the package needs without a fallback set the floor:

- Chrome and Edge 123
- Firefox 125
- Safari 17.5
- iOS Safari 18.3

There are no polyfills. Three features are progressive: native `focusgroup` (a roving tabindex is used where it is missing), `overscroll-behavior` on the fullscreen root, and `accent-color` on the upload progress bar (browsers without it show the platform bar).

## Storing content

- `format: 'html'` is the default. `value` and `onChange` carry an HTML string, and `onChange` gives `''` for an empty document.
- `format: 'json'` carries the document as JSON, always, including for an empty document. JSON is the recommended format for anything that scales: it renders without a parse, and the renderer reads nothing else.
- The renderer is JSON-only. To render stored HTML, convert it with `htmlToJson` first.
- Use `instance.isEmpty()` to validate. A document with an image or a rule is not empty.
- A string `value` is HTML and an object `value` is JSON. There is no plain-text input; `plainTextToHtml(text)` and `escapeHtml(text)` are exported for that.

## Converting HTML on a server

`htmlToJson(html, preset, { window })` parses with the editor's own rules, so its output equals what the editor would hold for the same HTML. A browser uses its own `DOMParser`. A server has none, so you pass a DOM window. Call it with no window and none global and it throws a `TypeError` that names the option.

The package never ships a DOM. Create the window yourself, with scripts and file loading off, and close it after use:

```ts
import { Window } from 'happy-dom';
import { htmlToJson } from '@theranzanydv/rte-kit/html';
import { presets } from '@theranzanydv/rte-kit/renderer';

export async function toJson(html: string) {
  const window = new Window({
    settings: {
      disableJavaScriptEvaluation: true,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
    },
  });
  try {
    return htmlToJson(html, presets.article, { window });
  } finally {
    window.happyDOM.abort();
    await window.happyDOM.close();
  }
}
```

A jsdom window fits too. The output is schema JSON. It is not checked for unsafe links; `renderToHtml` and the editor apply the checks when they use it.

## Trusted Types

Under `require-trusted-types-for 'script'`, these paths call `DOMParser.parseFromString`, which is a Trusted Types sink:

- an HTML `value` in the editor and `setValue` with an HTML string
- `htmlToJson` in the browser
- an icon given as a string

Parse HTML on the server and pass JSON, or let your default policy allow the call. Pass icons as an `Element` or a function that returns one. The built-in icons are built with `createElementNS`, so they work under Trusted Types.

Pasting HTML takes a different path: ProseMirror's clipboard parser uses your default policy when there is one, and otherwise creates a policy named `ProseMirrorClipboard`. If your `trusted-types` directive lists policy names, add `ProseMirrorClipboard`, or HTML paste fails.

`renderToHtml` output is already escaped and allowlisted. If you insert it into the page in a browser under Trusted Types, wrap it in your own policy, or render with `<RichText>`, which inserts no HTML string.

## Content Security Policy (CSP)

The editor never adds a `<style>` element (`injectCSS` is off), so a strict `style-src` works. Import `@theranzanydv/rte-kit/styles.css` through your build instead.

`renderToHtml` and a server-rendered `<RichText>` write one inline style: `style="text-align:…"` on aligned table cells. A `style-src` that blocks inline style attributes drops that alignment and nothing else. Inside the editor, aligned table cells are written the same way, so such a policy drops their alignment there too.

## Theming

The default look follows the system colors and the `color-scheme` of the editor's root, so it works in light, dark and forced colors without setup. Change it with `--rte-*` custom properties:

```css
[data-rte-slot='root'] {
  --rte-radius: 4px;
  --rte-ring: rebeccapurple;
}
```

| Group | Tokens |
|---|---|
| Surface | `--rte-bg`, `--rte-bg-focus`, `--rte-fg`, `--rte-muted-fg`, `--rte-border`, `--rte-ring`, `--rte-radius`, `--rte-danger` |
| Controls | `--rte-control-size`, `--rte-control-radius`, `--rte-control-gap`, `--rte-hover-bg`, `--rte-pressed-bg`, `--rte-pressed-fg`, `--rte-separator` |
| Overlays | `--rte-popover-bg`, `--rte-popover-fg`, `--rte-popover-border`, `--rte-popover-shadow`, `--rte-z-overlay` |
| Content | `--rte-content-min-h`, `--rte-content-max-h`, `--rte-content-padding`, `--rte-placeholder-fg`, `--rte-selection-bg`, `--rte-selected-node-outline`, `--rte-link-fg`, `--rte-image-radius`, `--rte-scroll-offset` |
| Tables | `--rte-table-border`, `--rte-table-header-bg`, `--rte-table-cell-padding`, `--rte-table-selected-bg` |
| Upload | `--rte-upload-bg`, `--rte-upload-progress` |

- Set `data-rte-theme="dark"` or `"light"` on the element you gave `createEditor` to force a theme for that editor.
- The package knows no host class names. To follow a `.dark` class on your page, add one line:

  ```css
  .dark [data-rte-slot=root]{color-scheme:dark}
  ```

- Under `forced-colors: active`, borders carry the toolbar, the pressed state and the popovers, in system colors.
- The content rules are scoped to `[data-rte-content]`, so you can put that attribute on your own container to style `<RichText>` output the same way.

Your rules always win: the package's selectors sit in `@layer rte.base` and `@layer rte.content` and use `:where()`. That includes your own element rules: a global `button { … }` restyles the toolbar, so scope it with `:not([data-rte-slot='root'] *)`.

Switch dark mode with a CSS rule, not with `element.style.colorScheme` from JavaScript. Vite's default build target lowers `light-dark()` to custom-property toggles that follow only a `color-scheme` written in a stylesheet.

## Fullscreen

The fullscreen button turns the editor's root into a fixed, viewport-sized layer. Things to know:

- It is not modal. The page behind stays interactive and is not made inert, so a toaster outside the editor keeps working and keeps announcing.
- The root is not in the top layer. Put your toaster above `--rte-z-overlay` (default `1000`) and it shows over a fullscreen editor.
- A fixed root is bounded by an ancestor that has `transform`, `filter` or `contain`, so the editor would fill that ancestor instead of the screen. A transformed dialog is the usual case. Pass `fullscreen: false` there.
- Nothing is written to `html` or `body`. Escape closes an open menu first, then leaves fullscreen. Focus moving outside the root also leaves fullscreen.

## Notifications

The package shows no toasts. Pass `notify` and route the event to your own toaster. `message` is an English default; translate by `code`.

```ts
import { createEditor, presets } from '@theranzanydv/rte-kit';

createEditor({
  element,
  preset: presets.full,
  notify: ({ type, message, code, file }) => toaster[type](message),
});
```

| Code | When |
|---|---|
| `unsafe-url` | A link or image with an unsafe address was removed, from loaded content, a paste or a command |
| `invalid-content` | Stored content had parts the preset does not allow and they were dropped, or it could not be loaded at all |
| `not-accepted` | A file type is not accepted for upload |
| `too-large` | A file is over `maxInputBytes` before the transform, or over `maxBytes` after it |
| `upload-failed` | The adapter rejected or threw |
| `upload-cancelled` | The user cancelled an upload (`type` is `info`) |
| `files-not-allowed` | Files were dropped or pasted where the preset takes none |
| `insert-failed` | A finished upload had no valid place to land |

## Uploads

The editor takes images by picker, paste and drop. It needs an adapter that sends the file and returns the stored `src`:

```ts
import type { UploadContext, UploadResult } from '@theranzanydv/rte-kit/upload';

interface UploadAdapter {
  upload(file: File, ctx: UploadContext): Promise<UploadResult>;
  discard?(result: UploadResult, reason: 'cancelled' | 'anchor-lost' | 'destroyed' | 'insert-failed'): Promise<void>;
}
```

`ctx` has `signal` (abort), `onProgress({ loaded, total })` and `onSent()`, which you call once the request body has left. Before `onSent` an abort cannot have committed anything. After it the server may have stored the file, and the editor raises `uploadAbandoned` with `result: null` for you to clean up.

`multipartPost` is the adapter for a plain multipart endpoint:

```ts
import { multipartPost } from '@theranzanydv/rte-kit/upload';

const adapter = multipartPost({
  url: '/api/upload',
  parse: (json) => {
    const body = json as { url?: string };
    if (!body.url) throw new Error('The upload returned no URL');
    return { src: body.url };
  },
  discard: (result) => fetch('/api/upload/delete', { method: 'POST', body: result.src }).then(() => {}),
});
```

It reports progress, calls `onSent` when the body is sent, aborts the request with the signal, and fails the upload when `parse` throws. Other options: `field` (default `file`), `fields`, `headers(ctx)` and `withCredentials` (cross-origin requests only; same-origin requests always send cookies). A host with another transport writes its own adapter, which is a plain object.

Pass it to the editor with `upload`:

| Option | Default |
|---|---|
| `accept` | `image/jpeg`, `image/png`, `image/webp`, `image/gif`, `image/avif`. SVG and HEIC/HEIF are not accepted |
| `maxInputBytes` | 20 MB, checked before `transform` |
| `maxBytes` | 5 MB, checked after `transform` |
| `concurrency` | 2 uploads at a time. Images are inserted in the order the files were added |
| `transform` | none |
| `defaultAlt` | no alt text |
| `pastedImages` | `'keep'`: remote images in pasted HTML stay. `'strip'` removes them and keeps the text |

A file with an empty MIME type (some Android and Windows sources) is identified from its first bytes. The editor listens with `instance.on('uploadInserted', …)` (only after the image is verified in the document) and `instance.on('uploadAbandoned', …)`, and `instance.uploads.pending` is a live count for blocking a submit.

### Compressing before upload

```ts
import { createEditor, presets } from '@theranzanydv/rte-kit';
import { compressImage } from '@theranzanydv/rte-kit/compress';

createEditor({
  element,
  preset: presets.article,
  upload: {
    adapter,
    transform: (f, ctx) =>
      compressImage(f, { signal: ctx.signal }).then((r) => ({ file: r.file, width: r.width ?? undefined, height: r.height ?? undefined })),
  },
});
```

`compressImage(file, options)` scales an image down (never up) to 1920 by 1920 and encodes it as WebP at quality 0.8. It resolves with `{ file, width, height, status }`, where `status` is `'compressed'`, `'unchanged'` or `'skipped'`.

| Option | Default |
|---|---|
| `maxWidth`, `maxHeight` | 1920 |
| `quality` | 0.8 |
| `mime` | `image/webp` (or `image/jpeg`, `image/png`) |
| `maxInputPixels` | 40,000,000 |
| `background` | none. Opt in to flatten transparency onto this color when a browser cannot encode WebP |
| `signal` | an `AbortSignal` |

- The EXIF orientation is applied, so a rotated phone photo comes out upright. Dimensions are read from the file header and not from a fixed-size prefix, so a camera JPEG with large EXIF, XMP or ICC data is still compressed.
- GIF, SVG, AVIF, animated PNG and WebP, images above `maxInputPixels`, and files with an unreadable header are returned unchanged with `status: 'skipped'`. The original is also kept when it is already smaller than the result.
- Browsers whose canvas cannot encode WebP get JPEG for an opaque image. An image that may have transparency keeps its original unless you set `background`.
- Decodes run one at a time, so two large photos never decode together on a phone. The promise rejects only when you abort it through `signal`.

## React

```tsx
import { RichTextEditor } from '@theranzanydv/rte-kit/react';
import { presets } from '@theranzanydv/rte-kit';
import '@theranzanydv/rte-kit/styles.css';

export function Body({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  return <RichTextEditor preset={presets.article} value={value} onChange={onChange} icons={{ bold: <BoldIcon /> }} />;
}
```

- `RichTextEditor` takes the editor options (without `element`), plus `className` and `instanceRef`. `icons` accept a string, an `Element`, a function that returns an `Element`, or a React node. A function is called each time the editor draws that icon, and swapping it for another function does not redraw. To change an icon, pass a new string, `Element` or React node.
- The editor is created after mount, never during render, so the component is safe to render on a server. It emits only the root element there.
- `value` is controlled: pass back what `onChange` emitted. When `value` is something the editor did not just emit or apply, the editor replaces its content without adding an undo step. So after the user types, a re-render that still carries the old `value` puts the old content back. If you keep the text somewhere that does not feed `value`, leave `value` out and call `instance.setValue`. Changing `preset` rebuilds the editor. Give it a `key` when you switch to another record.
- A rebuild drops the undo history and abandons pending uploads, and the editor comes back from the current props. Two things you might not expect cause one:
  - `<Activity mode="hidden">`, and a shown `<Suspense>` boundary that suspends again, make React detach the element. Keep `value` controlled, or keep the text in your own state, because an uncontrolled editor comes back with its starting content.
  - A server component that passes `preset` hands the client a new object on every server render, so `router.refresh()` or a revalidating server action rebuilds the editor. Import `presets` inside your client module instead.
- `useRichTextEditor(options)` returns `{ ref, instance, pending }`. Put `ref` on your own element. A hook cannot render portals, so its `icons` are `IconInput` only (string, `Element` or function). Use the component when you want React nodes as icons.

```tsx
import { useRichTextEditor } from '@theranzanydv/rte-kit/react';
import { presets } from '@theranzanydv/rte-kit';

function Composer({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  const { ref, instance, pending } = useRichTextEditor({ preset: presets.post, value, onChange });
  return <div ref={ref} />;
}
```

### Focus with React Hook Form

`instanceRef` gives you the instance, so a form library can focus the editor on a validation error. `field` is what `Controller` or `useController` hands you:

```tsx
import { RichTextEditor } from '@theranzanydv/rte-kit/react';
import { presets } from '@theranzanydv/rte-kit';

function BodyField() {
  return (
    <RichTextEditor
      preset={presets.article}
      value={field.value}
      onChange={field.onChange}
      onBlur={field.onBlur}
      attributes={{ 'aria-labelledby': labelId, 'aria-invalid': String(!!error) }}
      instanceRef={(i) => field.ref(i ? { focus: () => i.focus() } : null)}
    />
  );
}
```

`attributes` land on the editable textbox, which is where the label and the error state belong, and a changed `aria-invalid` reaches it on the next render. A `<label for>` cannot name a contenteditable element, so use `aria-labelledby`. The `id` is read once, when the editor is created.

## Next.js

`@theranzanydv/rte-kit/renderer/react` has no directive and no hooks, so `<RichText>` renders in a server component. Hand it your own link and image components:

```tsx
// rich-text.tsx, a server component
import Image from 'next/image';
import Link from 'next/link';
import { RichText } from '@theranzanydv/rte-kit/renderer/react';
import { presets, type RteNode } from '@theranzanydv/rte-kit/renderer';

// The hosts in next.config images.remotePatterns
const OPTIMIZABLE = new Set(['images.example.com']);
function canOptimize(src: string) {
  if (src.startsWith('/')) return true;
  try {
    return OPTIMIZABLE.has(new URL(src).hostname);
  } catch {
    return false;
  }
}

export function Content({ json }: { json: RteNode }) {
  return (
    <RichText
      content={json}
      preset={presets.article}
      components={{
        a: ({ href, target, rel, title, children }) => (
          <Link href={href} target={target} rel={rel} title={title}>
            {children}
          </Link>
        ),
        img: ({ src, alt, title, width, height, loading }) =>
          width && height && canOptimize(src) ? (
            <Image src={src} alt={alt} title={title} width={width} height={height} loading={loading} />
          ) : (
            <img src={src} alt={alt} title={title} width={width} height={height} loading={loading} decoding="async" />
          ),
      }}
    />
  );
}
```

- `next/image` throws or answers 400 for a host that is not in `remotePatterns`. The `img` component above falls back to a native `<img>` with the same attributes for such hosts and for images with no stored size.
- Functions do not cross the server-to-client boundary. A client component that renders `<RichText>` builds its own `components` and `isNumericCell` inside the client module.
- Call `prepare(json, { preset, headingIds })` once on the server to get the document and its table of contents from one pass, then give `prepared` to `<RichText content={prepared}>` and `prepared.outline` to your outline.
- Callback props for the editor (`onChange`, `notify`, `upload`) must come from a client module.

## Browser coverage

EXIF orientation, WebP encoding and `OffscreenCanvas` in `/compress` are verified on Chromium only. Safari and Firefox are checked by hand before 1.0, so do not rely on identical results there until then.

## License

MIT. See `LICENSE`.
