import { expect, test } from '@playwright/test';
import { createIsolatedAccount } from './fixtures/isolated-account';

/**
 * __CUSTOM__TAG__
 * @purpose 在同一浏览器里验证两个真实账号的资料、偏好和重新登录。
 * @reason 仅使用隔离 Supabase 和 Nest，保留浏览器、同源代理、会话及数据库之间的完整请求链。
 */
test('isolated account saves survive reload and re-login without crossing users', async ({
  page, request, baseURL,
}) => {
  test.skip(!process.env.CI && !process.env.L5_SUPABASE_URL, 'Requires the disposable Auth stack');
  const first = await createIsolatedAccount(request);
  const second = await createIsolatedAccount(request);
  expect(second.id).not.toBe(first.id);
  const account = baseURL + '/account';
  const name = page.getByLabel('Display name');
  const avatar = page.getByLabel('Avatar URL');
  const preferences = page.getByLabel('Preferences (JSON object)');
  const language = page.getByLabel('Language');
  const theme = page.getByRole('combobox', { name: 'Theme' });
  const model = page.getByRole('combobox', { name: '默认模型' });
  const prompt = page.getByLabel('默认 Prompt');
  const signIn = async (user: typeof first) => {
    await page.getByRole('button', { name: '登录或注册' }).click();
    await page.getByLabel('邮箱').fill(user.email);
    await page.getByLabel('密码').fill(user.password);
    await page.getByRole('button', { name: '邮箱登录' }).press('Enter');
    await expect(page).toHaveURL(account);
    await expect(page.getByText(user.id, { exact: true })).toBeVisible();
    await expect(page.getByText(user.email, { exact: true }).first()).toBeVisible();
  };
  const signOut = async () => {
    await page.goto('/logout?return_to=' + encodeURIComponent(account));
    await expect(page.getByRole('heading', { name: '当前是访客身份' })).toBeVisible();
    await expect(name).toHaveCount(0);
    await expect(prompt).toHaveCount(0);
    const session = await (await page.request.get('/api/auth/session')).json();
    expect(session.authenticated).toBe(false);
    expect(session.user).toBeNull();
    expect((await page.request.get('/api/user/me')).status()).toBe(401);
  };
  const save = async (area: 'profile' | 'settings', patch: object, status = 200) => {
    const control = page.getByRole('button', { name: area === 'profile' ? '保存资料' : '保存偏好' });
    const pending = page.waitForResponse('**/api/user/' + area);
    await control.press('Enter');
    const response = await pending;
    expect(response.request().method()).toBe('PATCH');
    expect(response.request().postDataJSON()).toEqual(patch);
    expect(response.status()).toBe(status);
    await expect(control).toBeFocused();
    if (status === 200) {
      await expect(page.getByRole('status').filter({ hasText: '已保存。' })).toBeVisible();
    }
  };
  const saved = async () => {
    await expect(name).toHaveValue('First account');
    await expect(avatar).toHaveValue('');
    await expect(preferences).toHaveValue(JSON.stringify({ compact: true }, null, 2));
    await expect(theme).toHaveText('深色');
    await expect(model).toHaveText('deepseek-v4-pro');
    await expect(prompt).toHaveValue('First prompt');
    const { userInfo } = await (await page.request.get('/api/auth/session')).json();
    expect(userInfo).toMatchObject({ id: first.id, displayName: 'First account' });
  };

  await page.goto(account);
  await signIn(first);
  await avatar.fill('https://example.com/avatar.png');
  await preferences.fill('{"compact":true}');
  await save('profile', { avatarUrl: 'https://example.com/avatar.png', preferences: { compact: true } });
  await name.fill('First account');
  await save('profile', { displayName: 'First account' });
  await expect(avatar).toHaveValue('https://example.com/avatar.png');
  await avatar.clear();
  await save('profile', { avatarUrl: null });

  await theme.click();
  await page.getByRole('option', { name: '深色', exact: true }).click();
  await save('settings', { theme: 'dark' });
  await expect(model).toHaveText('跟随系统');
  await model.click();
  await expect(page.getByRole('option', { name: 'deepseek-flash', exact: true })).toHaveCount(1);
  await expect(page.getByRole('option', { name: 'deepseek-v4-flash', exact: true })).toHaveCount(0);
  await page.getByRole('option', { name: 'deepseek-v4-pro', exact: true }).click();
  await prompt.fill('First prompt');
  await save('settings', { defaultModel: 'deepseek-v4-pro', defaultPrompt: 'First prompt' });
  await language.fill('x');
  await save('settings', { language: 'x' }, 400);
  await expect(page.getByRole('region', { name: '界面偏好' }).getByRole('alert')).toBeVisible();
  await expect(language).toHaveValue('x');
  const read = page.waitForResponse('**/api/user/me');
  await page.reload();
  expect(await (await read).json()).toMatchObject({
    id: first.id,
    profile: { display_name: 'First account', avatar_url: null, preferences: { compact: true } },
    settings: { language: 'zh-CN', overrides: { chat: { defaultModel: 'deepseek-v4-pro' } } },
  });
  await saved();

  await signOut();
  await signIn(second);
  await expect(name).toHaveValue('');
  await expect(preferences).toHaveValue('{}');
  await expect(theme).toHaveText('跟随系统');
  await expect(model).toHaveText('跟随系统');
  await expect(prompt).toHaveValue('');
  await name.fill('Second account');
  await save('profile', { displayName: 'Second account' });
  await signOut();
  await signIn(first);
  await saved();
  await model.click();
  await page.getByRole('option', { name: '跟随系统', exact: true }).click();
  await prompt.clear();
  await save('settings', { defaultModel: null, defaultPrompt: null });
  await page.reload();
  await expect(model).toHaveText('跟随系统');
  await expect(prompt).toHaveValue('');
  await expect(theme).toHaveText('深色');
});
