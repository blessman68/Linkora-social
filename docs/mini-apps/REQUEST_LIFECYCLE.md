# Following a mobile bridge request

Once the WebView has injected the bridge, call it from a mini-app with the
`post.create` permission. Keep the returned promise for each draft.

```js
const first = window.LinkoraBridge.call("post.create", "Hello");
const second = window.LinkoraBridge.call("post.create", "Next");
const [hello, next] = await Promise.allSettled([first, second]);
```

## First draft

```mermaid
sequenceDiagram
    participant App as Embedded app
    participant JS as Injected bridge
    participant Host as Mobile host
    participant User
    App->>JS: call("post.create", "Hello")
    JS->>JS: Save resolve and reject under id 1
    JS->>Host: ReactNativeWebView.postMessage(JSON string)
    Host->>Host: Dispatch by documentId and id, check permission and handler
    alt Approval available
        Host->>User: Show draft
        alt Confirm
            User-->>Host: Return edited content
            Host-->>JS: _handleResponse(documentId, 1, null, result)
            JS-->>App: Resolve first with postId and content
        else Dismiss
            User-->>Host: Cancel
            Host-->>JS: _handleResponse(documentId, 1, failure, null)
            JS-->>App: Reject first with UserRejected
        end
    else Another approval is open
        Host-->>JS: _handleResponse(documentId, 1, failure, null)
        JS-->>App: Reject first with MethodUnavailable
    end
```

The first outbound string contains this JSON. Generated identifiers are illustrative.

```json
{"documentId":"mabc7k9","id":1,"method":"post.create","payload":"Hello"}
```

The host injects JavaScript calling `_handleResponse.apply(null, args)`.
Here are the argument arrays for confirmation and dismissal, respectively.

```json
["mabc7k9",1,null,{"postId":"post_mabc_xyz123","content":"Hello!"}]
```

```json
["mabc7k9",1,{"code":"UserRejected","message":"Post approval was dismissed","requestId":1},null]
```

Confirmation returns the edited text and a locally generated ID. This handler
does not submit a transaction. Dismissal rejects with a `BridgeError` carrying
`code`, `message` and `requestId`.

## When the second response arrives first

While draft 1 is open, draft 2 sends and receives the following messages.

```json
{"documentId":"mabc7k9","id":2,"method":"post.create","payload":"Next"}
```

```json
["mabc7k9",2,{"code":"MethodUnavailable","message":"Another post approval is already open","requestId":2},null]
```

Only callback 2 is removed. After draft 1 settles, `next.reason.requestId` is
2 and `hello` contains draft 1's outcome. `Promise.allSettled` preserves input
order. Use the promise for correlation since successful results omit the request ID.

The [session](../../apps/mobile/mini-apps/bridge.ts) ignores duplicate pending
`[documentId, id]` pairs. The [WebView](../../apps/mobile/app/mini-app/%5Bid%5D.tsx)
starts IDs at 1 per document, ignores responses for other documents or missing
callbacks, and removes callbacks before settling them. Page hide rejects pending
calls with `AppClosed`. Session close also clears pending requests so late
completions cannot settle them again.
