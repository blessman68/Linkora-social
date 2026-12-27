"use client";

import { useState, type ReactNode } from "react";

type Choice = "for" | "against";

interface VoteChoiceProps {
  proposalId: string | number | bigint;
  disabled: boolean;
  onConfirm: (choice: Choice) => void;
  pending?: ReactNode;
  confirmed?: Choice | null;
}

export function VoteChoice({ proposalId, disabled, onConfirm, pending, confirmed }: VoteChoiceProps) {
  const [choice, setChoice] = useState<Choice | null>(null);

  return (
    <div className="space-y-3" role="group" aria-label={`Vote on proposal ${proposalId}`}>
      <div className="flex flex-wrap gap-3">
        {(["for", "against"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={choice === option}
            disabled={disabled}
            onClick={() => setChoice(option)}
            className="flex-1 rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-semibold aria-pressed:ring-2 aria-pressed:ring-current disabled:opacity-60"
          >
            {choice === option && <span aria-hidden="true">✓ </span>}
            {option === "for" ? "Vote For" : "Vote Against"}
          </button>
        ))}
      </div>
      {confirmed ? (
        <p role="status">You voted {confirmed} on proposal #{proposalId}.</p>
      ) : (
        <button
          type="button"
          className="w-full rounded-lg bg-[var(--foreground)] px-4 py-2 text-sm font-semibold text-[var(--background)] disabled:opacity-60"
          disabled={disabled || !choice}
          onClick={() => choice && onConfirm(choice)}
        >
          {pending || (choice ? `Confirm vote ${choice} on proposal #${proposalId}` : "Choose a vote to confirm")}
        </button>
      )}
    </div>
  );
}
