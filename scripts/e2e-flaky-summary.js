#!/usr/bin/env node
/**
 * Extracts retry outcomes from the Playwright JSON runner report and appends a
 * flaky-test table to the GitHub Actions job summary.
 *
 * A "flaky" test is one whose final outcome is green only because a retry
 * succeeded: Playwright marks it `flaky` in the report, and its results array
 * contains at least one failed attempt plus a later passed attempt with
 * `retry > 0`. The summary names each such test, its project, and its spec
 * file so a green rerun cannot hide the intermittent failure.
 *
 * Contract with CI:
 *   - This script NEVER exits non-zero. It runs with `if: always()` after the
 *     test step, so a red or green runner exit status stays exactly as the
 *     test step produced it; only summary text is added.
 *   - The report path is taken from argv[2], then $E2E_JSON_REPORT, then the
 *     default location written by apps/web/playwright.config.ts.
 *
 * Usage: node scripts/e2e-flaky-summary.js [path/to/test-results.json]
 */

"use strict";

const fs = require("fs");
const path = require("path");

const reportPath =
  process.argv[2] ||
  process.env.E2E_JSON_REPORT ||
  path.join("apps/web", "playwright-report", "test-results.json");

const lines = [];
const stdoutLines = [];

function emit(line) {
  // Everything goes to stdout for local runs and to the step summary file
  // when GitHub provides one, keeping both outputs identical.
  stdoutLines.push(line);
  lines.push(line);
}

function mdEscape(value) {
  return String(value ?? "").replace(/\|/g, "\\|");
}

function relativeFile(filePath) {
  if (!filePath) return "";
  const normalized = filePath.split(path.sep).join("/");
  const marker = "/apps/web/";
  const idx = normalized.lastIndexOf(marker);
  return idx === -1 ? normalized : normalized.slice(idx + marker.length);
}

function isFlaky(entry) {
  if (entry.status === "flaky") return true;
  const results = entry.results || [];
  const passedOnRetry = results.some((r) => r.status === "passed" && (r.retry || 0) > 0);
  const failedBeforePass = results.some((r) => r.status !== "passed" && r.status !== "skipped");
  return passedOnRetry && failedBeforePass;
}

function collectTests(report) {
  const entries = [];

  function walkSuites(suites, parentTitles) {
    for (const suite of suites || []) {
      const titles = parentTitles.concat(suite.title ? [suite.title] : []);
      for (const spec of suite.specs || []) {
        for (const testEntry of spec.tests || []) {
          entries.push({
            project: testEntry.projectName || "(unknown project)",
            file: spec.file || suite.file || "",
            title: spec.title,
            describePath: titles,
            status: testEntry.status,
            results: testEntry.results || [],
          });
        }
      }
      walkSuites(suite.suites, titles);
    }
  }

  walkSuites(report.suites, []);
  return entries;
}

function describeOutcome(entry) {
  // Outcome across attempts, e.g. "failed → passed (retry 1)".
  const ordered = (entry.results || [])
    .slice()
    .sort((a, b) => (a.retry || 0) - (b.retry || 0));
  if (!ordered.length) return entry.status || "unknown";
  return ordered
    .map((r) => (r.retry || 0) === 0 ? r.status : `${r.status} (retry ${r.retry})`)
    .join(" → ");
}

function fullTitle(entry) {
  const parts = entry.describePath.concat([entry.title]).filter(Boolean);
  return parts.join(" › ");
}

function summarize(reportPath, report) {
  const entries = collectTests(report);
  const flaky = entries.filter(isFlaky);
  const failing = entries.filter((e) => e.status === "unexpected");
  const passed = entries.filter((e) => e.status === "expected" && !isFlaky(e));
  const retriedButFailed = entries.filter(
    (e) =>
      e.status === "unexpected" &&
      (e.results || []).some((r) => (r.retry || 0) > 0)
  );
  const attempts = entries.reduce(
    (sum, e) => sum + (e.results || []).length,
    0
  );
  const retryAttempts = entries.reduce(
    (sum, e) => sum + (e.results || []).filter((r) => (r.retry || 0) > 0).length,
    0
  );

  emit("## Frontend E2E retry report");
  emit("");
  emit(`Source: \`${mdEscape(relativeFile(reportPath) || reportPath)}\``);
  emit("");
  emit("| Metric | Value |");
  emit("| --- | --- |");
  emit(`| Tests collected | ${entries.length} |`);
  emit(`| Passed without retry | ${passed.length} |`);
  emit(`| Flaky (passed only on retry) | ${flaky.length} |`);
  emit(`| Failed after all retries | ${failing.length} |`);
  emit(`| Total attempts | ${attempts} |`);
  emit(`| Retry attempts consumed | ${retryAttempts} |`);
  emit("");

  if (flaky.length) {
    emit("A green rerun concealed the failures below; each row passed only");
    emit("because a retry attempt succeeded.");
    emit("");
    emit("| Test | Project | Spec file | Attempts | Attempt outcomes |");
    emit("| --- | --- | --- | --- | --- |");
    for (const entry of flaky) {
      const attemptsUsed = (entry.results || []).length;
      emit(
        `| \`${mdEscape(fullTitle(entry))}\` | ${mdEscape(entry.project)} | ` +
          `\`${mdEscape(relativeFile(entry.file))}\` | ${attemptsUsed} | ` +
          `${mdEscape(describeOutcome(entry))} |`
      );
    }
  } else {
    emit("No flaky tests: every green test passed on its first attempt.");
  }
  emit("");

  if (retriedButFailed.length) {
    emit("Tests that were retried and still failed (job stays red as");
    emit("reported by the runner):");
    emit("");
    emit("| Test | Project | Spec file | Attempt outcomes |");
    emit("| --- | --- | --- | --- |");
    for (const entry of retriedButFailed) {
      emit(
        `| \`${mdEscape(fullTitle(entry))}\` | ${mdEscape(entry.project)} | ` +
          `\`${mdEscape(relativeFile(entry.file))}\` | ` +
          `${mdEscape(describeOutcome(entry))} |`
      );
    }
    emit("");
  }

  emit("_This summary never changes the runner exit status of the test step._");
}

function writeFallback(reason) {
  emit("## Frontend E2E retry report");
  emit("");
  emit(`Retry outcomes could not be extracted: ${reason}`);
  emit("");
  emit("_The job result keeps the runner exit status of the E2E test step._");
}

function main() {
  try {
    if (!fs.existsSync(reportPath)) {
      writeFallback(`Playwright JSON report not found at \`${reportPath}\`.`);
    } else {
      const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
      if (!report || !Array.isArray(report.suites)) {
        writeFallback("the JSON report has no `suites` array.");
      } else {
        summarize(reportPath, report);
      }
    }
  } catch (error) {
    writeFallback(`parsing failed with \`${error && error.message}\`.`);
  }

  const block = lines.join("\n") + "\n";
  process.stdout.write(stdoutLines.join("\n") + "\n");

  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (summaryFile) {
    try {
      fs.appendFileSync(summaryFile, block);
    } catch (error) {
      process.stdout.write(
        `Could not append to $GITHUB_STEP_SUMMARY: ${error && error.message}\n`
      );
    }
  }

  // Deliberately exit 0 in every branch to preserve the test step's status.
  process.exit(0);
}

main();
