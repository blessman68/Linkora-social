# Inspecting a release in progress

Run [`bash scripts/release.sh`](../scripts/release.sh) from the repository root.
Use a clean checkout with the intended history and tags available locally.
The script uses `set -e` with no rollback. An interruption can leave any
completed operation in place.

| Phase | Prerequisites and checks | Effects and possible stopping point |
| --- | --- | --- |
| 1. Inspect | Git checkout, Bash, grep and sed. The script calls `git rev-parse --git-head` and checks `git status --porcelain`. | Dirty status stops the run. Reads the first matching contract and root versions. A mismatch only warns. |
| 2. Prompt | Enter three numeric components such as `0.2.1`. | No writes. Rejects empty or malformed input, a locally resolvable `v<version>`, or the current contract version. A lower version can pass. No remote lookup. |
| 3. Edit | Writable [contract manifest](../packages/contracts/contracts/linkora-contracts/Cargo.toml) and [root manifest](../package.json). | Runs `sed -i.bak` on Cargo.toml first, then package.json, removing each backup immediately. Look for partial edits and leftover `.bak` files. No lockfile update. |
| 4. Generate | Node, npx and conventional-changelog. npx may fetch packages and update its cache. | Creates a header if CHANGELOG.md is absent, then rewrites it in place with [the config](../changelog.config.cjs) or the conventionalcommits preset if absent. Inspect the generated version heading because the script does not pass the entered version to the CLI. |
| 5. Commit | Git identity and successful local hooks. | Stages CHANGELOG.md then runs `git add -A`, including unrelated changes made since phase 1. A failure can leave staged files. Success creates `Release <version>`. |
| 6. Tag | Successful commit and available tag name. | Creates an annotated local `v<version>` at HEAD. If tagging fails the commit remains. |
| 7. Print instructions | Successful tag. | Prints review, push and GitHub release instructions. The script ends without pushing or creating a GitHub release. |

**Current manifest caveat.** Root package.json has no version field. The
substitution can report success without adding one. Inspect the diff before
relying on the two versions being in sync.

## Inspect a simulated interruption without publishing

Run this Bash block from a clean repository root. Sourcing the script skips
`main`. Only the two editing helpers run in the disposable clone, which has
no remote after setup. The example stops before npx, staging, commits or tags.

```bash
scratch=$(mktemp -d)
git clone --no-local --no-tags . "$scratch/repo" &&
(
  set -e
  cd "$scratch/repo"
  git remote remove origin
  source scripts/release.sh
  base=$(git rev-parse HEAD)
  update_contract_version 0.0.999
  update_root_version 0.0.999
  # Stop here, before generate_changelog.
  git status --short
  git diff -- packages/contracts/contracts/linkora-contracts/Cargo.toml package.json
  git diff --cached --stat
  git log --oneline "$base"..HEAD
  git tag --list v0.0.999
)
```

Expect only an unstaged Cargo.toml change from `0.2.0` to `0.0.999` on this
revision. The staged diff, new commit list and matching tag list are empty.
Discard the temporary clone at `$scratch/repo` after inspection.

For a later interruption, inspect `git diff --cached` before committing.
A clean working tree can also mean the commit succeeded. Compare
`git show --stat HEAD` and `git tag --points-at HEAD` before deciding whether
only the tag is missing. Avoid rerunning the whole script over partial work.

## Publication boundary

The printed `git push && git push --tags` would push configured refs and
then **all local tags** if the first push succeeds. Check the destination
and intended tag first. Remote tag pushes can trigger
[image publication](../.github/workflows/publish-images.yml) for `v*` and
[Docker releases](../.github/workflows/release-docker.yml) for `v*.*.*`.
Check both remote refs and workflow runs after an interrupted push.
Creating a GitHub release is a separate maintainer action.
