import { expect, test, type Page } from '@playwright/test';
import { installAccountUser, installAuthQualityGateMocks } from './fixtures/mock-quality-gate';

const auth = 'http://127.0.0.1:3100';
const shell = 'http://127.0.0.1:8127';
const docs = 'http://127.0.0.1:8128';

/**
 * __CUSTOM__TAG__
 * @purpose 两个测试宿主从独立 Auth 站点加载生产构建的联邦容器。
 * @reason 使用真实的页面、样式、路由订阅和账号请求，只代替 Shell 实现宿主接口。
 */
const openAccount = async (page: Page, origin: string, hash = '') => {
  await page.context().grantPermissions(['local-network-access'], { origin });
  if (process.env.L5_SUPABASE_URL) {
    await page.context().route(origin + '/api/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.replace('/api/account/', '/api/');
      const response = await route.fetch({ url: auth + path + url.search });
      await route.fulfill({ response });
    });
  }
  await page.route(origin + '/account', (route) => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html data-theme="dark">
      <style>html { --foreground: #fafafa; color: var(--foreground) }
        html[data-theme="light"] { --foreground: #111 }</style>
      <body><div id="slot"></div>
      <script src="${auth}/mf/remote.js"></script>
      <script type="module">
        const element = document.querySelector('#slot');
        const listeners = new Set();
        let snapshot;
        const update = () => {
          const localPath = location.pathname + location.hash;
          const theme = location.hash ? 'dark' : 'light';
          snapshot = { active: true, localPath, theme };
          document.documentElement.dataset.theme = theme;
          for (const fn of listeners) fn();
        };
        update();
        window.addEventListener('hashchange', update);
        const bridge = {
          apiBase: '/api/account',
          subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
          getSnapshot: () => snapshot,
          refreshSession(...args) {
            const row = document.createElement('output');
            row.textContent = JSON.stringify(args);
            document.body.append(row);
          },
        };
        await window.account.init({});
        const mod = (await window.account.get('./Module'))();
        mod.mount(element, { bridge });
        window.addEventListener('dispose', () => mod.unmount(element));
      </script></body></html>`,
  }));
  await page.goto(origin + '/account' + hash);
  await expect(page.locator('main')).toBeVisible();
  await expect(page.locator('iframe,header')).toHaveCount(0);
};

test('Auth pages deny embedding before changing authentication', async ({ request }) => {
  for (const path of ['/account', '/login', '/callback', '/logout']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.headers()['content-security-policy']).toBe("frame-ancestors 'none'");
    expect(response.headers()['x-frame-options']).toBe('DENY');
  }
  for (const path of ['/account', '/login', '/callback?code=test', '/?code=test', '/logout', '/account?code=test']) {
    const blocked = await request.get(path, { headers: { 'sec-fetch-dest': 'iframe' }, maxRedirects: 0 });
    expect(blocked.status()).toBe(403);
    expect(blocked.headers()['location']).toBeUndefined();
    expect(blocked.headers()['set-cookie']).toBeUndefined();
  }
});

test('missing configuration and a failed session stay retryable until the guest is confirmed', async ({ page }) => {
  const retry = Promise.withResolvers<void>();
  let sessions = 0;
  await page.route(shell + '/api/auth/public-config', (route) => route.fulfill({ status: 503, json: {} }));
  await page.route(shell + '/api/auth/session', async (route) => {
    sessions += 1;
    if (sessions === 1) return route.fulfill({ status: 503, json: {} });
    await retry.promise;
    return route.fulfill({ json: { configured: false, authenticated: false } });
  });
  await openAccount(page, shell);
  const alert = page.getByRole('alert');
  const guest = page.getByRole('button', { name: '登录或注册' });
  await expect(alert).toContainText('Session request failed');
  await expect(guest).toHaveCount(0);
  await expect(page.locator('output')).toHaveCount(0);
  await alert.getByRole('button', { name: '重试' }).press('Enter');
  await expect(page.getByText('正在读取账号状态…')).toBeVisible();
  await expect(alert).toHaveCount(0);
  await expect(guest).toHaveCount(0);
  await expect(page.locator('output')).toHaveCount(0);
  retry.resolve();
  await expect(guest).toBeVisible();
  await expect(page.locator('output')).toHaveText('[]');
  expect(sessions).toBe(2);
});

test('guest re-enters login in the top window and returns to the document host', async ({ page }) => {
  await installAuthQualityGateMocks(page, { kind: 'none' });
  await openAccount(page, docs, '#settings');
  await expect(page.locator('output')).toHaveText('[]');
  await expect(page.getByLabel('Display name')).toHaveCount(0);
  await page.getByRole('button', { name: '登录或注册' }).click();
  await expect(page).toHaveURL((url) => url.origin === auth && url.pathname === '/login' &&
    url.searchParams.get('mode') === 'signin' && url.searchParams.get('return_to') === docs + '/account#settings');
  await expect(page.getByLabel('邮箱')).toBeVisible();
});

test('a saved profile requests a session refresh without passing identity fields', async ({ page }) => {
  test.skip(!process.env.L5_SUPABASE_URL, 'Requires the disposable Auth stack');
  await installAccountUser(page);
  await openAccount(page, shell);
  const name = page.getByLabel('Display name');
  await name.fill('Private display name');
  await expect(page.locator('output')).toHaveCount(0);
  const request = page.waitForResponse('**/api/account/user/profile');
  await page.getByRole('button', { name: '保存资料' }).press('Enter');
  expect((await request).status()).toBe(200);
  await expect(page.locator('output')).toHaveText('[]');
  const { userInfo } = await (await page.request.get('/api/auth/session')).json();
  expect(userInfo.displayName).toBe('Private display name');
});

test('unmount removes private account content and its subscription', async ({ page }) => {
  await installAccountUser(page);
  await openAccount(page, shell);
  await expect(page.getByLabel('Display name')).toBeVisible();
  const model = page.getByRole('combobox', { name: '默认模型', exact: true });
  await expect(model).toHaveAccessibleDescription('必须是服务端 allow-list 中的模型。');
  await model.press('Enter');
  await expect(page.locator('#slot').getByRole('listbox')).toBeVisible();
  await expect(page.getByRole('option', { name: '跟随系统' })).toHaveCSS('display', 'flex');
  await page.keyboard.press('Escape');
  await expect(model).toBeFocused();
  await model.click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('dispose')));
  await expect(page.locator('main')).toHaveCount(0);
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await page.evaluate(() => { location.hash = 'settings'; });
  await expect(page.getByLabel('Display name')).toHaveCount(0);
});

test('account uses host theme and anchors, then removes private content on a rejected save', async ({ page }) => {
  await installAccountUser(page);
  await openAccount(page, shell, '#settings');
  await expect(page.locator('main')).toHaveCSS('color', 'rgb(250, 250, 250)');
  await expect(page.getByRole('heading', { name: '界面偏好' })).toBeInViewport();
  await page.evaluate(() => { location.hash = ''; });
  await expect(page.locator('main')).toHaveCSS('color', 'rgb(17, 17, 17)');
  await expect(page.getByRole('heading', { name: '账号与应用资料' })).toBeInViewport();
  await expect(page.getByRole('heading', { name: '账号与应用资料' })).toBeFocused();
  const name = page.getByLabel('Display name');
  await name.fill('draft');
  await page.evaluate(() => { location.hash = 'settings'; });
  await expect(page.getByRole('heading', { name: '界面偏好' })).toBeInViewport();
  await expect(page.getByRole('region', { name: '界面偏好' })).toBeFocused();
  await expect(name).toHaveValue('draft');
  await page.route('**/api/account/user/profile', (route) => route.fulfill({ status: 403, json: { message: 'forbidden' } }));
  const save = page.getByRole('button', { name: '保存资料' });
  await save.click();
  await expect(page.getByText('forbidden')).toBeVisible();
  await expect(name).toHaveValue('draft');
  await expect(page.locator('output')).toHaveCount(0);
  await page.route('**/api/account/user/profile', (route) => route.fulfill({ status: 401, json: {} }));
  await save.click();
  await expect(page.locator('output')).toHaveText('[]');
  await expect(name).toHaveCount(0);
  await expect(page.getByRole('button', { name: '登录或注册' })).toBeVisible();
});
