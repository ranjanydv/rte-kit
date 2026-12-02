# Vanilla demo

Plain HTML, CSS and JS against the production build of `@theranzanydv/rte-kit`. No framework, no bundler at runtime, no CDN.
The editor is on the left and the renderer's output on the right, with Preview, JSON and HTML views.

## Run it

From the repo root:

```sh
pnpm build && node examples/vanilla/vendor.mjs && node examples/vanilla/serve.mjs
```

Open http://127.0.0.1:5173/ (`node examples/vanilla/serve.mjs 8080` picks another port).

- `pnpm build` writes `dist/`.
- `vendor.mjs` copies `dist/` and the TipTap and ProseMirror modules it imports into `examples/vanilla/vendor/` and writes
  `vendor/importmap.json`. `index.html` loads that map before `app.js`. The folder is generated and git-ignored.
- `serve.mjs` is a static server on `node:http` only.

## Images

Every preset rejects base64 `data:` images. `app.js` opts in for this demo only, with `image: { dataUrls: true }` on the preset it
passes to both `createEditor` and `renderToHtml`. The upload adapter reads the file with `FileReader` and resolves its data URL.
Use a real upload endpoint (see `multipartPost` in `/upload`) outside a demo.
