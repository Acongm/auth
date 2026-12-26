'use client';

import { useEffect, useState } from 'react';
import { useShellFrame } from '@/lib/legacy-host';
import { applyTheme, watchSystemTheme, type AcongmTheme } from '@acongm-peng/platform-header/theme';
import { AccountContent } from '@/components/account-content';
import { PlatformBar } from '@/components/platform-bar';

/**
 * __CUSTOM__TAG__
 * @purpose 在资料和偏好之间切换时对齐锚点。
 * @reason 宿主已写历史，重新加载页面会丢失未保存的表单。
 */
const replace = (path: string) => {
  window.history.replaceState(window.history.state, '', path);
  if (window.location.hash === '#settings') {
    const section = document.getElementById('settings');
    section?.focus({ preventScroll: true });
    section?.scrollIntoView();
  } else {
    document.getElementById('account-heading')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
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
      <AccountContent shellOrigin={shellOrigin} notifySessionChange={notifySessionChange} />
    </>
  );
}
