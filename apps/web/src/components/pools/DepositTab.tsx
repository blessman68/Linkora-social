"use client";

import { useState, useCallback, type CSSProperties } from "react";
import type { PoolData, TokenMeta } from "@/hooks/usePools";
import { formatTokenAmount, parseTokenAmount } from "@/hooks/usePools";
import { useDeposit } from "@/hooks/usePoolContract";
import { TxStatusBanner } from "./TxStatusBanner";
import { FeeTooltip } from "@/components/ui/FeeTooltip";

interface DepositTabProps {
  pool: PoolData;
  availableBalance?: bigint | null;
  tokenMeta: TokenMeta | null;
  currentUser: string;
  contractAddress: string;
  onSuccess: () => void;
}

const AMOUNT_RE = /^\d*\.?\d*$/;

export function DepositTab({
  pool,
  availableBalance,
  tokenMeta,
  currentUser,
  contractAddress,
  onSuccess,
}: DepositTabProps) {
  const [amount, setAmount] = useState("");
  const { status, result, error, deposit, reset } = useDeposit();

  const decimals = tokenMeta?.decimals;
  const hasPrecision = decimals !== undefined && Number.isInteger(decimals) && decimals >= 0;
  const symbol = tokenMeta?.symbol ?? "TOKEN";
  const isSubmitting = status !== "idle" && status !== "error" && status !== "success";

  const validateAmount = useCallback(
    (val: string): string | null => {
      if (!hasPrecision) return "Token precision is unavailable. Try again once token details load.";
      if (!val || val === "0" || val === "0.") return "Enter an amount";
      if (!AMOUNT_RE.test(val)) return "Invalid number";
      if ((val.split(".")[1]?.length ?? 0) > decimals) {
        return `Enter no more than ${decimals} decimal places`;
      }
      try {
        const parsed = parseTokenAmount(val, decimals);
        if (parsed <= BigInt(0)) return "Amount must be greater than 0";
        if (availableBalance != null && parsed > availableBalance) {
          return `Insufficient balance. You need ${formatTokenAmount(parsed - availableBalance, decimals)} ${symbol} more.`;
        }
      } catch {
        return "Invalid amount";
      }
      return null;
    },
    [availableBalance, decimals, hasPrecision, symbol]
  );
  const amountError = amount || !hasPrecision ? validateAmount(amount) : null;

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (!AMOUNT_RE.test(val) && val !== "") return;
    if (status === "error") reset();
    setAmount(val);
  };

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (isSubmitting || availableBalance === undefined || !hasPrecision || validateAmount(amount)) return;
      await deposit(currentUser, pool.pool_id, pool.token, amount, decimals, contractAddress);
    },
    [amount, availableBalance, validateAmount, deposit, currentUser, pool, decimals, contractAddress, hasPrecision, isSubmitting]
  );

  const handleReset = () => {
    reset();
    setAmount("");
  };

  const handleSuccessDismiss = () => {
    handleReset();
    onSuccess();
  };

  const previewAmount = hasPrecision && amount && !amountError
    ? formatTokenAmount(parseTokenAmount(amount, decimals), decimals)
    : null;

  return (
    <div style={styles.wrapper}>
      <TxStatusBanner
        status={status}
        result={result}
        error={error}
        onReset={status === "success" ? handleSuccessDismiss : handleReset}
        actionLabel="Deposit"
      />

      {status === "success" ? null : (
        <form onSubmit={handleSubmit} style={styles.form} noValidate>
          {/* Pool token info */}
          <div style={styles.infoRow}>
            <span style={styles.infoLabel}>Token</span>
            <span style={styles.infoValue}>
              <span style={styles.symbolBadge}>{symbol}</span>
              <span style={styles.addrMono} title={pool.token}>
                {pool.token.slice(0, 6)}…{pool.token.slice(-4)}
              </span>
            </span>
          </div>

          <div style={styles.infoRow}>
            <span style={styles.infoLabel}>Pool balance</span>
            <span style={styles.infoValue}>
              {hasPrecision ? `${formatTokenAmount(pool.balance, decimals)} ${symbol}` : "Unavailable"}
            </span>
          </div>

          {/* Amount input */}
          <div style={styles.fieldGroup}>
            <div style={styles.labelRow}>
              <label htmlFor="deposit-amount" style={styles.label}>
                Amount
              </label>
              <FeeTooltip />
            </div>
            <div style={styles.inputWrapper}>
              <input
                id="deposit-amount"
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={handleAmountChange}
                placeholder={hasPrecision && decimals > 0 ? `0.${"0".repeat(Math.min(decimals, 2))}` : "0"}
                disabled={isSubmitting}
                style={{
                  ...styles.input,
                  ...(amountError ? styles.inputError : {}),
                }}
                aria-describedby={amountError ? "deposit-balance deposit-amount-error" : "deposit-balance"}
                aria-invalid={!!amountError}
                autoComplete="off"
              />
              <span style={styles.inputSuffix}>{symbol}</span>
            </div>
            <p id="deposit-balance" style={styles.infoLabel} role="status">
              {!hasPrecision || availableBalance === null
                ? "Wallet balance unavailable"
                : availableBalance === undefined
                  ? "Checking wallet balance…"
                  : `Available: ${formatTokenAmount(availableBalance, decimals)} ${symbol}`}
            </p>
            {amountError && (
              <p id="deposit-amount-error" style={styles.fieldError} role="alert">
                {amountError}
              </p>
            )}
          </div>

          {/* Transaction preview */}
          {previewAmount && hasPrecision && (
            <div style={styles.preview} aria-label="Transaction preview">
              <p style={styles.previewTitle}>Transaction Preview</p>
              <div style={styles.previewRow}>
                <span style={styles.previewLabel}>Step 1</span>
                <span style={styles.previewValue}>
                  Approve {previewAmount} {symbol} allowance
                </span>
              </div>
              <div style={styles.previewDivider} />
              <div style={styles.previewRow}>
                <span style={styles.previewLabel}>Step 2</span>
                <span style={styles.previewValue}>
                  Deposit {previewAmount} {symbol} → pool{" "}
                  <code style={styles.code}>{pool.pool_id}</code>
                </span>
              </div>
              <div style={styles.previewDivider} />
              <div style={styles.previewRow}>
                <span style={styles.previewLabel}>New balance</span>
                <span
                  style={{ ...styles.previewValue, fontWeight: 700, color: "var(--color-success)" }}
                >
                  {formatTokenAmount(pool.balance + parseTokenAmount(amount, decimals), decimals)}{" "}
                  {symbol}
                </span>
              </div>
              <div style={styles.previewRow}>
                <span style={styles.previewLabel}>Network fee</span>
                <span style={styles.previewValue}>~0.00001 XLM</span>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || availableBalance === undefined || !amount || !!amountError}
            style={{
              ...styles.submitBtn,
              ...(isSubmitting || availableBalance === undefined || !amount || !!amountError ? styles.submitBtnDisabled : {}),
            }}
          >
            {isSubmitting ? (
              <>
                <span style={styles.btnSpinner} aria-hidden="true">
                  ⏳
                </span>
                {status === "approving"
                  ? "Approving…"
                  : status === "awaiting_sig"
                    ? "Sign in Freighter…"
                    : "Depositing…"}
              </>
            ) : (
              `Deposit ${amount ? `${amount} ${symbol}` : ""}`
            )}
          </button>
        </form>
      )}
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  wrapper: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--space-4)",
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--space-4)",
  },
  infoRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "var(--space-2)",
    padding: "var(--space-3) var(--space-4)",
    background: "var(--color-surface-1)",
    borderRadius: "var(--radius-md)",
  },
  infoLabel: {
    fontSize: "var(--text-sm)",
    color: "var(--color-text-secondary)",
  },
  infoValue: {
    display: "flex",
    alignItems: "center",
    gap: "var(--space-2)",
    fontSize: "var(--text-sm)",
    fontWeight: 500,
  },
  symbolBadge: {
    padding: "0.1rem 0.4rem",
    background: "var(--color-secondary-light)",
    color: "var(--color-secondary-hover)",
    borderRadius: "var(--radius-sm)",
    fontSize: "0.75rem",
    fontWeight: 700,
  },
  addrMono: {
    fontFamily: "var(--font-mono)",
    fontSize: "var(--text-sm)",
    color: "var(--color-text-secondary)",
  },
  fieldGroup: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--space-2)",
  },
  label: {
    fontSize: "var(--text-sm)",
    fontWeight: 600,
    color: "var(--color-text-primary)",
  },
  labelRow: {
    display: "flex",
    alignItems: "center",
    gap: "var(--space-2)",
  },
  inputWrapper: {
    position: "relative",
    display: "flex",
    alignItems: "center",
  },
  input: {
    width: "100%",
    padding: "var(--space-3) var(--space-4)",
    paddingRight: "4.5rem",
    border: "1.5px solid var(--color-border)",
    borderRadius: "var(--radius-lg)",
    fontSize: "var(--text-lg)",
    fontFamily: "var(--font-mono)",
    background: "var(--color-bg)",
    color: "var(--color-text-primary)",
    outlineOffset: 2,
    transition: "border-color 0.2s",
  },
  inputError: {
    borderColor: "var(--color-error)",
    background: "var(--color-error-light)",
  },
  inputSuffix: {
    position: "absolute",
    right: "var(--space-4)",
    fontSize: "var(--text-sm)",
    fontWeight: 600,
    color: "var(--color-text-secondary)",
    pointerEvents: "none",
  },
  fieldError: {
    margin: 0,
    fontSize: "var(--text-sm)",
    color: "var(--color-error)",
    fontWeight: 500,
  },
  preview: {
    padding: "var(--space-4)",
    background: "var(--color-surface-1)",
    borderRadius: "var(--radius-lg)",
    border: "1px solid var(--color-border)",
    display: "flex",
    flexDirection: "column",
    gap: "var(--space-2)",
  },
  previewTitle: {
    margin: 0,
    fontSize: "0.75rem",
    fontWeight: 700,
    color: "var(--color-text-secondary)",
    textTransform: "uppercase" as const,
    letterSpacing: "0.06em",
    marginBottom: "var(--space-1)",
  },
  previewRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "var(--space-2)",
    fontSize: "var(--text-sm)",
  },
  previewLabel: {
    color: "var(--color-text-secondary)",
    flexShrink: 0,
  },
  previewValue: {
    color: "var(--color-text-primary)",
    fontWeight: 500,
    textAlign: "right" as const,
  },
  previewDivider: {
    height: "1px",
    background: "var(--color-border)",
    margin: "var(--space-1) 0",
  },
  code: {
    fontFamily: "var(--font-mono)",
    background: "var(--color-surface-2)",
    padding: "0.1rem 0.3rem",
    borderRadius: "var(--radius-sm)",
    fontSize: "0.9em",
  },
  submitBtn: {
    padding: "var(--space-4)",
    background: "var(--color-primary)",
    color: "white",
    borderRadius: "var(--radius-lg)",
    fontWeight: 700,
    fontSize: "var(--text-base)",
    border: "none",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "var(--space-2)",
    transition: "background 0.2s, opacity 0.2s",
    minHeight: "48px",
  },
  submitBtnDisabled: {
    opacity: 0.5,
    cursor: "not-allowed",
  },
  btnSpinner: {
    fontSize: "1rem",
  },
};
