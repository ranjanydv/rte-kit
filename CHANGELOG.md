# Changelog

All notable changes are listed here, newest first. This file is edited by hand when a release is cut. Versions follow semver.

## 0.1.2 (2026-12-07)

No code changes. The README now says to switch dark mode with a CSS rule and not with an inline `color-scheme` (Vite's default build target lowers `light-dark()`), warns that a global element rule such as `button { … }` restyles the toolbar, and links the new Vite and React example.

## 0.1.1 (2026-12-02)

No code changes. The first version published by the release workflow through npm trusted publishing, so it carries a provenance statement that links the tarball to its GitHub build.

## 0.1.0 (2026-12-02)

First release. It goes out on the `next` tag; `latest` follows once the package has run in the host apps for a release cycle.

### Added

- `@theranzanydv/rte-kit`: the vanilla editor (`createEditor`, `toExtensions`, the four presets and their types, and the `hasVisibleText`, `visibleTextLength`, `plainTextToHtml` and `escapeHtml` helpers).
  - Toolbar, text bubble menu, image menu, table menu, link popover and fullscreen, all in plain DOM with your own icons and labels.
  - Keyboard use: one Tab stop for the whole toolbar, arrow keys inside it, Alt+F10 to reach the contextual menus, and Escape closing the innermost popup before fullscreen.
  - Safe by default: links and images are checked on load, paste, commands and upload, and stored JSON that does not fit the preset is trimmed or refused rather than replacing the document.
  - Value sync that never emits on mount or on `setEditable`, ignores its own echo, and replaces foreign values without an undo step.
  - Image upload by picker, paste and drop, with a placeholder that follows the text, ordered insertion, progress, cancel and a live pending count.
  - No injected `<style>` element, so a strict `style-src` works.
- `@theranzanydv/rte-kit/renderer`: `prepare` and `renderToHtml`. JSON to HTML with no DOM, heading ids and a table of contents, and the same link and image checks as the editor. It runs in Node, on edge runtimes and in browsers.
- `@theranzanydv/rte-kit/renderer/react`: `<RichText>`, the same output as React elements, safe in server components, with your own `a`, `img`, `heading` and `table` components.
- `@theranzanydv/rte-kit/react`: `<RichTextEditor>` and `useRichTextEditor` as a client module, with `instanceRef` for form libraries and React nodes as icons through the component.
- `@theranzanydv/rte-kit/html`: `htmlToJson`, the editor's HTML parse without an editor. A server passes in its own DOM window.
- `@theranzanydv/rte-kit/upload`: the upload adapter types and `multipartPost` (progress, abort, and a `discard` hook for files that were never inserted).
- `@theranzanydv/rte-kit/compress`: `compressImage`. EXIF orientation, header-based sizing for camera JPEGs, WebP output with a JPEG fallback, and a decode queue.
- `@theranzanydv/rte-kit/styles.css`: styles with `--rte-*` tokens, light, dark and forced colors, and rules that any host rule overrides.
- Zero runtime dependencies. The TipTap packages, `react` and `react-dom` are optional peers.

### Notes

- `useRichTextEditor` takes string, `Element` or function icons only, because a hook cannot render the portals that React-node icons need. `<RichTextEditor>` takes all four.
- `attributes` can change after create through `setOptions` and `<RichTextEditor>` re-renders, so `aria-invalid` follows validation. Its `id` is read once.
- Browser floor: Chrome and Edge 123, Firefox 125, Safari 17.5 and iOS Safari 18.3.
- EXIF orientation, WebP encoding and `OffscreenCanvas` in `/compress` are verified on Chromium only.
