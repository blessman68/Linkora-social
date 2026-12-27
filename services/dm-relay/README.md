# Direct message retention

Send `timestamp` in **Unix seconds** (`Math.floor(Date.now() / 1000)`) with
`POST /api/messages`. [Message authentication](src/middleware/auth.ts) passes
it to the [freshness check](src/auth.ts). Milliseconds will look far in the future.
The relay stores this value separately from [PostgreSQL's creation time](migrations/000_dm_messages.sql),
`created_at`, which history responses return as an ISO 8601 UTC string.

## When does a message disappear?

[The server](src/server.ts) starts [cleanup](src/cleanup.ts) daily at 02:00 UTC.
[The retention setting](src/config.ts) is `MESSAGE_TTL_DAYS` (default 7).
The [delete query](src/database.ts) removes rows only when
`created_at < NOW() - $1::integer * INTERVAL '1 day'`, with the TTL as the parameter.
At exact equality the row survives. A missed or failed run can extend retention.

For a message inserted on May 1 at 10:00 UTC with the default TTL and a UTC database:

| UTC | Stored state | What history can return |
| --- | --- | --- |
| May 8, 02:00 | Less than seven days old, retained by cleanup | Ciphertext |
| May 8, 10:01 | Past seven days, eligible for deletion | Still the same ciphertext |
| May 9, after successful 02:00 cleanup | Row deleted | No entry for this message |

Both [history routes](src/routes.ts), `GET /api/messages/:address` for the recipient
and `GET /api/messages/conversation/:conversationId`, page newest first by
`created_at`. Neither filters on age. Check the page and cursor before inferring
deletion from an absent message.

WebSocket push targets connected recipients after insertion. A successful send
response does not confirm receipt. Fetch history on reconnect because an offline
recipient can miss the push and lose access once cleanup runs. Relay deletion
cannot erase copies already saved by clients.
