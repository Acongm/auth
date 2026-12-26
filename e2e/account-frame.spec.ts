import { expect, test, type Page } from '@playwright/test';
import { installAccountUser, installAuthQualityGateMocks } from './fixtures/mock-quality-gate';

const auth = 'http://127.0.0.1:3100';
const shell = 'http://127.0.0.1:8127';
const docs = 'http://127.0.0.1:8128';

/**
 * __CUSTOM__TAG__
 * @purpose 用真实跨源页面走握手和导航，只模拟宿主发出的公开消息。
 * @reason 直接在账号页面合成 MessageEvent 不会验证 CSP、窗口来源和顶层登录。
 */
const openFrame = async (page: Page, origin: string, hash = '') => {
  // Chromium 把 route.fulfill 的宿主视为公网来源。仅允许该测试页访问本机的真实 Auth 服务。
  await page.context().grantPermissions(['local-network-access'], { origin });
  await page.route(origin + '/account', (route) => route.fulfill({
    contentType: 'text/html',
    body: `<script>
      window.addEventListener('message', ({ origin, source, data }) => {
        if (origin !== '${auth}' || source !== frames[0] || data?.app !== 'account') return;
        if (data.type === 'acongm:hello') {
          source.postMessage({ type: 'acongm:init', theme: 'dark', header: 'host', project: 'account' }, origin);
        }
        const row = document.createElement('output');
        row.dataset.type = data.type;
        row.textContent = JSON.stringify(data);
        document.body.append(row);
      });
      </script><iframe width="360" height="620" src="${auth}/account${hash}" referrerpolicy="origin"></iframe>`,
  }));
  await page.goto(origin + '/account');
  return page.frameLocator('iframe');
};

const message = (page: Page, type: string) => page.locator('output[data-type="acongm:' + type + '"]').first();

test('only account can be framed and frame requests cannot change authentication', async ({ request }) => {
  const account = await request.get('/account');
  expect(account.headers()['content-security-policy']).toContain('frame-ancestors https://acongm.com https://doc.acongm.com');
  expect(account.headers()['x-frame-options']).toBeUndefined();
  for (const path of ['/login', '/callback', '/logout']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.headers()['content-security-policy']).toBe("frame-ancestors 'none'");
    expect(response.headers()['x-frame-options']).toBe('DENY');
  }
  for (const path of ['/login', '/callback?code=test', '/?code=test', '/logout', '/account?code=test']) {
    const blocked = await request.get(path, { headers: { 'sec-fetch-dest': 'iframe' }, maxRedirects: 0 });
    expect(blocked.status()).toBe(403);
    expect(blocked.headers()['location']).toBeUndefined();
    expect(blocked.headers()['set-cookie']).toBeUndefined();
  }
});

test('untrusted parent cannot render an account page', async ({ page }) => {
  const blocked = page.waitForEvent('console', (msg) => msg.text().includes('frame-ancestors'));
  const frame = await openFrame(page, 'http://127.0.0.1:8129');
  await blocked;
  await expect(frame.locator('main')).toHaveCount(0);
  await expect(message(page, 'hello')).toHaveCount(0);
});

test('guest re-enters login in the top window and returns to the trusted document host', async ({ page }) => {
  await installAuthQualityGateMocks(page, { kind: 'none' });
  const frame = await openFrame(page, docs, '#settings');
  await expect(message(page, 'session-changed')).toHaveText('{"type":"acongm:session-changed","app":"account"}');
  await expect(frame.getByLabel('Display name')).toHaveCount(0);
  await frame.getByRole('button', { name: '登录或注册' }).click();
  await expect(page).toHaveURL((url) => url.origin === auth && url.pathname === '/login' &&
    url.searchParams.get('mode') === 'signin' && url.searchParams.get('return_to') === docs + '/account#settings');
  await expect(page.getByLabel('邮箱')).toBeVisible();
});

test('a saved profile asks the host to refresh without posting identity fields', async ({ page }) => {
  test.skip(!process.env.L5_SUPABASE_URL, 'Requires the disposable Auth stack');
  await installAccountUser(page);
  const frame = await openFrame(page, shell);
  const name = frame.getByLabel('Display name');
  await expect(name).toBeVisible();
  await name.fill('Private display name');
  await expect(message(page, 'session-changed')).toHaveCount(0);
  const request = page.waitForResponse('**/api/user/profile');
  await frame.getByRole('button', { name: '保存资料' }).press('Enter');
  expect((await request).status()).toBe(200);
  await expect(message(page, 'session-changed')).toHaveText('{"type":"acongm:session-changed","app":"account"}');
  const { userInfo } = await (await page.request.get('/api/auth/session')).json();
  expect(userInfo.displayName).toBe('Private display name');
});

test('account uses host theme and anchors, then removes private content on a rejected save', async ({ page }) => {
  await installAccountUser(page);
  const frame = await openFrame(page, shell, '#settings');
  await expect(message(page, 'header')).toHaveText('{"type":"acongm:header","app":"account","header":{}}');
  await expect(frame.getByRole('banner')).toHaveCount(0);
  await expect(frame.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(frame.getByRole('heading', { name: '界面偏好' })).toBeInViewport();
  await page.evaluate((origin) => {
    frames[0].postMessage({ type: 'acongm:theme', theme: 'light' }, origin);
    frames[0].postMessage({ type: 'acongm:replace', path: '/account' }, origin);
  }, auth);
  await expect(frame.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(frame.getByRole('heading', { name: '账号与应用资料' })).toBeInViewport();
  await expect(frame.getByRole('heading', { name: '账号与应用资料' })).toBeFocused();
  const name = frame.getByLabel('Display name');
  await name.fill('draft');
  await page.evaluate((origin) => {
    frames[0].postMessage({ type: 'acongm:replace', path: '/login' }, origin);
    frames[0].postMessage({ type: 'acongm:replace', path: '/account#settings' }, origin);
  }, auth);
  await expect(frame.getByRole('heading', { name: '界面偏好' })).toBeInViewport();
  await expect(frame.getByRole('region', { name: '界面偏好' })).toBeFocused();
  await expect(name).toHaveValue('draft');
  await page.route('**/api/user/profile', (route) => route.fulfill({ status: 403, json: { message: 'forbidden' } }));
  const save = frame.getByRole('button', { name: '保存资料' });
  await save.click();
  await expect(frame.getByText('forbidden')).toBeVisible();
  await expect(name).toHaveValue('draft');
  await expect(message(page, 'session-changed')).toHaveCount(0);
  await page.route('**/api/user/profile', (route) => route.fulfill({ status: 401, json: {} }));
  await save.click();
  await expect(message(page, 'session-changed')).toHaveText('{"type":"acongm:session-changed","app":"account"}');
  await expect(name).toHaveCount(0);
  await expect(frame.getByRole('button', { name: '登录或注册' })).toBeVisible();
});
