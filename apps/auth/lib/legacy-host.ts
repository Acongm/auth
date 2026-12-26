'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { Project } from '@acongm-peng/platform-header';
export type FrameApp = 'portal' | 'chat' | 'edu' | 'account';
type App = FrameApp;
type Shortcut = { label: string; path: string; description?: string };
/** 子应用提供可序列化的导航信息，业务数据和具体操作留在子应用中。 */
export type FrameHeader = {
  detail?: string;
  shortcuts?: readonly (Shortcut & { items?: readonly Shortcut[] })[];
  search?: boolean;
  sidebar?: boolean;
};
export type HeaderAction = 'search' | 'sidebar';

type Theme = 'light' | 'dark' | 'system';
type Options = {
  app: App;
  header?: FrameHeader;
  onHeaderAction?: (action: HeaderAction) => void;
  replace: (path: string) => void;
  setTheme: (theme: Theme) => void;
};

const isLocal = (name: string) => name === 'localhost' || name === '127.0.0.1';
const trustedShell = (origin: string) => {
  if (origin === 'https://acongm.com' || origin === 'https://doc.acongm.com')
    return true;
  if (!isLocal(location.hostname)) return false;
  return [8127, 8128].some(
    (port) => origin === 'http://' + location.hostname + ':' + port,
  );
};

/**
 * __CUSTOM__TAG__
 * @purpose 只同步公开页面、知识引用和获准的书桌位置，账号维护仅支持两个公开锚点。
 * @reason 登录、退出与 OAuth 回调只能在顶层运行，不能通过跨站消息携带凭据。
 */
export const publicPath = (app: App, url: URL): string | undefined => {
  const { pathname, hash } = url;
  try {
    if (/[\\\u0000-\u001f]/.test(decodeURIComponent(pathname))) return;
  } catch {
    return;
  }
  if (app === 'account') {
    if (pathname !== '/account' || url.search || (hash && hash !== '#settings'))
      return;
    return pathname + hash;
  }
  if (app === 'edu') {
    if (pathname !== '/') return;
    if (
      hash &&
      !/^#(?:[1-6]-(?:A|B|C|Story|Extend|Letters|full|original)|review-(?:words|daily|project1|project2|test1-2|test3)|chinese(?:\/(?:book|read|recite|write|files))?|math(?:\/(?:book|work|quiz|answers|files))?)$/.test(
        hash,
      )
    )
      return;
    return '/' + hash;
  }
  const allowed =
    app === 'chat'
      ? /^\/(?:t\/[\w-]+\/?|c\/[\w-]+(?:\/.*)?)?$/
      : /^\/(?:docs(?:\/.*)?)?$/;
  if (!allowed.test(pathname)) return;
  const query = new URLSearchParams();
  if (app === 'chat') {
    for (const key of ['domain', 'module', 'slug', 'title']) {
      const value = url.searchParams.get(key);
      if (value !== null) query.set(key, value);
    }
  }
  const anchor = /[?&=]|%3d|%26|%3f/i.test(hash) ? '' : hash;
  return pathname + (query.size ? '?' + query : '') + anchor;
};

/**
 * __CUSTOM__TAG__
 * @purpose 在唯一可信的父窗口握手后交接顶栏、主题与页面位置。
 * @reason 各站也能独立访问，父站只能收到动作和失效通知，不能获得业务会话。
 */
