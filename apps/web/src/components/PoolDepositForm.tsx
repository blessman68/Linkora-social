"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { getHorizonUrl } from "@/config/networks";
import { parseTokenAmount } from "@/hooks/usePools";
import { useWallet } from "./WalletProvider";
import { DepositTab } from "./pools/DepositTab";

/**
 * Deposit form for the /pools/[id] page: amount + token validation followed by
 * the allowance/deposit transaction flow.
 *
 * The form logic lives in components/pools/DepositTab. This is a thin wrapper
 * that exposes it under the name referenced by the pool-detail spec, so callers
 * can import PoolDepositForm without the implementation being duplicated.
 */
export type PoolDepositFormProps = Omit<ComponentProps<typeof DepositTab>, "availableBalance">;

interface AccountBalance {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
  selling_liabilities?: string;
}

export function PoolDepositForm(props: PoolDepositFormProps) {
  const { network } = useWallet();
  const { currentUser, pool, tokenMeta } = props;
  const [revision, setRevision] = useState(0);
  const symbol = tokenMeta?.symbol;
  const decimals = tokenMeta?.decimals;
  const key = JSON.stringify([network, currentUser, pool.token, symbol, decimals, revision]);
  const [snapshot, setSnapshot] = useState<{ key: string; amount: bigint | null }>();

  useEffect(() => {
    if (!currentUser || !symbol || decimals === undefined) return;
    const controller = new AbortController();

    const loadBalance = async () => {
      const response = await fetch(`${getHorizonUrl(network)}/accounts/${currentUser}`, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Wallet balance unavailable");
      const { balances }: { balances: AccountBalance[] } = await response.json();
      const asset = balances.find((entry) =>
        symbol === "XLM"
          ? entry.asset_type === "native"
          : entry.asset_code === symbol && entry.asset_issuer === pool.token
      );
      return asset
        ? parseTokenAmount(asset.balance, decimals) -
            parseTokenAmount(asset.selling_liabilities ?? "0", decimals)
        : BigInt(0);
    };

    void loadBalance().catch(() => null).then((amount) => {
      if (!controller.signal.aborted) setSnapshot({ key, amount });
    });
    return () => controller.abort();
  }, [key, currentUser, network, pool.token, symbol, decimals]);

  return (
    <DepositTab
      {...props}
      availableBalance={snapshot?.key === key ? snapshot.amount : undefined}
      onSuccess={() => {
        setRevision((value) => value + 1);
        props.onSuccess();
      }}
    />
  );
}

export default PoolDepositForm;
