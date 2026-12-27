# Reading migration summaries

The [migration workflow](../.github/workflows/migrations.yml) runs
[the reporter](../scripts/summarize_migrations.py) with `if: always()`.
Read the status first, then inspect the failed step. The table inventories
the checkout. It never queries the database or proves which SQL ran.

| Summary field | Source and interpretation |
| --- | --- |
| Target | Fixed rows for `services/indexer/migrations` and `services/dm-relay/migrations`, relative to the working directory. |
| Starting Version / Ending Version | First and last names after sorting direct `*.sql` matches lexically. No SQL or numeric version validation. A name like `draft.sql` counts and can sort last. |
| Total Migrations | Match count. An empty directory gives zero and `none` for both versions. A missing directory gives zero and `missing`. Neither changes the status. |
| Total Elapsed Time / Elapsed Time | Current whole Unix seconds minus `START_SECONDS` (workflow start marker `MIGRATION_START_SECONDS`). Repeated for each row. Empty or non-digit input gives `N/A`. Future timestamps give negative durations. |
| Overall Status / Outcome | Both `RUN_STATUS` (suite) and `VERIFY_STATUS` (indexer count of at least 20) must equal `success` after lowercasing. Unset values default to success. Empty, skipped, cancelled or whitespace-padded values fail. Both rows inherit the same result. |

A nonempty `GITHUB_STEP_SUMMARY` selects a UTF-8 append destination.
Otherwise the report goes to stdout. A write error can exit nonzero.
The workflow separately appends a timing report if present.

## Reproduce the report without running migrations

From the root, use Python 3 and a temporary directory. These examples only
create empty filenames and render Markdown. The excerpts omit the shared
artifact links and security footer.

```bash
report="$PWD/scripts/summarize_migrations.py"
(
  work=$(mktemp -d) || exit 1
  cd "$work" || exit 1
  unset GITHUB_STEP_SUMMARY
  mkdir -p services/{indexer,dm-relay}/migrations
  touch services/indexer/migrations/{001,002}.sql
  START_SECONDS='' RUN_STATUS=success VERIFY_STATUS=success python3 "$report"
  echo "exit $?"
  rmdir services/dm-relay/migrations
  START_SECONDS=bad RUN_STATUS=success VERIFY_STATUS=failure python3 "$report"
  echo "exit $?"
)
```

### Successful inputs

```text
## Database Migration Execution Summary

**Overall Status:** ✅ SUCCESS
**Total Elapsed Time:** N/A

| Target | Starting Version | Ending Version | Total Migrations | Elapsed Time | Outcome |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `indexer` | `001.sql` | `002.sql` | 2 | N/A | ✅ SUCCESS |
| `dm-relay` | `none` | `none` | 0 | N/A | ✅ SUCCESS |
```

Exit 0. The supplied outcomes simulate a pass. Two files would fail the real workflow count gate.

### Failed count verification

```text
## Database Migration Execution Summary

**Overall Status:** ❌ FAILED
**Total Elapsed Time:** N/A

| Target | Starting Version | Ending Version | Total Migrations | Elapsed Time | Outcome |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `indexer` | `001.sql` | `002.sql` | 2 | N/A | ❌ FAILED |
| `dm-relay` | `missing` | `missing` | 0 | N/A | ❌ FAILED |
```

Exit 0. The failure comes from VERIFY_STATUS. The missing relay directory changes only its inventory. Use the workflow step outcomes to gate deployment.
