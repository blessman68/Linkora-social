#!/usr/bin/env bash
set -euo pipefail

fixtures=$(mktemp -d)
trap 'rm -rf "$fixtures"' EXIT
mkdir "$fixtures/sub"
check() { python3 "$(dirname "$0")/check-identifiers.py" "$fixtures"; }

echo '{"uid":"alpha","panels":[{"id":1}]}' > "$fixtures/a.json"
echo '{"uid":"beta","panels":[{"id":1}]}' > "$fixtures/sub/b.json"
check
echo "Panel ID reuse across dashboards passed"

cat > "$fixtures/sub/b.json" <<'JSON'
{"uid":"alpha","panels":[{"id":1},{"id":2,"type":"row","panels":[{"id":1}]}]}
JSON
if output=$(check 2>&1); then
  echo "Expected duplicate identifiers to fail" >&2
  exit 1
fi
output=${output//"$fixtures"/fixtures}
echo "$output"
grep -Fq "Duplicate dashboard UID 'alpha' at fixtures/a.json.uid and fixtures/sub/b.json.uid" <<< "$output"
grep -Fq "Duplicate panel ID 1 at fixtures/sub/b.json.panels[0].id and fixtures/sub/b.json.panels[1].panels[0].id" <<< "$output"
