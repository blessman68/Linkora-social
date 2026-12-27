"use client";

import { useEffect, useState } from "react";

export interface StatCardData {
  id: string;
  label: string;
  value: string | number | null;
  /**
   * Percentage change from the previous period, e.g. "12%" or "0%".
   * Leave undefined (and set comparisonUnavailable) when no prior period
   * exists. A genuine zero-change value should be passed as "0%" with
   * deltaPositive omitted or false so it renders differently from the
   * unavailable state.
   */
  delta?: string;
  /**
   * True when delta is a positive (upward) change. Use false or omit for
   * a negative or flat change. Ignored when comparisonUnavailable is true.
   */
  deltaPositive?: boolean;
  /**
   * Set to true when no comparison period exists (e.g. the creator's first
   * reporting period). Renders a "No prior data" label instead of hiding
   * the badge area entirely, so the absence of a delta cannot be misread
   * as zero growth.
   */
  comparisonUnavailable?: boolean;
  icon: string;
}

interface CreatorDashboardProps {
  /** Supply null values to trigger per-card skeleton states. */
  stats: StatCardData[];
  greeting?: string;
  username?: string;
}

/**
 * CreatorDashboard — top-level stats overview for a creator.
 *
 * All colours use CSS custom property tokens so the component is fully
 * dark-mode aware. Each card has an independent loading state: when a card's
 * `value` is `null` it renders its own skeleton instead of the whole grid
 * going blank (satisfying Issue #172 as well as #171).
 */
export function CreatorDashboard({ stats, greeting, username }: CreatorDashboardProps) {
  return (
    <section aria-label="Creator dashboard stats" className="w-full">
      {/* Greeting */}
      {(greeting || username) && (
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-[var(--foreground)]">
            {greeting ?? "Welcome back"}{username ? `, ${username}` : ""}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Here's what's happening with your content today.
          </p>
        </div>
      )}

      {/* Stat cards grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat, index) => (
          <StatCard key={stat.id} stat={stat} animationDelay={index * 75} />
        ))}
      </div>
    </section>
  );
}

/** Individual stat card — shows its own skeleton when value is null. */
function StatCard({ stat, animationDelay }: { stat: StatCardData; animationDelay: number }) {
  const isLoading = stat.value === null;

  // Animate in when data arrives
  const [visible, setVisible] = useState(isLoading);
  useEffect(() => {
    if (!isLoading) {
      const timer = setTimeout(() => setVisible(true), animationDelay);
      return () => clearTimeout(timer);
    }
    // While loading, keep visible=false so we can fade-in on arrival
    setVisible(false);
  }, [isLoading, animationDelay]);

  return (
    <div
      className={`rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4 md:p-5 transition-all duration-300 ${
        !isLoading
          ? visible
            ? "opacity-100 translate-y-0"
            : "opacity-0 translate-y-2"
          : ""
      }`}
      style={
        !isLoading && !visible
          ? { transitionDelay: `${animationDelay}ms` }
          : { transitionDelay: `${animationDelay}ms` }
      }
    >
      {isLoading ? (
        <StatCardSkeleton />
      ) : (
        <StatCardContent stat={stat} />
      )}
    </div>
  );
}

/**
 * Renders the comparison badge for a stat card.
 *
 * Three distinct states are shown so each reads unambiguously:
 *
 * 1. comparisonUnavailable — "No prior data" in a neutral muted pill.
 *    Screen readers hear: "Comparison unavailable — no prior data".
 *
 * 2. delta === "0%" (flat change) — "→ 0%" in a neutral grey pill.
 *    Screen readers hear: "No change, 0 percent".
 *
 * 3. Non-zero delta — coloured ▲/▼ badge (existing behaviour).
 *    Screen readers hear: "Up [n]" / "Down [n]".
 */
function ComparisonBadge({ stat }: { stat: StatCardData }) {
  if (stat.comparisonUnavailable) {
    return (
      <span
        className="rounded-full border border-[var(--border)] bg-[var(--muted)] px-2 py-0.5 text-xs font-medium text-[var(--text-muted)]"
        aria-label="Comparison unavailable — no prior data"
        title="No previous period data to compare against"
      >
        No prior data
      </span>
    );
  }

  if (stat.delta === undefined) {
    // No delta provided and not flagged as unavailable — render nothing.
    return null;
  }

  const isFlat = stat.delta === "0%" || stat.delta === "0";
  if (isFlat) {
    return (
      <span
        className="rounded-full border border-[var(--border)] bg-[var(--muted)] px-2 py-0.5 text-xs font-semibold text-[var(--text-muted)]"
        aria-label="No change, 0 percent"
      >
        → 0%
      </span>
    );
  }

  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
        stat.deltaPositive
          ? "bg-[var(--color-success-light)] text-[var(--color-success)]"
          : "bg-[var(--color-error-light)] text-[var(--color-error)]"
      }`}
      aria-label={`${stat.deltaPositive ? "Up" : "Down"} ${stat.delta}`}
    >
      {stat.deltaPositive ? "▲" : "▼"} {stat.delta}
    </span>
  );
}

function StatCardContent({ stat }: { stat: StatCardData }) {
  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <span className="text-2xl" aria-hidden="true">{stat.icon}</span>
        <ComparisonBadge stat={stat} />
      </div>
      <p className="text-2xl font-bold text-[var(--foreground)]">{stat.value}</p>
      <p className="mt-1 text-sm text-[var(--text-muted)]">{stat.label}</p>
    </>
  );
}

/**
 * StatCardSkeleton — matches the exact dimensions of StatCardContent to prevent
 * Cumulative Layout Shift (CLS) when real data arrives.
 */
export function StatCardSkeleton() {
  return (
    <div
      className="animate-pulse"
      aria-label="Loading stat"
      aria-busy="true"
    >
      {/* Icon + delta row: height ~32px */}
      <div className="mb-3 flex items-center justify-between">
        <div className="h-8 w-8 rounded-lg bg-[var(--bg-tertiary)]" />
        <div className="h-5 w-14 rounded-full bg-[var(--bg-tertiary)]" />
      </div>
      {/* Value: h-8 matches text-2xl font-bold */}
      <div className="h-8 w-24 rounded-md bg-[var(--bg-tertiary)]" />
      {/* Label: h-5 matches text-sm */}
      <div className="mt-1 h-5 w-32 rounded-md bg-[var(--bg-tertiary)]" />
    </div>
  );
}
