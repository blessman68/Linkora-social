"use client";

import { useState, useCallback } from "react";
import { parseTokenAmount } from "./usePools";
import { classifyError } from "./usePoolContract";

export type TipStatus =
  | "idle"
  | "approving" // allowance approval step
  | "awaiting_sig" // Freighter signature step
  | "submitting" // broadcast to network step
  | "success"
  | "error";

export interface TipResult {
  hash: string;
  ledger: number;
}

/**
 * Snapshot of the recipient and asset captured at the moment the user clicks
 * "Confirm Tip". This is stored independently of any component state so that
 * navigating to a different profile while the wallet request is pending never
 * causes the success feedback to reference the wrong creator or token.
 */
export interface TipSnapshot {
  /** Address or display name of the creator being tipped. */
  recipient: string;
  /** Token address used for this tip. */
  tokenAddress: string;
  /** Human-readable amount string as the user entered it. */
  amountRaw: string;
}

export function useTip() {
  const [status, setStatus] = useState<TipStatus>("idle");
  const [result, setResult] = useState<TipResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * Frozen at submission time — never mutated while the async pipeline runs.
   * Callers must read completion feedback from this snapshot rather than from
   * their own (possibly stale) component state.
   */
  const [snapshot, setSnapshot] = useState<TipSnapshot | null>(null);

  const tip = useCallback(
    async (
      tipper: string,
      recipient: string,
      postId: number | bigint,
      tokenAddress: string,
      amountRaw: string,
      decimals: number,
      _contractAddress: string // Address of Linkora contract to approve spending limit
    ) => {
      // Capture the recipient and asset before any await so they cannot be
      // affected by navigation or parent state changes during the async flow.
      const submissionSnapshot: TipSnapshot = { recipient, tokenAddress, amountRaw };
      setSnapshot(submissionSnapshot);

      setStatus("approving");
      setError(null);
      setResult(null);

      try {
        const _amount = parseTokenAmount(amountRaw, decimals);

        // Step 1: Simulate the Token allowance step (increase_allowance)
        // In a live integration, we'd invoke token::increase_allowance
        await new Promise((resolve) => setTimeout(resolve, 800));

        // Step 2: Awaiting signature for the actual 'tip' call
        setStatus("awaiting_sig");
        await new Promise((resolve) => setTimeout(resolve, 600));

        // Step 3: Broadcast transaction
        setStatus("submitting");
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // Mock a successful transaction result
        const txHash = "tip_tx_" + Math.random().toString(36).substring(2, 11);
        setResult({
          hash: txHash,
          ledger: 12345682,
        });
        setStatus("success");
      } catch (err) {
        setError(classifyError(err));
        setStatus("error");
      }
    },
    []
  );

  const reset = useCallback(() => {
    setStatus("idle");
    setResult(null);
    setError(null);
    setSnapshot(null);
  }, []);

  return { status, result, error, snapshot, tip, reset };
}
