"use client";

import React from "react";
import { LimitFeedback } from "../CharacterCounter";
import { utf8Bytes } from "linkora-sdk";

export interface CharacterCounterProps {
  value: string;
  max?: number;
  /** Percentage threshold (0–100) at which the counter enters the warning range. Defaults to 80. */
  amberAt?: number;
  /** Percentage threshold (0–100) at which the counter becomes bold. Defaults to 100. */
  redAt?: number;
  className?: string;
  id?: string;
}

export function CharacterCounter({
  value,
  max = 280,
  amberAt = 80,
  redAt = 100,
  className = "",
  id,
}: CharacterCounterProps) {
  const current = utf8Bytes(value);
  const percentage = (current / max) * 100;
  const isOverLimit = percentage >= redAt;
  const isNearLimit = !isOverLimit && percentage >= amberAt;

  const colorClass =
    current > max
      ? "text-red-600 font-bold"
      : isOverLimit
        ? "text-red-500 font-bold"
        : isNearLimit
          ? "text-red-500 font-semibold"
          : "text-gray-400";

  return (
    <div
      className={`text-xs font-medium transition-colors ${colorClass} ${className}`}
      data-testid="character-counter"
    >
      <span>
        {current} / {max}
      </span>
      {" · "}
      <LimitFeedback id={id} remaining={max - current} near={percentage >= amberAt} unit="byte" />
    </div>
  );
}
