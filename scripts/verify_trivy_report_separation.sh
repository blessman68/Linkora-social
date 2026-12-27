#!/usr/bin/env bash
#
# Verifies that Trivy scan results are published separately per container
# image and stay distinguishable within a single run, even when the scan for
# another image fails.
#
# Two modes:
#
#   Local (default) — builds the two fixture images under
#   tests/fixtures/scan-fixtures, scans each one with the Trivy CLI using the
#   same image+revision report keys as .github/workflows/trivy-scan.yml, makes
#   the scan-fixture-b CRITICAL gate fail on purpose (the failing case), and
#   then asserts that BOTH reports exist, carry different names, and each
#   describes its own image.
#
#   --sanitize-only — skips building/scanning and only runs the assertions
#   against reports already produced by the workflow's fixture-scan matrix legs
#   (the download-artifact layout: <reports-dir>/<artifact-name>/<report>.json).
#
# Local mode requires `docker` and `trivy` on PATH. The script never prints
# image digests or filesystem paths from the reports; only artifact names,
# image references, and vulnerability counts are emitted (sanitized output).
#
# Usage:
#   scripts/verify_trivy_report_separation.sh [--revision <rev>]
#   scripts/verify_trivy_report_separation.sh --sanitize-only \
#       --reports-dir fixture-reports [--revision <rev>]

set -euo pipefail

FIXTURE_ROOT="tests/fixtures/scan-fixtures"
FIXTURES=(scan-fixture-a scan-fixture-b)
FAILING_FIXTURE="scan-fixture-b"   # leg whose CRITICAL gate fails in the same run
WORKDIR=".trivy-verify"

MODE="local"
REPORTS_DIR=""
REVISION="$(git rev-parse --short HEAD 2>/dev/null || echo local)"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --sanitize-only) MODE="sanitize" ;;
    --reports-dir)   REPORTS_DIR="${2:?--reports-dir requires a value}"; shift ;;
    --revision)       REVISION="${2:?--revision requires a value}"; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

log() { printf '[verify] %s\n' "$*"; }

image_for() { printf 'linkora/%s' "$1"; }

image_key() { image_for "$1" | tr '/' '-'; }

json_escape() { python3 -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$1"; }

assert_report_describes_image() {
  # $1: report file, $2: expected image reference ("<image>:ci-<revision>")
  local report="$1" expected="$2"
  local artifact_name
  artifact_name="$(python3 - "$report" <<'PY'
import json, sys
with open(sys.argv[1]) as fh:
    data = json.load(fh)
print(data.get("ArtifactName", ""))
PY
)"
  if [ "$artifact_name" != "$expected" ]; then
    log "FAIL ${report##*/} describes '${artifact_name}', expected '${expected}'"
    return 1
  fi
  log "PASS ${report##*/} describes ${artifact_name}"
}

summarize_report() {
  # Sanitized summary: severity counts only, no digests or local paths.
  python3 - "$1" <<'PY'
import json, sys
from collections import Counter

with open(sys.argv[1]) as fh:
    data = json.load(fh)
counts = Counter()
for result in data.get("Results") or []:
    for vuln in result.get("Vulnerabilities") or []:
        counts[vuln.get("Severity", "UNKNOWN")] += 1
print("    severities: " + (", ".join(f"{k}={v}" for k, v in sorted(counts.items())) or "none"))
PY
}

