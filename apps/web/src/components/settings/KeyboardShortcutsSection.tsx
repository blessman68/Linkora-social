"use client";

/**
 * KeyboardShortcutsSection.tsx
 *
 * Settings section that documents all available keyboard shortcuts.
 * Read-only — no interactive controls.
 * Matches the visual pattern of WalletSection / ThemeSection.
 */

import React from "react";
import { ShortcutGroups } from "@/components/ShortcutGroups";

export function KeyboardShortcutsSection() {
  return (
    <section className="bg-white rounded-lg border border-gray-200 p-6">
      <h2 className="text-xl font-semibold mb-1">Keyboard Shortcuts</h2>
      <p className="text-sm text-gray-600 mb-5">
        Speed up your workflow with these power-user shortcuts. Press{" "}
        <kbd className="inline-flex items-center px-1.5 py-0.5 rounded border border-gray-300 bg-gray-100 text-xs font-mono font-semibold text-gray-700 shadow-sm">
          ?
        </kbd>{" "}
        anywhere to open this reference.
      </p>

      <div className="space-y-6">
        <ShortcutGroups />
      </div>
    </section>
  );
}
