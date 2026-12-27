'use client';

import { ProfileSection } from '@/components/settings/ProfileSection';
import { useWallet } from '@/hooks/useWallet';

export default function ProfileEditPage() {
  const { address, connected } = useWallet();

  if (!connected || !address) {
    return (
      <div className="container mx-auto px-4 py-8 max-w-md">
        <p className="text-gray-600">Connect your wallet to create or edit your profile.</p>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-8 max-w-md">
      <h1 className="text-2xl font-bold mb-6">Edit Profile</h1>
      <ProfileSection key={address} address={address} />
    </div>
  );
}
