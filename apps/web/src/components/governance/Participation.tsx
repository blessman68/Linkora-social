interface ParticipationProps {
  total: number;
  quorum?: number;
}

export function Participation({ total, quorum }: ParticipationProps) {
  const remaining = quorum === undefined ? undefined : quorum - total;

  return (
    <div className="space-y-1 text-sm text-[var(--foreground)]">
      <p className="font-semibold">Participation: {total} {total === 1 ? "vote" : "votes"}</p>
      <p>
        Required quorum: {quorum ?? "unavailable"}
        {remaining !== undefined && (
          remaining <= 0
            ? " · Quorum reached"
            : ` · ${remaining} more ${remaining === 1 ? "vote" : "votes"} needed`
        )}
      </p>
    </div>
  );
}
