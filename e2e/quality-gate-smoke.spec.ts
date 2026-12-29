import { expect, test } from '@playwright/test';
import { createIsolatedAccount } from './fixtures/isolated-account';
import { MOCK_USER_EMAIL, installAuthQualityGateMocks } from './fixtures/mock-quality-gate';

test.describe('Platform v2 auth quality gate browser smoke (#37)', () => {
  test('login chrome exposes email and OAuth providers', async ({ page }, testInfo) => {
    await installAuthQualityGateMocks(page, { kind: 'none' });
    await page.goto('/login');

    await expect(page.getByRole('heading', { name: /登录到 Acongm|注册 Acongm/ })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByLabel('邮箱')).toBeVisible();
    await expect(page.getByLabel('密码')).toBeVisible();
    await expect(page.getByRole('button', { name: '使用 GitHub 登录' })).toBeVisible();
    await expect(page.getByRole('button', { name: '使用 Google 登录' })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('auth-login-chrome.png'),
      animations: 'disabled',
    });
  });

  test('the shared theme follows login and account navigation on narrow screens', async ({ page }) => {
    await installAuthQualityGateMocks(page, { kind: 'none' });
    await page.setViewportSize({ width: 320, height: 740 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/login');
    const header = page.getByRole('banner');
    const theme = header.getByRole('group', { name: '主题' });
    const toggle = theme.getByRole('button', { name: '主题' });
    const choose = async (name: string) => {
      await toggle.click();
      await page.getByRole('menuitem', { name }).click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    };
    await expect(page.getByLabel('邮箱')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: '邮箱登录' })).toBeInViewport();
    await expect(page.getByRole('button', { name: '使用 Google 登录' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await choose('切换到深色模式');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.goto('/account');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(header.getByRole('combobox', { name: '切换项目，当前账号' })).toBeInViewport();
    await choose('切换到跟随系统');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.setViewportSize({ width: 1024, height: 740 });
    await expect(theme.getByRole('button', { name: '切换到跟随系统' })).toHaveAttribute('aria-pressed', 'true');
    await theme.getByRole('button', { name: '切换到浅色模式' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(theme.getByRole('button', { name: '切换到浅色模式' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('anonymous account visitors cannot edit profile', async ({ page }, testInfo) => {
    await installAuthQualityGateMocks(page, { kind: 'anonymous' });
    await page.goto('/account');

    await expect(page.getByRole('heading', { name: '当前是访客身份' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole('button', { name: '登录或注册' })).toBeVisible();
    await expect(page.getByLabel('Display name')).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath('auth-account-anonymous.png'),
      animations: 'disabled',
    });
  });

  test('guest registration links the session, conflict waits for explicit sign-in', async ({ page, baseURL }) => {
    await installAuthQualityGateMocks(page, { kind: 'anonymous' });
    const linked: string[] = [];
    const logins: string[] = [];
    await page.route('**/auth/v1/authorize?**', async (route) => {
      logins.push(route.request().url());
      await route.fulfill({ status: 200, body: 'OAuth authorization' });
    });
    await page.route('**/auth/v1/user/identities/authorize?**', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      expect(request.headers().authorization).toMatch(/^Bearer /);
      linked.push(request.url());
      await route.fulfill({
        json: { url: baseURL + '/callback?error_code=identity_already_exists' },
      });
    });
    const destination = 'https://chat.acongm.com/c/demo';
    await page.goto('/login?provider=github&return_to=' + encodeURIComponent(destination));
    await expect(page.getByText(/该第三方身份已经属于另一个账号/)).toBeVisible();
    expect(new URL(page.url()).searchParams.get('return_to')).toBe(destination);
    expect(linked).toHaveLength(1);
    expect(logins).toHaveLength(0);
    await page.getByRole('button', { name: '使用 GitHub 登录' }).click();
    await expect(page.getByText('OAuth authorization')).toBeVisible();
    expect(logins).toHaveLength(1);
    expect(linked).toHaveLength(1);
  });

  test('preview denies unauthenticated user requests and filters callback destinations', async ({ request }) => {
    expect((await request.get('/api/user/me')).status()).toBe(process.env.L5_SUPABASE_URL ? 401 : 503);
    for (const [target, allowed] of [
      ['https://www.acongm.com/docs?q=test', true],
      ['https://chat.acongm.com/', true],
      ['https://example.org', false],
      ['http://chat.acongm.com/', false],
    ] as const) {
      const response = await request.get('/callback', {
        params: { error: 'access_denied', return_to: target },
        maxRedirects: 0,
      });
      const login = new URL(response.headers().location);
      expect(login.pathname).toBe('/login');
      expect(login.searchParams.get('error_code')).toBe('oauth_callback_failed');
      const returned = login.searchParams.get('return_to');
      if (allowed) expect(returned).toBe(target);
      else expect(returned).not.toBe(target);
    }
  });

  test('email sign-in establishes a durable session', async ({ page, request, baseURL }) => {
    const url = process.env.L5_SUPABASE_URL;
    if (!url) await installAuthQualityGateMocks(page, { kind: 'none' });
    const { email, password } = url
      ? await createIsolatedAccount(request)
      : { email: MOCK_USER_EMAIL, password: 'Test-login-' + crypto.randomUUID() };
    const account = baseURL + '/account#settings';
    const sessionRequest = page.waitForResponse('**/api/auth/session');
    await page.goto(account);
    const sessionResponse = await sessionRequest;
    expect(sessionResponse.status()).toBe(200);
    expect(sessionResponse.headers()['cache-control']).toContain('no-store');
    expect(await sessionResponse.json()).toMatchObject({ authenticated: false });
    await page.getByRole('button', { name: '登录或注册' }).click();
    await expect(page).toHaveURL(
      (url) => url.pathname === '/login' && url.searchParams.get('return_to') === account,
    );
    await page.getByLabel('邮箱').fill(email);
    await page.getByLabel('密码').fill(password);
    await page.getByRole('button', { name: '邮箱登录' }).click();
    await expect(page).toHaveURL(account);
    await expect(page.getByText(email, { exact: true }).first()).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Display name')).toBeVisible();
    if (url) {
      await page.goto('/logout?return_to=' + encodeURIComponent(account));
      await expect(page.getByRole('heading', { name: '当前是访客身份' })).toBeVisible();
      await expect(page.getByLabel('Display name')).toHaveCount(0);
    }
  });
});
