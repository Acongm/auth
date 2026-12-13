import { expect, test } from '@playwright/test';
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

  test('email sign-in establishes a durable session', async ({ page, request, baseURL }) => {
    await installAuthQualityGateMocks(page, { kind: 'none' });
    const email = process.env.L5_SUPABASE_URL
      ? 'login-' + crypto.randomUUID() + '@example.com'
      : MOCK_USER_EMAIL;
    const password = 'Test-login-' + crypto.randomUUID();
    const url = process.env.L5_SUPABASE_URL;
    if (url) {
      expect(new URL(url).hostname).toBe('127.0.0.1');
      const signup = await request.post(url + '/auth/v1/signup', {
        headers: { apikey: process.env.L5_SUPABASE_KEY! },
        data: { email, password },
      });
      expect(signup.ok()).toBeTruthy();
    }
    const account = baseURL + '/account';
    await page.goto('/login?return_to=' + encodeURIComponent(account));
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
