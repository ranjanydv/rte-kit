# rte-kit playground and documentation

This static Vite app uses the published `@theranzanydv/rte-kit@0.1.2`. It has its own lockfile. No local package build, backend or credentials are required.

## Run locally

From the repository root with Node 24 and pnpm 12.9.1, run these commands one at a time.

```sh
cd website
systemd-run --user --scope --quiet -p CPUQuota=800% -p MemoryMax=10G -p MemorySwapMax=0 -- pnpm install --frozen-lockfile
systemd-run --user --scope --quiet -p CPUQuota=800% -p MemoryMax=10G -p MemorySwapMax=0 -- pnpm dev
```

Open the URL Vite prints. Use the header to switch between the playground, documentation and runnable examples. On a machine without systemd, the corresponding pnpm commands work directly.

- The playground keeps one in-memory draft per preset. A page reload clears all drafts. Changing toolbar, bubble menu or upload settings rebuilds the editor and clears undo history.
- Image files stay in the browser. The local adapter compresses supported files and stores data URLs in the draft. HTML and JSON views shorten large embedded images for display. Copy includes their full contents.
- **View code** gives you a React starter with your settings. For multipart uploads, see the [React example with a mock server](../examples/react).
- The docs open at `#docs`. The form, heading outline and table examples at `#examples` show the source of the components running on the page.

## Verify the production build

The browser check needs agent-browser and Chromium. CI uses agent-browser 0.45.0. Run these from `website/` after stopping the dev server.

```sh
systemd-run --user --scope --quiet -p CPUQuota=800% -p MemoryMax=10G -p MemorySwapMax=0 -- pnpm build
systemd-run --user --scope --quiet -p CPUQuota=400% -p MemoryMax=6G -p MemorySwapMax=0 -- pnpm check:browser
```

The test serves the production output under `/rte-kit/`, checks editing, switching presets, local images, copying JSON, dialog focus and the mobile layouts, then closes the browser and preview server.

## Publish

The [Website workflow](../.github/workflows/website.yml) checks pushes to main and pull requests that touch the site. It only deploys when run manually from main.

1. In the repository’s **Settings → Pages**, set **Source** to **GitHub Actions**.
2. Once the website changes are on main, open **Actions → Website → Run workflow** and select **main**.
3. Use the URL shown by the successful `github-pages` deployment. Check the image and reload a guide at `#docs/react` before sharing the link.

For another static host, serve the contents of `website/dist/`. Relative asset paths and hash navigation work under a project subdirectory without server rewrites.

## Credits

The sample photograph shows Alpe di Siusi in the Dolomites. [Giovanni Nicolini on Unsplash](https://unsplash.com/photos/XwAh7qef_v0) provided the [original image](https://images.unsplash.com/photo-1631044807448-4da5d04b836c) under the [Unsplash License](https://unsplash.com/license).

## Browser guidance

The site follows the repository’s Baseline Newly available target. Modern Web Guidance IDs used for this change include `html`, `css`, `js`, `responsive-design`, `typography`, `accessibility`, `color`, `dark-mode`, `icons`, `brand-consistent-forms`, `toolbar`, `dialog`, `copy-button`, `security`, `trusted-types` and `performance`.
