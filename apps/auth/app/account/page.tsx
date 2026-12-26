'use client';

import { AccountContent } from '@/components/account-content';
import { PlatformBar } from '@/components/platform-bar';

export default function AccountPage() {
  return (
    <>
      <PlatformBar current="account" />
      <AccountContent />
    </>
  );
}
