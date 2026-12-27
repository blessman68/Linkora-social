#!/usr/bin/env bash
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOBILE_DIR="$ROOT_DIR/apps/mobile"
FAILED=0

cd "$MOBILE_DIR"
for platform in ios android; do
  output="dist/$platform"
  rm -rf "$output"
  echo "== $platform export =="
  if pnpm exec expo export --platform "$platform" --output-dir "$output" --non-interactive >"/tmp/linkora-$platform.log" 2>&1; then
    echo "$platform: PASS"
  else
    status=$?
    echo "$platform: FAIL"
    cat "/tmp/linkora-$platform.log"
    FAILED=1
  fi
done

exit "$FAILED"
