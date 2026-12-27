"use client";

import { useEffect, useState } from "react";
import { SHORTCUTS, SHORTCUT_GROUPS, formatKeys } from "@/lib/keyboardShortcuts";

export function ShortcutGroups() {
  const [modifier, setModifier] = useState("Control");

  useEffect(() => {
    if (/Mac|iPhone|iPad|iPod/i.test(navigator.platform)) setModifier("Command");
  }, []);

  return (
    <>
      {SHORTCUT_GROUPS.map((group) => (
        <section key={group}>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-violet-600">
            {group}
          </h3>
          <dl className="divide-y divide-gray-200">
            {SHORTCUTS.filter((shortcut) => shortcut.group === group).map(({ keys, label }) => (
              <div
                key={label}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm"
              >
                <dt>{label}</dt>
                <dd>
                  <kbd className="inline-block rounded border border-gray-300 bg-gray-100 px-2 py-1 font-mono text-xs font-semibold text-gray-900">
                    {formatKeys(keys, modifier)}
                  </kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </>
  );
}
