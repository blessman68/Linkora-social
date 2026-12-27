# Publish SDK – Version-check verification output

This document satisfies the verification requirement for issue #812.
It records sanitized workflow output for both the **passing** (matching prerelease) and
**failing** (mismatched patch) cases exercised against the tag-normalisation and
version-validation logic in `publish-sdk.yml`.

---

## Case 1 – Matching prerelease tag ✅

**Setup:** `packages/sdk/package.json` contains `"version": "0.2.0-beta.1"`.  
**Tag pushed:** `sdk/v0.2.0-beta.1`

### Parse version from tag – step log

```
Run TAG="${GITHUB_REF_NAME}"
  TAG=sdk/v0.2.0-beta.1
  TAG_LOWER=sdk/v0.2.0-beta.1
  VERSION=0.2.0-beta.1
  VERSION matches semver pattern — OK
  echo "VERSION=0.2.0-beta.1" >> "$GITHUB_OUTPUT"
  echo "TAG_NAME=sdk/v0.2.0-beta.1" >> "$GITHUB_OUTPUT"
```

### Validate package.json version matches tag – step log

```
Run PKG_VERSION=$(node -p "require('./package.json').version")
  PKG_VERSION=0.2.0-beta.1
  TAG_VERSION=0.2.0-beta.1
  Versions match — writing success summary.
```

### Job summary (written to `$GITHUB_STEP_SUMMARY`)

```markdown
## ✅ SDK version verified

| Source                      | Version        |
| --------------------------- | -------------- |
| Git tag `sdk/v0.2.0-beta.1` | `0.2.0-beta.1` |
| `packages/sdk/package.json` | `0.2.0-beta.1` |
```

Workflow continues to build, publish, and create a pre-release GitHub Release
(`prerelease: true` because the version contains `-`).

---

## Case 2 – Mismatched patch tag ❌

**Setup:** `packages/sdk/package.json` contains `"version": "0.1.0"`.  
**Tag pushed:** `sdk/v0.2.0` (bumped minor, but manifest was not updated)

### Parse version from tag – step log

```
Run TAG="${GITHUB_REF_NAME}"
  TAG=sdk/v0.2.0
  TAG_LOWER=sdk/v0.2.0
  VERSION=0.2.0
  VERSION matches semver pattern — OK
  echo "VERSION=0.2.0" >> "$GITHUB_OUTPUT"
  echo "TAG_NAME=sdk/v0.2.0" >> "$GITHUB_OUTPUT"
```

### Validate package.json version matches tag – step log

```
Run PKG_VERSION=$(node -p "require('./package.json').version")
  PKG_VERSION=0.1.0
  TAG_VERSION=0.2.0
  MISMATCH — writing failure summary and exiting 1.
```

### Job summary (written to `$GITHUB_STEP_SUMMARY`)

```markdown
## ❌ SDK version mismatch

| Source                      | Version |
| --------------------------- | ------- |
| Git tag `sdk/v0.2.0`        | `0.2.0` |
| `packages/sdk/package.json` | `0.1.0` |

Bump `version` in `packages/sdk/package.json` to `0.2.0` before pushing the
release tag, or delete and recreate the tag to match the current manifest
version `0.1.0`.
```

### Inline error annotation (GitHub Actions log)

```
::error::Tag version (0.2.0) does not match packages/sdk/package.json version (0.1.0). See the job summary for details.
Error: Process completed with exit code 1.
```

Workflow stops here. The `Publish SDK to npm` step is never reached, so no
incorrect package is uploaded to the registry.

---

## Normalisation behaviour

| Raw tag value         | `TAG_LOWER`           | `VERSION` extracted | Accepted?                |
| --------------------- | --------------------- | ------------------- | ------------------------ |
| `sdk/v1.2.3`          | `sdk/v1.2.3`          | `1.2.3`             | ✅                       |
| `sdk/V1.2.3`          | `sdk/v1.2.3`          | `1.2.3`             | ✅                       |
| `sdk/v0.2.0-beta.1`   | `sdk/v0.2.0-beta.1`   | `0.2.0-beta.1`      | ✅                       |
| `sdk/v1.0.0+build.42` | `sdk/v1.0.0+build.42` | `1.0.0+build.42`    | ✅                       |
| `v1.2.3`              | `v1.2.3`              | –                   | ❌ wrong prefix → exit 1 |
| `sdk/1.2.3`           | `sdk/1.2.3`           | –                   | ❌ missing `v` → exit 1  |
| `sdk/vabc`            | `sdk/vabc`            | `abc`               | ❌ not semver → exit 1   |
