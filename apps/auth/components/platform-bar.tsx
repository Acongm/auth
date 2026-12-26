import { PlatformHeader } from '@acongm-peng/platform-header';
import type { ReactNode } from 'react';
import '@acongm-peng/platform-header/style.css';

const home = process.env.NEXT_PUBLIC_SHELL_URL || 'https://acongm.com/';
const urls = { home, docs: new URL('/doc/core', home).href, chat: new URL('/chat', home).href };

export const PlatformBar = ({ actions, current }: {
  actions: ReactNode;
  current: 'account' | 'login';
}) => <PlatformHeader current={current} urls={urls} logo="/platform-logo.jpg" actions={actions} />;
