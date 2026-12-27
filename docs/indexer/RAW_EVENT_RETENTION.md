# Inspect raw event retention

[Migration 012](../../services/indexer/migrations/012_raw_events_partitioned.sql)
partitions `public.raw_events` by ledger sequence. For example,
`raw_events_p0_1000000` covers ledgers 0 through 999,999. The migration seeds
ten million-ledger buckets and a default catch-all. Month changes have no
effect on eligibility.

## Predict the next cycle

The [indexer](../../services/indexer/src/index.ts) starts the
[retention manager](../../services/indexer/src/retention.ts) on startup and
stops it on shutdown. It schedules ticks with node-cron in the process time
zone, by default at five minutes past each hour (`RAW_EVENTS_RETENTION_CRON=5 * * * *`).
Startup itself does not trigger a sweep.

1. Read the highest processed cursor across contracts, falling back to zero.
   Skip an unpartitioned parent. For size S (`RAW_EVENTS_PARTITION_SIZE`,
   default 1,000,000), prepare the next bucket starting at
   `(floor(cursor / S) + 1) * S`. Match the migration size.
2. List attached children named `raw_events_p<lo>_<hi>` with numeric bounds.
   Ignore default and custom names. Use the larger of cursor and greatest
   named hi as head, including empty future buckets.
3. Subtract `RAW_EVENTS_RETENTION_LEDGERS` (default 4,000,000) from head.
   If the result is nonpositive, keep everything. Otherwise only consider
   **hi + S < cutoff**. Equality stays. Any null `processed_at` blocks removal.
4. Detach eligible partitions and drop them unless `RAW_EVENTS_ARCHIVE_ONLY=true`,
   which leaves standalone tables. Verify actual outcomes in the catalog.
   On PostgreSQL 14+ the manager requests concurrent detach, which PostgreSQL
   disallows with an attached default partition. Check logs for
   `failed to remove old partition`. The manager skips failures without retrying
   a plain detach in that cycle.

## January 31 to February 1

Assume default settings, successful detach operations, and no default child
attached in this example. Write M for one million ledgers. At 23:05 the cursor
is 9,999,900. Preparing [10M,11M) sets head to 11M and cutoff to 7M.
Fully processed buckets ending at 1M through 5M leave. Suppose [2M,3M)
has one pending row, so it stays. [5M,6M) stays because 6M + 1M equals 7M.

At 00:05 the cursor reaches 10,000,620. Preparing [11M,12M) moves cutoff
to 8M. Now [5M,6M) leaves if processed. **Remaining** are [2M,3M) if
still pending and all six buckets from [6M,7M) through [11M,12M).
An attached default child is never selected for removal.

## Inspect without changing data

These queries show current bounds (including empty children) and activity in
one example range. Adjust the range and compare the cursor to the prior tick.

```sql
SELECT processed_cursor FROM indexer_cursor ORDER BY processed_cursor DESC LIMIT 1;

SELECT c.relname, pg_get_expr(c.relpartbound, c.oid) AS bounds
FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
WHERE i.inhparent = 'public.raw_events'::regclass
ORDER BY c.relname;

SELECT tableoid::regclass AS child, min(ledger_sequence), max(ledger_sequence),
       count(*) AS events, count(*) FILTER (WHERE processed_at IS NULL) AS pending
FROM public.raw_events
WHERE ledger_sequence >= 2000000 AND ledger_sequence < 3000000
GROUP BY tableoid;

SELECT to_regclass('public.raw_events_p5000000_6000000') AS still_exists;
```

A table absent from the child list but still present by name may be archived.
Confirm expiry with detach/drop logs. For missing events inside retained bounds,
check the default child, cursor progress and upstream contract events. A ledger
without matching events can legitimately have no rows.
