# rte-kit React example

A Vite + React 19 app that uses every feature of `@theranzanydv/rte-kit`. It installs the **published** package
(`0.1.1`) from npm, not the repo source, so it behaves like a real consumer project.

```sh
pnpm install
pnpm dev          # http://localhost:5173
pnpm build && pnpm preview
pnpm typecheck
```

## Pages

| Page | What it shows |
|---|---|
| Editor and renderer | `RichTextEditor` with JSON storage, a settings panel for every option, and the same JSON read by `<RichText>` with no editor. Preview, outline, HTML and JSON views. |
| Form | `useRichTextEditor` with the post preset and HTML storage, validation with `aria-*`, a character counter, `onFiles` attachments, `onModEnter`, and posts rendered with `htmlToJson` and `<RichText>`. |
| Convert and render | `htmlToJson`, the text helpers, and `renderToHtml` on hostile JSON. |

The settings panel covers: presets, editable, placeholder, toolbar (default, extended with a host item, minimal, off),
bubble, image and table menus, fullscreen, Spanish `labels` and `notify` messages, custom `icons` (React node, SVG
string, function), accent and radius tokens, light and dark themes, and the upload options. Options marked rebuild
create a new editor from the current content.

## Uploads

`server/mock-upload.ts` is a Vite plugin (dev and preview) that accepts `multipart` posts at `/api/upload`, stores files
in `.uploads/` (git-ignored) and returns `{ key: 'media/<uuid>.<ext>' }`. The documents store the **key**, and
`resolveSrc` in `src/upload.ts` maps it to `/uploads/<file>` for display. Query parameters `?delay=ms` and `?fail=1`
simulate a slow or failing server. The data URL target stores base64 in the document, which needs a preset with
`image: { dataUrls: true }`; no built-in preset allows it.

## Dark mode

The package colours use `light-dark()`. Vite's default build target lowers it to custom-property toggles that follow
only a `color-scheme` set in a stylesheet rule, so switch themes with a CSS rule (`:root[data-scheme='dark']` here,
or `.dark [data-rte-slot='root']`), not with an inline `style.colorScheme` from JavaScript.

Package rules use `:where()` (specificity 0), so host element rules like `button { … }` override them inside the editor.
Scope such rules away from `[data-rte-slot='root'] *`, as `src/app.css` does.

## Use a local build instead

To try an unreleased build, run `pnpm build && pnpm pack` in the repo root, then in this folder
`pnpm add ../../<the packed tarball>`.
