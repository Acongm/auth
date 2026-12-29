import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BaseUIProvider } from '@acongm-peng/base-ui';
import type { RemoteProps } from '@acongm-peng/platform-header/remote';
import { AccountContent } from '@/components/account-content';

declare const __ACCOUNT_STYLES__: string;

const Account = ({ bridge }: RemoteProps) => {
  const { localPath, active } = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot);
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!active) return;
    const settings = localPath.endsWith('#settings');
    const target = page.current?.querySelector<HTMLElement>(settings ? '#settings' : '#account-heading');
    target?.focus({ preventScroll: true });
    (settings ? target : page.current)?.scrollIntoView({ block: 'start' });
  }, [active, localPath]);

  return <div ref={page}>
    <AccountContent shellOrigin={location.origin} notifySessionChange={bridge.refreshSession}
      baseUrl={bridge.apiBase + '/user'} />
  </div>;
};

const roots = new WeakMap<HTMLElement, Root>();

/**
 * __CUSTOM__TAG__
 * @purpose 只暴露资料维护页面，登录和 OAuth 仍由独立站顶层完成。
 * @reason 通过账号应用自己的 React 19 和样式树渲染，宿主只接收会话复查通知。
 */
export const mount = (element: HTMLElement, props: RemoteProps) => {
  if (roots.has(element)) return;
  element.dataset.acAccount = '';
  const styles = document.createElement('style');
  styles.textContent = __ACCOUNT_STYLES__;
  const content = document.createElement('div');
  element.replaceChildren(styles, content);
  const root = createRoot(content);
  roots.set(element, root);
  root.render(
    <BaseUIProvider portalContainer={element}>
      <Account {...props} />
    </BaseUIProvider>,
  );
};

/** 离开账号页时卸载私有表单及其会话订阅。 */
export const unmount = (element: HTMLElement) => {
  const root = roots.get(element);
  roots.delete(element);
  if (!root) return;
  delete element.dataset.acAccount;
  element.replaceChildren();
  queueMicrotask(() => root.unmount());
};
