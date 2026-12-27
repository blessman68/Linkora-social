"use client";

interface CharacterCounterProps {
  contentLength: number;
  maxLength: number;
  id?: string;
}

export function LimitFeedback({
  id,
  remaining,
  near,
  unit,
}: {
  id?: string;
  remaining: number;
  near: boolean;
  unit: "character" | "byte";
}) {
  const count = Math.abs(remaining);
  const quantity = `${count} ${unit}${count === 1 ? "" : "s"}`;
  const message =
    remaining < 0
      ? `Remove ${quantity}`
      : remaining === 0
        ? "Limit reached"
        : `${quantity} remaining`;

  // Keep the live text stable within each range. The field description
  // always exposes the exact current amount, including after a paste.
  const announcement =
    remaining < 0
      ? `${unit === "byte" ? "Byte" : "Character"} limit exceeded. Shorten your post.`
      : remaining === 0
        ? "Limit reached"
        : near
          ? "Within the limit, nearing the end"
          : "Within the limit";

  return (
    <>
      <span id={id}>{message}</span>
      <span className="sr-only" role="status" aria-atomic="true">
        {announcement}
      </span>
    </>
  );
}

export function CharacterCounter({ contentLength, maxLength, id }: CharacterCounterProps) {
  const remaining = maxLength - contentLength;
  const near = remaining <= 20;

  return (
    <span
      className="character-counter"
      style={{
        fontSize: "0.85rem",
        color: near ? "#ef4444" : "var(--color-text-secondary, #94a3b8)",
        fontWeight: near ? 600 : 400,
      }}
    >
      <LimitFeedback id={id} remaining={remaining} near={near} unit="character" />
    </span>
  );
}
