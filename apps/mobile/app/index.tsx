import React from "react";
import { Redirect, useLocalSearchParams, useRootNavigationState } from "expo-router";
import { useNetwork } from "../hooks/useNetwork";
import { useWallet } from "../hooks/useWallet";
import { parseDeepLink } from "../utils/deepLinks";

export default function Index() {
  const { launchPost } = useLocalSearchParams();
  const navigation = useRootNavigationState();
  const { ready } = useNetwork();
  const { state } = useWallet();
  const post =
    typeof launchPost === "string" ? parseDeepLink("linkora://post/" + launchPost) : null;

  if (!post) return <Redirect href="/feed" />;
  if (!navigation?.key || !ready || state === "loading") return null;

  // Replace the launch route so back navigation cannot replay the intent.
  return <Redirect href={post.path} />;
}
