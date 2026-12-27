/**
 * Tests for CreatorDashboard / StatCard comparison badge states.
 *
 * Issue #809: No historical data must not be misread as zero growth.
 * Three distinct badge states must be visually and semantically distinguishable:
 *
 *  1. comparisonUnavailable: true → "No prior data" pill
 *  2. delta: "0%"              → "→ 0%" pill (genuine flat first period)
 *  3. delta: "12%", positive   → "▲ 12%" coloured badge
 *  4. delta: "5%",  negative   → "▼ 5%"  coloured badge
 *  5. delta: undefined, no flag → no badge at all (backward-compat)
 */

import React from "react";
import { render, screen } from "@testing-library/react";
import { CreatorDashboard, type StatCardData } from "../CreatorDashboard";

function renderSingleCard(partial: Partial<StatCardData>) {
  const stat: StatCardData = {
    id: "test",
    label: "Followers",
    value: "1,490",
    icon: "👥",
    ...partial,
  };
  return render(<CreatorDashboard stats={[stat]} />);
}

describe("CreatorDashboard — comparison badge", () => {
  describe("comparisonUnavailable: true (first reporting period)", () => {
    it("renders the 'No prior data' pill", () => {
      renderSingleCard({ comparisonUnavailable: true });
      expect(screen.getByText("No prior data")).toBeInTheDocument();
    });

    it("announces the state to screen readers via aria-label", () => {
      renderSingleCard({ comparisonUnavailable: true });
      expect(
        screen.getByLabelText("Comparison unavailable — no prior data"),
      ).toBeInTheDocument();
    });

    it("exposes a tooltip title for pointer users", () => {
      renderSingleCard({ comparisonUnavailable: true });
      const badge = screen.getByText("No prior data");
      expect(badge).toHaveAttribute(
        "title",
        "No previous period data to compare against",
      );
    });

    it("does not render any ▲ or ▼ arrows", () => {
      renderSingleCard({ comparisonUnavailable: true });
      expect(screen.queryByText(/[▲▼]/)).not.toBeInTheDocument();
    });
  });

  describe("delta: '0%' (genuine zero change)", () => {
    it("renders the flat-change pill with an arrow", () => {
      renderSingleCard({ delta: "0%", deltaPositive: false });
      expect(screen.getByText("→ 0%")).toBeInTheDocument();
    });

    it("announces 'No change, 0 percent' to screen readers", () => {
      renderSingleCard({ delta: "0%", deltaPositive: false });
      expect(screen.getByLabelText("No change, 0 percent")).toBeInTheDocument();
    });

    it("also works with the bare string '0' (no percent sign)", () => {
      renderSingleCard({ delta: "0", deltaPositive: false });
      expect(screen.getByText("→ 0%")).toBeInTheDocument();
    });

    it("reads differently from the unavailable state", () => {
      // Renders "→ 0%", NOT "No prior data"
      renderSingleCard({ delta: "0%" });
      expect(screen.getByText("→ 0%")).toBeInTheDocument();
      expect(screen.queryByText("No prior data")).not.toBeInTheDocument();
    });
  });

  describe("non-zero positive delta", () => {
    it("renders an upward arrow badge", () => {
      renderSingleCard({ delta: "12%", deltaPositive: true });
      expect(screen.getByText("▲ 12%")).toBeInTheDocument();
    });

    it("announces 'Up 12%' to screen readers", () => {
      renderSingleCard({ delta: "12%", deltaPositive: true });
      expect(screen.getByLabelText("Up 12%")).toBeInTheDocument();
    });
  });

  describe("non-zero negative delta", () => {
    it("renders a downward arrow badge", () => {
      renderSingleCard({ delta: "5%", deltaPositive: false });
      expect(screen.getByText("▼ 5%")).toBeInTheDocument();
    });

    it("announces 'Down 5%' to screen readers", () => {
      renderSingleCard({ delta: "5%", deltaPositive: false });
      expect(screen.getByLabelText("Down 5%")).toBeInTheDocument();
    });
  });

  describe("no delta, no flag (backward compat)", () => {
    it("renders no badge at all", () => {
      renderSingleCard({});
      expect(screen.queryByText("No prior data")).not.toBeInTheDocument();
      expect(screen.queryByText("→ 0%")).not.toBeInTheDocument();
      expect(screen.queryByText(/[▲▼]/)).not.toBeInTheDocument();
    });
  });

  describe("unavailable vs zero — visual and semantic separation", () => {
    it("two cards side by side read as distinct states", () => {
      const stats: StatCardData[] = [
        {
          id: "a",
          label: "Total Views",
          value: "8,200",
          icon: "👁️",
          comparisonUnavailable: true,
        },
        {
          id: "b",
          label: "Likes",
          value: "312",
          icon: "❤️",
          delta: "0%",
          deltaPositive: false,
        },
      ];
      render(<CreatorDashboard stats={stats} />);

      // First card: no prior data
      expect(screen.getByText("No prior data")).toBeInTheDocument();
      expect(
        screen.getByLabelText("Comparison unavailable — no prior data"),
      ).toBeInTheDocument();

      // Second card: flat change
      expect(screen.getByText("→ 0%")).toBeInTheDocument();
      expect(screen.getByLabelText("No change, 0 percent")).toBeInTheDocument();

      // They must NOT share text — text content is unique per badge
      expect(screen.queryAllByText("No prior data")).toHaveLength(1);
      expect(screen.queryAllByText("→ 0%")).toHaveLength(1);
    });
  });
});
