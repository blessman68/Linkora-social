# Keyboard navigation on the web

## Open and dismiss help on any route

1. Press Tab or Shift+Tab until focus reaches a link or button outside a text field.
2. Type `?` (Shift+/ on a US keyboard). Focus moves to **Close keyboard shortcuts help**.
3. Tab and Shift+Tab stay inside the dialog. Press Escape to close it, or activate the close button with Enter or Space. Another `?` also toggles help.

## Global shortcuts

Use lowercase letters without Ctrl, Command or Alt. For a two-key shortcut,
release `g` and press the second key within 500 ms. An unrecognized second
key cancels the sequence and does nothing else in the shortcut handler.

| Available from | Keys | Destination or action |
| --- | --- | --- |
| Any route | `g` then `f` | Go to `/feed`. |
| Any route | `g` then `p` | Go to `/profile/<address>` with a wallet address, otherwise `/profile`. |
| Any route | `g` then `s` | Go to `/settings`. |
| Any route | `n` or `c` | Open the navigation bar's Create Post dialog. |
| Any route | `/` | Focus the navigation bar search field. |
| Any route | `?` or Escape | Toggle help with `?` or close help with Escape. |

Inputs, text areas, selects, editable content and elements with the textbox
role suppress global shortcuts and cancel a pending sequence. For example,
typing `g` then `f` in search enters text. Tab out before using navigation keys.

## Keys handled by the focused control or open dialog

| Route and context | Keys and behavior |
| --- | --- |
| Any route, search suggestions open | Up and Down cycle through available results. Enter selects the highlighted result. Profiles and posts open directly. Otherwise a valid search goes to `/search?q=…`. Escape closes suggestions and keeps the query. Suggestion keys pause during input composition. |
| Any route, Create Post open | Ctrl+Enter or Command+Enter attempts submission even while typing. Supply text or an image and wait for media processing and any current submission to finish. |
| `/feed`, focused post menu button | Enter, Space or Down opens the menu. Up and Down cycle through enabled items. Escape closes it. Tab closes it and moves on. |
| `/notifications`, focused notification | Enter or Space activates the notification. |
| `/dm/[address]`, message field | Enter attempts to send. Shift+Enter inserts a line break. |

The [global handler](../apps/web/src/contexts/KeyboardShortcutsContext.tsx),
[help dialog](../apps/web/src/components/KeyboardShortcutsModal.tsx) and
[search handler](../apps/web/src/hooks/useSearchNavigation.ts) define the
focus and timing rules.
