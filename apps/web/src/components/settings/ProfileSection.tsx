"use client";

import { useState, useEffect } from "react";
import { ProfileForm, ProfileFormValues } from "@/components/forms/ProfileForm";
import { LinkoraClient } from "linkora-sdk";

interface ProfileSectionProps {
  address: string;
}

const rpcUrl =
  process.env.NEXT_PUBLIC_SOROBAN_RPC_URL ||
  process.env.NEXT_PUBLIC_RPC_URL ||
  "https://soroban-testnet.stellar.org";
const networkPassphrase =
  process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE || "Test SDF Network ; September 2015";

function profileClient() {
  return new LinkoraClient({
    contractId: process.env.NEXT_PUBLIC_CONTRACT_ID || "",
    rpcUrl,
    networkPassphrase,
  });
}

export function ProfileSection({ address }: ProfileSectionProps) {
  const [initialValues, setInitialValues] = useState<Partial<ProfileFormValues>>({});
  const [loading, setLoading] = useState(true);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      try {
        const profile = await profileClient().getProfile(address);
        if (active && profile) {
          setInitialValues({
            username: profile.username,
            creatorToken: profile.creator_token,
          });
        }
      } catch (error) {
        console.error("Failed to load profile:", error);
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProfile();
    return () => {
      active = false;
    };
  }, [address]);

  async function handleSubmit(values: ProfileFormValues) {
    setErrorMessage("");
    setSuccessMessage("");
    try {
      const { signTransaction } = await import("@stellar/freighter-api");
      const { rpc: rpcModule, Transaction } = await import("@stellar/stellar-sdk");

      const creatorToken = values.creatorToken || address;
      const txXdr = await profileClient().prepareSetProfileTx(address, values.username, creatorToken);
      const signedXdr = await signTransaction(txXdr, {
        networkPassphrase,
        accountToSign: address,
      });

      const server = new rpcModule.Server(rpcUrl);
      const tx = new Transaction(signedXdr, networkPassphrase);
      const result = await server.sendTransaction(tx);

      if (result.status !== "PENDING" && result.status !== "DUPLICATE") {
        throw new Error(`Profile registration rejected: ${result.status}`);
      }

      await waitForConfirmation(server, result.hash);

      setSuccessMessage("Profile updated successfully!");
      setInitialValues({
        username: values.username,
        creatorToken,
      });

    } catch (error) {
      console.error("Failed to update profile:", error);
      setErrorMessage("Save unconfirmed. Check your wallet and connection, then retry if the update is missing.");
    }
  }

  if (loading) {
    return (
      <section className="bg-white rounded-lg border border-gray-200 p-6">
        <h2 className="text-xl font-semibold mb-4">Profile</h2>
        <p className="text-gray-500">Loading profile...</p>
      </section>
    );
  }

  return (
    <section className="bg-white rounded-lg border border-gray-200 p-6">
      <h2 className="text-xl font-semibold mb-4">Profile</h2>
      <p className="text-sm text-gray-600 mb-4">Update your username and creator token settings.</p>

      {successMessage && (
        <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm" role="status">
          {successMessage}
        </div>
      )}

      <ProfileForm
        onSubmit={handleSubmit}
        initialValues={initialValues}
        submitError={errorMessage}
      />

      {initialValues.creatorToken && (
        <div className="mt-4 p-3 bg-gray-50 rounded-lg">
          <p className="text-xs text-gray-500 mb-1">Creator Token Address (read-only)</p>
          <div className="flex items-center gap-2">
            <code className="text-xs font-mono text-gray-700 break-all">
              {initialValues.creatorToken}
            </code>
            <a
              href={`/creator/wizard?token=${initialValues.creatorToken}`}
              className="text-xs text-violet-600 hover:text-violet-700 whitespace-nowrap"
            >
              Manage →
            </a>
          </div>
        </div>
      )}
    </section>
  );
}

async function waitForConfirmation(
  server: any,
  hash: string,
  maxAttempts = 20,
  intervalMs = 3000
): Promise<void> {
  const interval = process.env.NODE_ENV === "test" ? 0 : intervalMs;
  for (let i = 0; i < maxAttempts; i++) {
    await new Promise((r) => setTimeout(r, interval));
    const tx = await server.getTransaction(hash);
    if (tx.status === "SUCCESS") return;
    if (tx.status === "FAILED") throw new Error(`Transaction ${hash} failed on-chain.`);
  }
  throw new Error(`Transaction ${hash} timed out waiting for confirmation.`);
}
