import { PlatformHeader } from '@acongm-peng/platform-header';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import '@acongm-peng/platform-header/style.css';

const home = process.env.NEXT_PUBLIC_SHELL_URL || 'https://acongm.com/';
const urls = { home, edu: 'https://edu.acongm.com/', life: new URL('/life', home).href, notes: new URL('/notes', home).href, docs: new URL('/doc/core', home).href, chat: new URL('/chat', home).href };

export const PlatformBar = ({ current }: { current: 'account' | 'login' }) => (
  <PlatformHeader current={current} urls={urls} logo="/platform-logo.jpg" actions={<ThemeToggle />} />
);
