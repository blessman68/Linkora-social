# Choosing a Make target

Run GNU Make from the checkout root (or use `make -C /path/to/Linkora-social build`).
For workspace commands use Node 20, pnpm 9.15.9 and `pnpm install --frozen-lockfile`
at the root. The [Makefile](../Makefile) delegates to [root scripts](../package.json)
or filters [workspace packages](../pnpm-workspace.yaml). Package scripts run
inside their package directories.

## Build

| Target | Root command | Work and prerequisites |
| --- | --- | --- |
| `build` | `pnpm build` → `turbo run build` | Builds dependencies first. Budget for local caches and outputs such as `dist/`, `.next/` and Rust `target/`. |

For [contracts](../packages/contracts/package.json), install Rust via rustup.
In `packages/contracts` the toolchain file selects Rust 1.84.0 and
`wasm32v1-none`. The build wrapper runs Cargo in release mode and catches
failures. Check for a skip message before relying on an artifact.

## Test and lint

| Target | Root command | Scope |
| --- | --- | --- |
| `test` | `pnpm test` → `turbo run test` | Workspace suites, including the contracts wrapper which can also report a skipped Cargo run. |
| `lint` | `pnpm lint` → `turbo run lint` | Workspace lint scripts. Both lint and test can build dependencies per [turbo.json](../turbo.json). |
| `test-services` | `pnpm --filter './services/*' test` | Direct service Jest scripts, bypassing Turbo's dependency builds. |

## Operations

| Target | Root command | Requirements and effects |
| --- | --- | --- |
| `dev` | `pnpm dev` → `turbo run dev` | Persistent watchers. Install cargo-watch for contracts, which run tests on changes. |
| `notification` | `pnpm --filter @linkora/notification dev` | ts-node in `services/notification`. Optional Redis and PostgreSQL URLs. |
| `search` | `pnpm --filter @linkora/search dev` | ts-node in `services/search`. Configure PostgreSQL via `DATABASE_URL`. |
| `media` | `pnpm --filter @linkora/media dev` | tsx watch in `services/media`. Reserve port 3003 by default. |
| `services` | `pnpm --filter './services/*' dev` | Selects all three above plus indexer, dm-relay and analytics-oracle. Configure local databases, Redis and RPC settings before starting workers that can write data. |
| `format` | `pnpm format` → `turbo run format` | Rewrites tracked files, including Rust via rustfmt. Review `git diff`. |
| `labels` | Git and sed resolve origin, then npx runs github-label-sync | **Changes GitHub labels** using [.github/labels.yml](../.github/labels.yml). Requires Git, a POSIX shell, sed, npx and a label-write capable GITHUB_TOKEN. Check `git remote get-url origin` first, especially on forks. |

Search and notification both default to 3002 when run directly. Use
`PORT=3004 make search` in a separate terminal alongside `make notification`.
Stop watchers with Ctrl+C. Stopping a worker leaves database writes intact.

## Preview before running

These are the effective recipe lines on stdout. A dry run stops before pnpm
expands package scripts.

```console
$ make -n build
pnpm build
$ make -n test-services
pnpm --filter './services/*' test
$ make -n services
pnpm --filter './services/*' dev
```

The first uses the root pipeline. The other two select the same directories
for a suite or long-running servers. GNU Make warns on stderr because five
service recipes appear twice. The last definitions win, including the single
wildcard above. For a labels preview use `make -n labels GITHUB_TOKEN=REDACTED`.
Make expands the token into printed commands even during a dry run.
