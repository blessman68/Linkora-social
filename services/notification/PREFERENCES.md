# Which channels receive an event?

The [notification service](src/index.ts) exposes `GET` and `PUT /preferences/:address`.
Read the response's **channels** object to predict attempts. The
[dispatcher](src/dispatcher.ts) calls `getEnabledChannels(userAddress)` without
the event type. Event settings are saved but currently cannot suppress or
enable an attempt. The built-in senders are placeholders, so an attempt or
successful result alone does not establish delivery.

| Channel | Default | Account field → response | Event field under `types[event]` | Attempt when |
| --- | --- | --- | --- | --- |
| Push | On | `push_enabled` → `channels.push` | `push_enabled` | Account push is on |
| Email | Off | `email_enabled` → `channels.email` | `email_enabled` | Account email is on |
| In-app | On | `inapp_enabled` → `channels.inApp` | `inapp_enabled` | Account in-app is on |

## How values are resolved

- [Preference reads](src/preferences.ts) try PostgreSQL, then memory, then
  defaults. When a database row lacks the push column, `browser_push_enabled`
  supplies the fallback before the default. For each event, a legacy boolean
  column sets push and in-app together with email off. Stored JSON overrides
  individual event fields, preserving explicit false values.
- PUT keeps omitted fields. For account updates, later boolean values win in
  this order: nested `channels`, top-level `push`/`email`/`inApp`, the table's
  account fields, then `in_app_enabled` for in-app and `browser_push_enabled`
  for push.
- For events, PUT uses the first available object among `types`, `preferences`
  and the request body. Supported keys are `new_followers`, `new_likes`,
  `new_comments`, `direct_messages`, `pool_activity` and `governance_updates`.
  A boolean changes event push and in-app together, preserving email.
  Use the nested object to change one field. Flat event flags in the response
  reflect event push only.

## Examples

Each row starts independently. Unspecified account fields use defaults.

| Starting record or update | Event | Channels attempted |
| --- | --- | --- |
| New account, no record | `new_followers` | Push and in-app |
| PUT `{"channels":{"push":false},"types":{"new_likes":{"push_enabled":true}}}` | `new_likes` | In-app only |
| Partial database row with `email_enabled=true` and JSON `preferences={"direct_messages":{"inapp_enabled":false}}` | `direct_messages` | Push, email and in-app |

In the last row, the event retains push on and email off from its defaults,
while all three account channels are on. The dispatcher uses those account values.
