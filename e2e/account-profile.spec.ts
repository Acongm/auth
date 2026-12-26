import { expect, test, type Page } from '@playwright/test';
import { installAccountUser } from './fixtures/mock-quality-gate';

/**
 * __CUSTOM__TAG__
 * @purpose 让编辑和保存响应的顺序可控，并验证实际发出的部分更新内容。
 * @reason 使用固定延时无法稳定覆盖网络请求期间继续输入的情况。
 */
const holdSave = async (page: Page, path: 'profile' | 'settings', body: object) => {
  const endpoint = '**/api/user/' + path;
  let release: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(endpoint, async (route) => {
    await held;
    await route.fulfill({ json: body });
  }, { times: 1 });
  const sent = page.waitForRequest(endpoint);
  await page.getByRole('button', { name: path === 'profile' ? '保存资料' : '保存偏好' }).click();
  const request = await sent;
  expect(request.method()).toBe('PATCH');
  return { patch: request.postDataJSON(), respond: () => release() };
};

test('profile PATCH preserves later edits, clears with null, and keeps drafts after a failure', async ({ page }) => {
  await installAccountUser(page);
  const loaded = page.waitForResponse('**/api/user/me');
  await page.goto('/account');
  const { profile, userInfo } = await (await loaded).json();
  const name = page.getByLabel('Display name');
  const avatar = page.getByLabel('Avatar URL');
  const preferences = page.getByLabel('Preferences (JSON object)');
  const save = page.getByRole('button', { name: '保存资料' });
  await name.fill('submitted');
  const result = await holdSave(page, 'profile', {
    profile: { ...profile, display_name: 'submitted', displayName: 'submitted' },
    userInfo: { ...userInfo, displayName: 'submitted' },
  });
  expect(result.patch).toEqual({ displayName: 'submitted' });
  await name.clear();
  await avatar.fill('https://example.com/avatar.png');
  await preferences.fill('{"language":"en"}');
  result.respond();
  await expect(save).toBeEnabled();
  await expect(name).toHaveValue('');
  await expect(avatar).toHaveValue('https://example.com/avatar.png');
  await expect(preferences).toHaveValue('{"language":"en"}');
  await expect(page.getByText('已保存。')).toHaveCount(0);

  await page.route('**/api/user/profile', (route) => route.fulfill({ status: 503, json: { message: 'unavailable' } }));
  const retry = page.waitForRequest('**/api/user/profile');
  await save.click();
  expect((await retry).postDataJSON()).toEqual({
    displayName: null, avatarUrl: 'https://example.com/avatar.png', preferences: { language: 'en' },
  });
  await expect(page.getByText('unavailable')).toBeVisible();
  await expect(preferences).toHaveValue('{"language":"en"}');
  await expect(save).toBeEnabled();
});

test('settings response keeps later field values and the next PATCH omits unchanged fields', async ({ page }) => {
  await installAccountUser(page);
  const loaded = page.waitForResponse('**/api/user/me');
  await page.goto('/account#settings');
  const { settings, userInfo } = await (await loaded).json();
  const language = page.getByLabel('Language');
  const theme = page.getByRole('combobox', { name: 'Theme' });
  const model = page.getByLabel('默认模型');
  const prompt = page.getByLabel('默认 Prompt');
  const save = page.getByRole('button', { name: '保存偏好' });
  await language.fill('en');
  const result = await holdSave(page, 'settings', { settings: { ...settings, language: 'en' }, userInfo });
  expect(result.patch).toEqual({ language: 'en' });
  await language.fill('ja');
  await theme.selectOption('dark');
  await model.fill('model-2');
  await prompt.fill('new draft');
  result.respond();
  await expect(save).toBeEnabled();
  await expect(language).toHaveValue('ja');
  await expect(theme).toHaveValue('dark');
  await expect(model).toHaveValue('model-2');
  await expect(prompt).toHaveValue('new draft');
  await expect(page.getByText('已保存。')).toHaveCount(0);
  await language.fill('en');
  const next = await holdSave(page, 'settings', {
    settings: { ...settings, language: 'en', theme: 'dark', chat: { defaultModel: 'model-2', defaultPrompt: 'new draft' } },
    userInfo,
  });
  expect(next.patch).toEqual({ theme: 'dark', defaultModel: 'model-2', defaultPrompt: 'new draft' });
  next.respond();
  await expect(page.getByText('已保存。')).toBeVisible();
  await prompt.fill('another draft');
  await expect(page.getByText('已保存。')).toHaveCount(0);
});

test('a failed account read never exposes a blank writable form', async ({ page }) => {
  await installAccountUser(page);
  await page.route('**/api/user/me', (route) => route.fulfill({ status: 503, json: { message: 'read failed' } }));
  await page.goto('/account');
  await expect(page.getByText('read failed')).toBeVisible();
  await expect(page.getByRole('button', { name: /保存资料|保存偏好/ })).toHaveCount(0);
});
