import { expect, type APIRequestContext } from '@playwright/test';

/**
 * __CUSTOM__TAG__
 * @purpose 用一次性 Supabase 账号验证浏览器登录、资料保存和账号切换。
 * @reason 只在本地隔离栈创建用户，不使用线上身份或模拟应用资料。
 */
export const createIsolatedAccount = async (request: APIRequestContext) => {
  const url = process.env.L5_SUPABASE_URL;
  const apikey = process.env.L5_SUPABASE_KEY;
  if (!url || !apikey || new URL(url).hostname !== '127.0.0.1') {
    throw new Error('Requires the disposable local Supabase stack');
  }
  const email = 'account-' + crypto.randomUUID() + '@example.com';
  const password = 'Test-' + crypto.randomUUID();
  const response = await request.post(url + '/auth/v1/signup', {
    headers: { apikey }, data: { email, password }, maxRedirects: 0,
  });
  expect(response.ok()).toBeTruthy();
  const session = await response.json();
  const id: unknown = session.user?.id;
  const accessToken: unknown = session.access_token;
  if (typeof id !== 'string' || !id || typeof accessToken !== 'string') {
    throw new Error('Local Supabase signup did not issue a user session');
  }
  const cookie = 'base64-' + (await response.body()).toString('base64url');
  return { email, password, id, cookie, accessToken };
};
