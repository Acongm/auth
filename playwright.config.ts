import { defineConfig, devices } from '@playwright/test';

const MOCK_SUPABASE_URL = 'http://mock-supabase.test';
const MOCK_ANON_KEY = 'mock-anon-key';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 1 : undefined,
  timeout: 60_000,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:3100',
    channel: process.env.PLAYWRIGHT_CHANNEL,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm --filter @acongm-peng/config build && pnpm --filter @acongm/auth-app build:remote && pnpm --filter @acongm/auth-app dev',
    url: 'http://127.0.0.1:3100',
    reuseExistingServer: !process.env.CI && !process.env.L5_SUPABASE_URL,
    timeout: 120_000,
    env: {
      NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:3100',
      NEXT_PUBLIC_SUPABASE_URL: process.env.L5_SUPABASE_URL || MOCK_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.L5_SUPABASE_KEY || MOCK_ANON_KEY,
      NEXT_PUBLIC_AUTH_URL: 'http://127.0.0.1:3100',
      NEXT_PUBLIC_AUTH_LOCAL: '1',
      USER_API_UPSTREAM_URL: process.env.L5_SUPABASE_URL ? 'http://127.0.0.1:3101/api/user' : '',
      AUTH_SESSION_URL: process.env.L5_SUPABASE_URL ? 'http://127.0.0.1:3101/api/auth/session' : '',
      VERCEL_ENV: 'preview',
    },
  },
});
