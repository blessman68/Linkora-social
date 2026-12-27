#!/usr/bin/env bash
set -euo pipefail

MANIFEST="${1:-}"
STAGING_HOST="${STAGING_HOST:-localhost}"
STAGING_USER="${STAGING_USER:-ubuntu}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-linkora-staging}"
REVISION_WINDOW_SECONDS="${REVISION_WINDOW_SECONDS:-60}"
REVISION_SAMPLE_INTERVAL_SECONDS="${REVISION_SAMPLE_INTERVAL_SECONDS:-10}"

[[ -n "$MANIFEST" && -f "$MANIFEST" ]] || {
  echo "::error::Expected release manifest is required." >&2
  exit 1
}

remote() {
  if [[ "$STAGING_HOST" == "localhost" ]]; then
    bash -c "$*"
  else
    ssh "${STAGING_USER}@${STAGING_HOST}" "$*"
  fi
}

expected=$(python3 - "$MANIFEST" <<'PY'
import json, sys
with open(sys.argv[1], encoding="utf-8") as f:
    manifest = json.load(f)
print(manifest.get("git", {}).get("commit", ""))
PY
)
services=$(python3 - "$MANIFEST" <<'PY'
import json, sys
with open(sys.argv[1], encoding="utf-8") as f:
    manifest = json.load(f)
print(" ".join(manifest.get("services", [])))
PY
)

[[ -n "$expected" && "$expected" != "unknown" ]] || {
  echo "::error::Release manifest does not contain an expected git revision." >&2
  exit 1
}

elapsed=0
consistent=false
observed=""
while [[ "$elapsed" -le "$REVISION_WINDOW_SECONDS" ]]; do
  observed_lines=()
  mismatches=()
  for service in $services; do
    container=$(remote "docker compose -p '$COMPOSE_PROJECT' ps -q '$service' 2>/dev/null | head -n1" || true)
    container=${container//$'\r'/}
    revision=""
    if [[ -n "$container" ]]; then
      revision=$(remote "docker inspect --format '{{ index .Config.Labels \"org.opencontainers.image.revision\" }}' '$container' 2>/dev/null" || true)
    fi
    revision=${revision//$'\r'/}
    observed_lines+=("$service=${revision:-unknown}")
    [[ "$revision" == "$expected" ]] || mismatches+=("$service")
  done
  observed=$(IFS=', '; echo "${observed_lines[*]}")
  echo "Revision observations at ${elapsed}s: ${observed}"

  if [[ ${#mismatches[@]} -eq 0 ]]; then
    consistent=true
    break
  fi
  [[ "$elapsed" -ge "$REVISION_WINDOW_SECONDS" ]] && break
  sleep "$REVISION_SAMPLE_INTERVAL_SECONDS"
  elapsed=$((elapsed + REVISION_SAMPLE_INTERVAL_SECONDS))
done

echo "Expected revision: $expected"
echo "Observed revisions: ${observed:-none}"
if [[ "$consistent" != "true" ]]; then
  echo "::error::Staging revisions did not converge to $expected within ${REVISION_WINDOW_SECONDS}s." >&2
  exit 1
fi
echo "Staging service revisions converged to the release manifest."
