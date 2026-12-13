import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';

test('isolated OAuth upgrade retains the guest ID and sign-in switches accounts', async ({
  page, request, baseURL,
}) => {
  const url = process.env.L5_SUPABASE_URL;
  const host = process.env.L5_PROVIDER_HOST;
  test.skip(!process.env.CI && !host, 'Requires the disposable Auth stack');
  if (!url || !host || !baseURL) throw new Error('Missing local Auth fixture');
  expect(new URL(url).hostname).toBe('127.0.0.1');

  // Only the external provider is simulated. Supabase performs identity linking,
  // PKCE, the code exchange, session issuance and logout.
  const provider = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    switch (req.url?.split('?')[0]) {
      case '/login/oauth/access_token':
        return res.end(JSON.stringify({ access_token: 'isolated-test', token_type: 'bearer' }));
      case '/api/v3/user':
        return res.end(JSON.stringify({ id: 42, login: 'local-user', name: 'Test User' }));
      case '/api/v3/user/emails':
        return res.end(JSON.stringify([{ email: 'linked@example.test', verified: true, primary: true }]));
      default:
        res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => provider.listen(3198, host, resolve));
  const account = baseURL + '/account';
  const destination = encodeURIComponent(account);
  const headers = { apikey: process.env.L5_SUPABASE_KEY! };

  async function enterAsGuest() {
    const response = await request.post(url + '/auth/v1/signup', { headers, data: {} });
    expect(response.ok()).toBeTruthy();
    const session = await response.json();
    expect(session.user.is_anonymous).toBe(true);
    await page.context().addCookies([{
      name: 'sb-127-auth-token', url: baseURL,
      value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'),
    }]);
    return session.user.id;
  }

  try {
    await page.route('**/login/oauth/authorize?**', async (route) => {
      const authorization = new URL(route.request().url());
      expect(authorization.origin).toBe('http://' + host + ':3198');
      const callback = new URL('/auth/v1/callback', url);
      callback.searchParams.set('state', authorization.searchParams.get('state')!);
      callback.searchParams.set('code', 'isolated-code');
      await route.fulfill({ status: 302, headers: { location: callback.href } });
    });

    const guest = await enterAsGuest();
    await page.goto('/login?provider=github&mode=signup&return_to=' + destination);
    await expect(page).toHaveURL(account);
    await page.reload();
    const linked = await (await page.request.get('/api/session')).json();
    expect(linked.user.id).toBe(guest);
    expect(linked.isAnonymous).toBe(false);
    expect(linked.user.email).toBe('linked@example.test');
    await page.goto('/logout?return_to=' + destination);
    expect((await (await page.request.get('/api/session')).json()).authenticated).toBe(false);

    const second = await enterAsGuest();
    expect(second).not.toBe(guest);
    await page.goto('/login?provider=github&mode=signin&return_to=' + destination);
    await expect(page).toHaveURL(account);
    const login = await (await page.request.get('/api/session')).json();
    expect(login.user.id).toBe(guest);
    expect(login.authenticated).toBe(true);
  } finally {
    provider.closeAllConnections();
    provider.close();
  }
});