export const useShellFrame = ({
  app,
  setTheme,
  replace,
  header,
  onHeaderAction,
}: Options) => {
  const [shellOrigin, setShellOrigin] = useState<string>();
  const [hosted, setHosted] = useState(false);
  const [project, setProject] = useState<Project | 'account'>(app);
  const parentOrigin = useRef<string | undefined>(undefined);
  const hostOwnsHeader = useRef(false);
  const actions = useRef({ setTheme, replace, onHeaderAction });
  useEffect(() => {
    actions.current = { setTheme, replace, onHeaderAction };
  }, [setTheme, replace, onHeaderAction]);

  const openProject = useCallback(
    (target: Project) => {
      const origin = parentOrigin.current;
      if (target === 'edu' && !hosted) {
        window.open('https://edu.acongm.com/', '_blank', 'noopener,noreferrer');
        return;
      }
      if (origin) {
        window.parent.postMessage(
          { type: 'acongm:project', app, project: target },
          origin,
        );
        return;
      }
      const routes = {
        portal: '/',
        docs: '/doc/core',
        chat: '/chat',
        edu: '/edu',
      };
      const home = isLocal(location.hostname)
        ? 'http://' + location.hostname + ':8127'
        : 'https://acongm.com';
      if (window.parent === window)
        window.location.assign(home + routes[target]);
      // 握手期间不允许子应用接管顶层页面。
      else if (document.referrer) {
        const targetOrigin = new URL(document.referrer).origin;
        if (trustedShell(targetOrigin))
          window.parent.postMessage(
            { type: 'acongm:project', app, project: target },
            targetOrigin,
          );
      }
    },
    [app, hosted],
  );
  const notifySessionChange = useCallback(() => {
    const origin = parentOrigin.current;
    if (origin && app === 'account') {
      window.parent.postMessage(
        { type: 'acongm:session-changed', app },
        origin,
      );
    }
  }, [app]);
  const notify = useCallback(() => {
    const origin = parentOrigin.current;
    if (!origin) return;
    const path = publicPath(app, new URL(location.href));
    if (path)
      window.parent.postMessage({ type: 'acongm:location', app, path }, origin);
  }, [app]);

  useEffect(() => {
    const parent = window.parent;
    if (parent === window) return;
    const receive = ({ source, origin, data }: MessageEvent<unknown>) => {
      if (source !== parent || !trustedShell(origin)) return;
      if (!data || typeof data !== 'object' || !('type' in data)) return;
      if (data.type !== 'acongm:init' && parentOrigin.current !== origin)
        return;
      if (
        data.type === 'acongm:replace' &&
        'path' in data &&
        typeof data.path === 'string'
      ) {
        if (!/^\/(?![\\/])/.test(data.path)) return;
        const target = new URL(data.path, location.origin);
        if (target.origin !== location.origin) return;
        const path = publicPath(app, target);
        if (path && path !== publicPath(app, new URL(location.href)))
          actions.current.replace(path);
        return;
      }
      if (data.type === 'acongm:header-action' && 'action' in data) {
        if (data.action === 'search' || data.action === 'sidebar')
          actions.current.onHeaderAction?.(data.action);
        return;
      }
      if (data.type === 'acongm:project' && 'project' in data) {
        if (
          data.project === 'portal' ||
          data.project === 'chat' ||
          data.project === 'account' ||
          data.project === 'edu' ||
          data.project === 'docs'
        )
          setProject(data.project);
        return;
      }
      if (data.type !== 'acongm:init' && data.type !== 'acongm:theme') return;
      if (!('theme' in data)) return;
      const theme = data.theme;
      if (theme !== 'light' && theme !== 'dark' && theme !== 'system') return;
      actions.current.setTheme(theme);
      if (data.type === 'acongm:init') {
        parentOrigin.current = origin;
        setShellOrigin(origin);
        hostOwnsHeader.current = 'header' in data && data.header === 'host';
        setHosted(hostOwnsHeader.current);
        if (
          'project' in data &&
          (data.project === 'portal' ||
            data.project === 'chat' ||
            data.project === 'account' ||
            data.project === 'edu' ||
            data.project === 'docs')
        )
          setProject(data.project);
        notify();
      }
    };

    const navigate = (event: MouseEvent) => {
      const origin = parentOrigin.current;
      if (
        !origin ||
        event.defaultPrevented ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download'))
        return;
      const url = new URL(link.href);
      if (
        app === 'account' &&
        url.origin === location.origin &&
        !publicPath(app, url)
      ) {
        link.target = '_top';
        return;
      }
      if (url.origin === location.origin || !/^https?:$/.test(url.protocol))
        return;
      if (
        trustedShell(url.origin) &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !event.altKey
      ) {
        const project = url.pathname === '/' ? 'portal' : undefined;
        if (project) {
          event.preventDefault();
          parent.postMessage({ type: 'acongm:navigate', app: 'home' }, origin);
          return;
        }
        if (/^\/chat(?:\/|$)/.test(url.pathname)) {
          const path = publicPath(
            'chat',
            new URL(
              (url.pathname.slice(5) || '/') + url.search + url.hash,
              url.origin,
            ),
          );
          if (path) {
            event.preventDefault();
            parent.postMessage(
              { type: 'acongm:navigate', app: 'chat', path },
              origin,
            );
            return;
          }
        }
      }
      if (
        url.origin === 'https://auth.acongm.com' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey
      ) {
        const path = publicPath('account', url);
        if (path && hostOwnsHeader.current) {
          event.preventDefault();
          parent.postMessage(
            { type: 'acongm:navigate', app: 'account', path },
            origin,
          );
          return;
        }
      }
      if (
        trustedShell(url.origin) ||
        url.origin === 'https://auth.acongm.com'
      ) {
        link.target = '_top';
        return;
      }
      let target: App;
      if (url.origin === 'https://chat.acongm.com') target = 'chat';
      else if (url.origin === 'https://www.acongm.com') target = 'portal';
      else return;
      const path = publicPath(target, url);
      if (
        !path ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      event.preventDefault();
      parent.postMessage(
        { type: 'acongm:navigate', app: target, path },
        origin,
      );
    };

    const themeChanged = () => {
      const origin = parentOrigin.current;
      if (origin)
        parent.postMessage({ type: 'acongm:theme-changed', app }, origin);
    };
    window.addEventListener('acongm-theme-change', themeChanged);
    window.addEventListener('message', receive);
    window.addEventListener('hashchange', notify);
    window.addEventListener('popstate', notify);
    document.addEventListener('click', navigate, true);
    // 跨域来源策略允许省略 referrer。只向登记的宿主发送无业务数据的握手。
    const origin = document.referrer
      ? new URL(document.referrer).origin
      : location.ancestorOrigins?.[0];
    if (origin && trustedShell(origin))
      parent.postMessage({ type: 'acongm:hello', app }, origin);
    return () => {
      parentOrigin.current = undefined;
      window.removeEventListener('acongm-theme-change', themeChanged);
      window.removeEventListener('message', receive);
      window.removeEventListener('hashchange', notify);
      window.removeEventListener('popstate', notify);
      document.removeEventListener('click', navigate, true);
    };
  }, [app, notify]);
  useEffect(() => {
    const origin = parentOrigin.current;
    if (!hosted || !origin) return;
    window.parent.postMessage(
      { type: 'acongm:header', app, header: header ?? {} },
      origin,
    );
  }, [hosted, app, header]);
  return {
    embedded: !!shellOrigin,
    shellOrigin,
    hosted,
    notify,
    notifySessionChange,
    openProject,
    project,
  };
};
