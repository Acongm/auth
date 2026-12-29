import type { ComponentProps } from 'react';
import { AccountProfileForm } from '@/components/account-profile-form';

export const AccountContent = (props: ComponentProps<typeof AccountProfileForm>) => (
  <main className="auth-screen mx-auto w-full max-w-3xl sm:px-6 sm:py-10">
    <div className="mb-4 sm:mb-8">
      <p className="hidden text-sm font-medium text-primary sm:block">Acongm Account</p>
      <h1 id="account-heading" tabIndex={-1} className="text-2xl font-semibold tracking-tight sm:mt-2 sm:text-3xl">账号与应用资料</h1>
      <p className="mt-2 hidden text-sm leading-6 text-muted-foreground sm:block">
        身份与会话由 Supabase Auth 管理；应用资料由 public.profiles 与 /api/user/* 管理。
      </p>
    </div>
    <AccountProfileForm {...props} />
  </main>
);
