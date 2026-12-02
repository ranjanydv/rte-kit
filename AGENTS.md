# RTE kit: working rules

The package is `@theranzanydv/rte-kit`. `docs/PLAN.md` is the spec; read the section for the milestone you touch.
Milestone M1 (presets, renderer, scripts) is in this repo. Later entries (`.`, `/react`, `/html`, `/upload`, `/compress`,
`/styles.css`) are added to `package.json` `exports` only when their milestone ships.

## Machine limits (a bare build or test run has frozen this box)

Run every heavy command in a capped user scope, one at a time. `MemorySwapMax=0` turns a freeze into one killed process.
A bare `Killed` or exit 137 means the cap was hit: raise `MemoryMax` by 2G and retry.

```sh
# tests
systemd-run --user --scope --quiet -p CPUQuota=400% -p MemoryMax=6G -p MemorySwapMax=0 -- pnpm vitest run --maxWorkers=4
# build, checks, installs, vite
systemd-run --user --scope --quiet -p CPUQuota=800% -p MemoryMax=10G -p MemorySwapMax=0 -- pnpm build
```

Read a gate's exit code directly (`PIPESTATUS` through a pipe, never `| head`). A check counts only after its positive
control has been seen to fail: `node scripts/controls.mjs` plants a bad input for the gates listed under `pnpm check:controls` and requires each to reject it.

## Schema rule (D8)

Files in `src/schema/` (`types`, `presets`, `url`, `prune`) have **no runtime imports**: no packages, no sibling files, no
`node:`. The only allowed import is `import type` from a sibling schema file, which is erased. The renderer reads them, and a
renderer-only install must not pull in `@tiptap`. `prune.ts` therefore takes what a preset allows as an argument (`Shape`,
built by `shapeOf` in `src/renderer/policy.ts`). `node scripts/check-schema.mjs` enforces this. Only `to-extensions.ts`
(M2) may import TipTap.

## Checks

| Command | What it proves |
|---|---|
| `pnpm typecheck` | `tsc` for the whole repo, and again for `src/schema` + `src/renderer` with no DOM lib |
| `pnpm test` | vitest, `node` and `jsdom` projects |
| `pnpm build` | tsdown, then `scripts/check-dist.mjs` (per-entry forbidden specifiers, directive rules), `scripts/size.mjs` (budgets in `size.json`, `/html` excludes the files `.` already ships) and `scripts/node-import.mjs` (every entry imports in Node with no DOM globals) |
| `pnpm check` | typecheck, schema rule, the pack list (`scripts/check-pack.mjs`: only dist, README, LICENSE, CHANGELOG, package.json), publint, attw |
| `pnpm check:install` | `scripts/peer-install.mjs`: packs the tarball, installs it in `fixtures/renderer-only` with npm 11 and pnpm 10 |
| `pnpm check:bundle` | `scripts/bundle-scan.mjs`: Vite build of `fixtures/vite/renderer-bundle`, no editor code in the output, and the `styles.css` side-effect import survives tree-shaking |
| `pnpm check:controls` | check-dist, size, the pack list, the schema rule, the DOM-free typecheck and the bundle scan each reject a planted bad input (publint, attw and vitest have no planted control) |

## Code and git

- Comments are at most 3 lines and say why. Validate outside data once at the entry point, then trust the types.
- Ask before adding code for unlikely edge cases. No speculative options (D7).
- Size budgets in `size.json` are guardrails against leaks (editor code in the renderer), not targets. Never cut a check, a fix or a spec'd behaviour to save bytes; never keep dead code either.
- No git writes from agents (no add, commit, stash, checkout, reset, push). The owner commits and pushes.
- Versions come from the registry (`npm view`), never from memory.

## Modern Web Guidance (PLAN section 12.2)

Before writing or reviewing editor DOM, overlays, keyboard handling, focus, CSS, tokens, accessibility, upload UI,
compression, or browser-side URL and HTML handling, search and retrieve the guides with telemetry off, and cite the guide
ids in the change description (not in code comments). It does not apply to backend, CI, tsconfig, tests or tooling.

```sh
DISABLE_TELEMETRY=1 npx -y modern-web-guidance@latest search "<2-5 word query>" --skill-version 2026_11_26-0b45137d
DISABLE_TELEMETRY=1 npx -y modern-web-guidance@latest retrieve "<id>[,<id>]"
```

The browser target is Baseline Newly available (`.mwgrc`). Limited features ship only as progressive enhancement. No
polyfills (D1). Every delegated brief for UI, CSS or client-JS work tells the agent to run the guidance first and list the
ids it used.
