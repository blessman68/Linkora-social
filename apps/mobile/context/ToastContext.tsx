import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { StyleSheet, View } from "react-native";

import { TxToast, type TxToastKind } from "../components/TxToast";
import { useTheme } from "../theme/useTheme";

export type ToastKind = TxToastKind;

/** Auto-dismiss duration for a confirmed transaction (ms). */
export const SUCCESS_DURATION_MS = 5000;
/** Auto-dismiss duration for errors (ms). */
export const ERROR_DURATION_MS = 8000;
/** Default auto-dismiss for informational toasts (ms). */
export const DEFAULT_DURATION_MS = 4000;

/**
 * Kinds that should persist until explicitly dismissed.
 * Pending toasts stay until the caller calls showSuccess / showError.
 */
const PERSISTENT_KINDS: ReadonlySet<ToastKind> = new Set<ToastKind>(["pending"]);

export interface ToastState {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
  txHash?: string;
  /** Override the auto-dismiss duration in ms. Defaults to a kind-based default. */
  durationMs?: number;
  /** When true the toast is never auto-dismissed and requires manual dismissal. */
  persistent?: boolean;
}

interface ToastContextValue {
  showToast: (toast: Omit<ToastState, "id">) => void;
  dismissToast: () => void;
  showPending: () => void;
  showSuccess: (txHash: string) => void;
  showError: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }): JSX.Element {
  const { theme } = useTheme();
  const [toast, setToast] = useState<ToastState | null>(null);
  const [paused, setPaused] = useState(false);

  const dismissToast = useCallback(() => {
    setToast(null);
    setPaused(false);
  }, []);

  const showToast = useCallback((nextToast: Omit<ToastState, "id">) => {
    setToast({ ...nextToast, id: Date.now() });
    setPaused(false);
  }, []);

  const showPending = useCallback(() => {
    showToast({
      kind: "pending",
      title: "Transaction submitted…",
      message: "Waiting for network confirmation.",
    });
  }, [showToast]);

  const showSuccess = useCallback(
    (txHash: string) => {
      showToast({
        kind: "success",
        title: "Transaction confirmed",
        message: "View the transaction on Stellar Expert.",
        txHash,
      });
    },
    [showToast]
  );

  const showError = useCallback(
    (message: string) => {
      showToast({
        kind: "error",
        title: "Transaction failed",
        message,
      });
    },
    [showToast]
  );

  /**
   * Auto-dismiss with pause/resume support.
   *
   * We track how much time remains so that when the user lifts their finger
   * the remaining (not full) duration is used for the restart timer.  This
   * prevents a situation where every touch re-arms the full duration, which
   * would let a user keep the toast alive indefinitely by tapping repeatedly.
   *
   * Refs are used for the mutable bookkeeping values so the effect does not
   * need to re-run (and cancel/re-arm the timer) on every render.
   */
  const remainingMsRef = useRef<number | null>(null);
  const pausedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (!toast || toast.persistent) return undefined;
    // Pending toasts are persistent — they wait for showSuccess / showError.
    if (PERSISTENT_KINDS.has(toast.kind)) return undefined;
    const durationMs =
      toast.durationMs ??
      (toast.kind === "success"
        ? SUCCESS_DURATION_MS
        : toast.kind === "error"
          ? ERROR_DURATION_MS
          : DEFAULT_DURATION_MS);
    const timer = setTimeout(() => {
      dismissToast();
    }, remaining);

    return () => {
      // When the timer is cancelled (e.g. user pauses again) record remaining.
      const spent = Date.now() - startedAt;
      remainingMsRef.current = Math.max(0, remaining - spent);
      clearTimeout(timer);
    };
  }, [dismissToast, paused, toast]);

  const value = useMemo<ToastContextValue>(
    () => ({ showToast, dismissToast, showPending, showSuccess, showError }),
    [dismissToast, showError, showPending, showSuccess, showToast]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <View pointerEvents="box-none" style={styles.overlay}>
          <TxToast toast={toast} onDismiss={dismissToast} onPauseChange={setPaused} theme={theme} />
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: "flex-start",
    alignItems: "stretch",
    paddingHorizontal: 16,
    paddingTop: 16,
  },
});
