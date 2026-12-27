/**
 * keyboardShortcuts.ts
 *
 * Single source-of-truth for all keyboard shortcut definitions.
 * Consumed by:
 *  - KeyboardShortcutsContext (the hook that handles key events)
 *  - KeyboardShortcutsModal  (the help dialog)
 *  - KeyboardShortcutsSection (the Settings section)
 */

export interface ShortcutDefinition {
  /** Ordered list of keys that must be pressed (Mod indicates a simultaneous chord). */
  readonly keys: readonly string[];
  /** Human-readable description shown in the modal and settings page. */
  readonly label: string;
  /** Optional group label for visual grouping in the help modal. */
  readonly group?: string;
}

export const SHORTCUTS: readonly ShortcutDefinition[] = [
  // ── Composition ──────────────────────────────────────────────────────────
  { keys: ["n"], label: "Open new post composer", group: "Writing" },
  { keys: ["c"], label: "Open compose modal", group: "Writing" },
  { keys: ["Mod", "Enter"], label: "Submit post in composer", group: "Writing" },
  { keys: ["/"], label: "Focus the global search bar", group: "Navigation" },
  { keys: ["?"], label: "Open keyboard shortcuts help", group: "General" },

  // ── Navigation ───────────────────────────────────────────────────────────
  { keys: ["g", "f"], label: "Go to Feed", group: "Navigation" },
  { keys: ["g", "p"], label: "Go to Profile", group: "Navigation" },
  { keys: ["g", "s"], label: "Go to Settings", group: "Navigation" },

  // ── General ──────────────────────────────────────────────────────────────
  { keys: ["Escape"], label: "Close keyboard shortcuts help", group: "General" },
] as const;

/** Groups for ordered rendering in the help modal. */
export const SHORTCUT_GROUPS = ["Navigation", "Writing", "General"] as const;
export type ShortcutGroup = (typeof SHORTCUT_GROUPS)[number];

export function formatKeys(keys: readonly string[], modifier = "Control"): string {
  return keys
    .map((key) => (key === "Mod" ? modifier : key === "Escape" ? "Esc" : key))
    .join(keys.includes("Mod") ? " + " : " then ");
}
