# Turbo Remote Cache Setup

Turbo remote caching is configured to use [Vercel Remote Cache](https://turbo.build/repo/docs/core-concepts/remote-caching).
When cache hits occur for unchanged packages, CI build time is reduced significantly (>40% for typical runs).

## Required GitHub Actions Secrets

Add these secrets to the repository at **Settings → Secrets and variables → Actions**:

| Secret                             | Description                                                                                                 |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `TURBO_TOKEN`                      | Vercel access token with remote cache read/write permissions. Generate at https://vercel.com/account/tokens |
| `TURBO_TEAM`                       | Your Vercel team slug (e.g. `my-org`) or leave blank for personal accounts                                  |
| `TURBO_REMOTE_CACHE_SIGNATURE_KEY` | An arbitrary secret string used to sign cached artifacts. Generate with `openssl rand -hex 32`              |

## How It Works

1. On each CI run, Turbo computes a hash of each task's inputs (source files, env vars, dependencies).
2. If a matching cache entry exists in the remote cache, the task output is restored directly — no rebuild needed.
3. The `TURBO_REMOTE_CACHE_SIGNATURE_KEY` ensures only your CI can write signed artifacts, preventing cache poisoning.
4. Cache hit ratio is surfaced in the **Show Turbo cache summary** step of the `js-ci` job.

## Local Development

For unexpected rebuilds, see [Investigate cache misses](#investigate-cache-misses).

To use the remote cache locally, authenticate with Vercel:

```bash
npx turbo login
npx turbo link
```

Or set the environment variables manually:

```bash
export TURBO_TOKEN=<your-token>
export TURBO_TEAM=<your-team-slug>
```

Then run any turbo task as normal:

```bash
pnpm build
pnpm test
pnpm lint
```

## Self-Hosted Alternative

If you prefer a self-hosted remote cache instead of Vercel, replace the Vercel token with credentials for a compatible cache server (e.g., [ducktape](https://github.com/Tapico/turborepo-remote-cache) or a custom HTTP cache endpoint) and set:

```bash
export TURBO_API=https://your-cache-server.example.com
export TURBO_TOKEN=<your-server-token>
export TURBO_TEAM=<team-name>
```

Update the workflow env vars accordingly.

## Investigate cache misses

From the repository root with dependencies installed and `jq` available, compare
two local dry-run summaries. These commands compute keys without running builds
or accessing the remote cache. Keep the summaries outside the workspace so they
cannot become inputs. Start with a clean copy of the tracked file.

```bash
probe=$(mktemp -d)
(
  set -e
  file=packages/reputation/src/scorer.ts
  git diff --quiet HEAD -- "$file" || exit 1
  cp "$file" "$probe/original"
  trap 'cp "$probe/original" "$file"' EXIT
  pnpm exec turbo run build --dry=json --cache=local:rw > "$probe/before.json"
  printf '\n// Cache probe\n' >> "$file"
  pnpm exec turbo run build --dry=json --cache=local:rw > "$probe/after.json"
)

for run in before after; do
  jq -S '{globalCacheInputs, tasks: [.tasks[] |
    {taskId, hash, inputs, dependencies, envMode, environmentVariables,
     outputs, excludedOutputs, cacheEnabled: .resolvedTaskDefinition.cache}]
    | sort_by(.taskId)}' "$probe/$run.json" > "$probe/$run.keys"
done
diff -u "$probe/before.keys" "$probe/after.keys"
```

A diff exit code of 1 means the summaries differ. With the current workspace,
expect two changed keys, both misses unless those exact keys were cached earlier.

- `@linkora/reputation#build` has a new digest for `src/scorer.ts` in `inputs`.
- `@linkora/indexer#build` inherits that change through `^build` in
  [turbo.json](../turbo.json) and the workspace dependency in
  [services/indexer/package.json](../services/indexer/package.json).
  Its own source digests stay the same.
- `@linkora/search#build` and the other unrelated builds retain their keys.
  Existing local entries remain reusable.

For a real investigation, capture the same summaries on either side of the
suspected change. If many keys move, compare `globalCacheInputs` first. Then
check each task's file digests and upstream keys. Compare `envMode` and
`environmentVariables` for declared, configured and framework-inferred variables.
The root config currently declares no `env` or `globalEnv`. Pass-through values
do not invalidate a key, so declare any variable that changes build output.

If the key matches, inspect the raw task's `cache.status` and whether caching
is enabled. A missing local entry can still miss with an unchanged key. For a
hit with missing artifacts, compare `outputs` and `excludedOutputs` with the
files the build writes relative to its package directory. For example, the
indexer resolves `dist/**` among its output globs. Files outside the resolved
globs will not be restored. Dry runs predict reuse and do not populate the cache.
