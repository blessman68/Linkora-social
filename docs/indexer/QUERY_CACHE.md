# Indexer query cache

**Wiring matters.** The [API setup](../../services/indexer/src/api/index.ts)
calls `createFeedRouter(pg ?? db)` without a cache, so the feed bypasses Redis.
It passes `queryCache` to the profiles router, and the
[event listener](../../services/indexer/src/index.ts) also references
`queryCache`, but neither module declares or imports that variable.
An unresolved reference can prevent startup. The behavior below describes
the routers when supplied a [RedisQueryCache](../../services/indexer/src/cache.ts).

| GET under /api | Redis key | Source on miss | Expiry | Event invalidation |
| --- | --- | --- | --- | --- |
| [feed](../../services/indexer/src/api/routes/feed.ts) | `linkora:feed:viewer=<viewer>:limit=<limit>:<offset>` | Pool uses `getFeedPosts`. Database uses `getFeed` if available, otherwise `listPosts` with viewer block filtering. | 10 s | All feed pages on `post_created` or `post_deleted` |
| [profiles/:address](../../services/indexer/src/api/routes/profiles.ts) | `linkora:profile:<address>` | `db.getProfile(address)` | 60 s | All addresses on `profile_set` or `profile_deleted` |
| profiles/:address/creator-token | `creator-token:<contract>` | Stellar RPC simulations for name, symbol and decimals | 60 s | None |

The token route reads the profile directly and checks the contract and RPC
configuration even on a hit. Only metadata is shared by contract. Profile
invalidation leaves it intact. Reputation, profile search and other feed
routes bypass this cache.

## Three lookups from an empty cache

1. `GET /api/feed` loads the first page and stores the full response under
   `linkora:feed:viewer=all:limit=20:0`. These are the defaults.
2. `GET /api/feed?offset=20` loads a separate page under
   `linkora:feed:viewer=all:limit=20:20`. The key helper's cursor is the
   parsed offset. Using `?cursor=20` here would reuse page zero.
3. For a valid Stellar address A, `GET /api/profiles/A` looks up
   `linkora:profile:A` with A replaced by the full address. Even a null
   result can be cached, so a repeat can return 404 without another query.

A `PostCreated` event normalizes to `post_created` and schedules deletion
of both pages, leaving A cached. A `ProfileSet` schedules deletion of A
and every other profile. The listener starts these operations without waiting.
Each scans its prefix (`linkora:feed:*` or `linkora:profile:*`, COUNT 100)
and deletes matches until the scan cursor returns to zero. Reads can race
deletion. Other writes, including block changes, trigger neither sweep.

## If Redis is unavailable

Without a Redis URL, all three lookups go directly to their sources and
invalidation does nothing. With a failing client, a GET error or invalid
JSON logs a warning and runs the loader. Both offsets still query separately
and A still uses the database. A successful load attempts `SET ... EX`.
A failed SET logs a warning and returns the fresh value. Loader errors
propagate. Hits do not renew expiry. A failed scan or deletion logs a warning
and can leave old entries readable after recovery until expiry.
