# Recovering a web post draft

For the **Create Post** dialog opened from the navigation bar, reopen the
same site in the same browser profile. Open the composer and look for your
text and link in the empty fields. Reattach images yourself. This guide
covers [CreatePostModal](../apps/web/src/components/modals/CreatePostModal.tsx)
and other places that use that component.

## What survives

Editing the text or manual link queues both fields. Every five seconds while
the component is mounted, [useDraft](../apps/web/src/hooks/useDraft.ts) writes
the pending text, optional URL and timestamp to local storage if either field
contains non-whitespace characters. The timer can keep rewriting that snapshot
even after the dialog closes. Leaving the page before a successful write can
lose recent edits. Unmounting stops the timer without a final save.

There is one `create_post_draft` entry per origin (scheme, host and port)
in the browser profile. Wallet changes do not isolate it. On a shared device,
another user of the same profile could recover your text. Tabs and composer
instances can overwrite each other's saves. Each reads storage on mount, so
an already open tab can have stale content.

## Recovery scenarios

These outcomes follow from the save and restore handlers.

| Action | Expected outcome |
| --- | --- |
| Enter text and a URL, allow a save, refresh and reopen | The last saved fields fill empty controls. Refreshing before the next save can bring back an older version. |
| Close the dialog or erase both fields, then refresh | Neither action discards the stored copy. Empty edits skip the write, so earlier text can return. |
| Quit and restart the same regular browser profile | The draft can return if that site's storage was retained. |
| Open the site in a separate profile, another browser or on another device | There is no automatic transfer or account sync. |

## Clearing a draft

The dialog has no dedicated discard action. A completed submit clears the
pending and stored draft. A thrown submission error skips that cleanup.
The [navigation bar](../apps/web/src/components/NavBar.tsx) supplies no submit
callback, so even that path can clear the draft without confirming publication.
Keep a separate copy of important writing.

To discard without submitting, close all tabs for the site and remove its
site data in browser settings. This also removes other saved site preferences.
Private browsing can isolate or delete storage when the private session ends.
Blocked storage, quota limits or a failed removal can prevent saving, recovery
or clearing. The hook logs failures to the console.
