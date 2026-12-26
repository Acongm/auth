'use client';

import { useEffect, useState } from 'react';
import { useShellFrame } from '@acongm-peng/platform-header/bridge';
import { applyTheme, watchSystemTheme, type AcongmTheme } from '@acongm-peng/platform-header/theme';
import { AccountProfileForm } from '@/components/account-profile-form';
import { PlatformBar } from '@/components/platform-bar';

/**
 * __CUSTOM__TAG__
 * @purpose 在资料和偏好之间切换时对齐锚点。
 * @reason 宿主已写历史，重新加载页面会丢失未保存的表单。
 */
const replace = (path: string) => {
  window.history.replaceState(window.history.state, '', path);
  if (window.location.hash === '#settings') document.getElementById('settings')?.scrollIntoView();
  else window.scrollTo(0, 0);
};

/**
 * __CUSTOM__TAG__
 * @purpose 向完成握手的 Shell 交接页头、主题与公开路径。
 * @reason 独立打开时需要保留导航，账号数据始终由 Auth 管理。
 */
export default function AccountPage() {
  const [theme, setTheme] = useState<AcongmTheme>();
  const { hosted, shellOrigin, notifySessionChange } = useShellFrame({
    app: 'account',
    replace,
    setTheme,
  });

  useEffect(() => {
    if (!theme) return;
    applyTheme(theme);
    return watchSystemTheme(theme);
  }, [theme]);

  return (
    <>
      {!hosted && <PlatformBar current="account" />}
      <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <div className="mb-8">
          <p className="text-sm font-medium text-primary">Acongm Account</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">账号与应用资料</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            身份与会话由 Supabase Auth 管理；应用资料由 public.profiles 与 /api/user/* 管理。
          </p>
        </div>
        <AccountProfileForm shellOrigin={shellOrigin} notifySessionChange={notifySessionChange} />
      </main>
    </>
  );
}