assert_reports_distinguishable() {
  # $@: report files (expected: exactly two, one per fixture image)
  local reports=("$@")
  local failures=0

  if [ "${#reports[@]}" -ne 2 ]; then
    log "FAIL expected 2 reports (one per fixture image), found ${#reports[@]}"
    failures=$((failures + 1))
  fi

  local report
  for report in "${reports[@]}"; do
    if [ ! -s "$report" ]; then
      log "FAIL report ${report##*/} is missing or empty"
      failures=$((failures + 1))
      continue
    fi
    if ! grep -q -- "${REVISION}" <<<"${report##*/}"; then
      log "FAIL report ${report##*/} is not keyed by revision ${REVISION}"
      failures=$((failures + 1))
    fi
  done

  if [ "${#reports[@]}" -ge 2 ] && cmp -s "${reports[0]}" "${reports[1]}"; then
    log "FAIL reports are byte-identical; one image's findings would mask the other's"
    failures=$((failures + 1))
  fi

  local fixture
  for fixture in "${FIXTURES[@]}"; do
    local expected_tag
    expected_tag="$(image_for "$fixture"):ci-${REVISION}"
    local matched=0
    for report in "${reports[@]}"; do
      if grep -q -- "$(image_key "$fixture")" <<<"${report##*/}" \
         && assert_report_describes_image "$report" "$expected_tag"; then
        matched=1
      fi
    done
    if [ "$matched" -ne 1 ]; then
      log "FAIL no report keyed to image $(image_for "$fixture") at revision ${REVISION}"
      failures=$((failures + 1))
    fi
  done

  for report in "${reports[@]}"; do
    log "report ${report##*/}"
    summarize_report "$report"
  done

  if [ "$failures" -gt 0 ]; then
    log "FAIL ${failures} assertion(s) failed"
    return 1
  fi
  log "PASS both per-image reports retained and distinguishable in the same run"
  return 0
}

run_local_verification() {
  command -v docker >/dev/null 2>&1 || { log "docker not found on PATH"; exit 1; }
  command -v trivy  >/dev/null 2>&1 || { log "trivy not found on PATH";  exit 1; }

  mkdir -p "$WORKDIR"

  local fixture
  for fixture in "${FIXTURES[@]}"; do
    local tag
    tag="$(image_for "$fixture"):ci-${REVISION}"
    log "building fixture image ${tag}"
    docker build --quiet --tag "$tag" "${FIXTURE_ROOT}/${fixture}"
  done

  local reports=()
  local critical_failed=0
  for fixture in "${FIXTURES[@]}"; do
    local tag report
    tag="$(image_for "$fixture"):ci-${REVISION}"
    report="${WORKDIR}/trivy-scan-$(image_key "$fixture")-${REVISION}-report.json"

    # CRITICAL gate, mirroring the workflow: failure is recorded but never
    # stops report generation for this or the other image.
    if [ "$fixture" = "$FAILING_FIXTURE" ]; then
      if trivy image --quiet --severity CRITICAL --ignore-unfixed --exit-code 1 "$tag" >/dev/null 2>&1; then
        log "FAIL ${fixture} CRITICAL gate unexpectedly passed; cannot demonstrate failing case"
        critical_failed=1
      else
        log "PASS ${fixture} CRITICAL gate failed (intended failing case)"
      fi
    else
      trivy image --quiet --severity CRITICAL --ignore-unfixed --exit-code 1 "$tag" >/dev/null 2>&1 \
        || true
      log "PASS ${fixture} CRITICAL gate evaluated"
    fi

    # Full report keyed by image + revision — always produced.
    trivy image --quiet --format json --output "$report" "$tag"
    reports+=("$report")
  done

  assert_reports_distinguishable "${reports[@]}"

  if [ "$critical_failed" -ne 0 ]; then
    exit 1
  fi
}

run_sanitize_verification() {
  if [ -z "$REPORTS_DIR" ] || [ ! -d "$REPORTS_DIR" ]; then
    log "FAIL --reports-dir missing or not a directory: ${REPORTS_DIR:-<unset>}"
    exit 1
  fi

  # download-artifact layout: <reports-dir>/<artifact-name>/<report>.json
  local reports=()
  local report
  while IFS= read -r report; do
    reports+=("$report")
  done < <(find "$REPORTS_DIR" -type f -name 'trivy-scan-*-report.json' | sort)

  assert_reports_distinguishable "${reports[@]}"
}

if [ "$MODE" = "sanitize" ]; then
  run_sanitize_verification
else
  run_local_verification
fi
