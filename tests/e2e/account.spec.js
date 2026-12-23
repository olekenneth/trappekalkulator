import { expect, test } from '@playwright/test';
import { freshSub, IDP, loginFromHeader, nextLogin } from './helpers.js';

test('a visitor who has never logged in makes no request to the API', async ({ page }) => {
  const calls = [];
  page.on('request', (r) => /\/(api|auth)\//.test(new URL(r.url()).pathname) && calls.push(r.url()));
  await page.goto('/');
  await expect(page.getByTestId('login')).toBeVisible();
  await page.waitForTimeout(300);
  expect(calls).toEqual([]);
});

test('saving asks for login, comes back to the same stair and saves it', async ({ page }) => {
  await nextLogin(page.request, freshSub());
  await page.goto('/?m=hl&h=2650&l=3500');
  await page.getByTestId('save').click();
  await expect(page.getByTestId('login-dialog')).toContainText('passnøkkel');
  await page.getByTestId('login-go').click();

  // Back from login: the same stair, and the save dialog that was asked for.
  await expect(page).toHaveURL(/h=2650&l=3500/);
  await expect(page.getByTestId('save-dialog')).toBeVisible();
  await expect(page.getByLabel('Navn')).toHaveValue('Trapp 265 cm');
  await page.getByLabel('Navn').fill('Kjellertrapp');
  await page.getByRole('button', { name: 'Lagre', exact: true }).click();
  await expect(page.getByTestId('notice')).toContainText('lagret');
  await expect(page.getByTestId('current')).toContainText('Kjellertrapp');
  await expect(page.getByTestId('my-stairs')).toContainText('(1)');
  await expect(page.getByTestId('save')).toBeDisabled();
});

test('drafts: change, save, open again, rename and delete', async ({ page }) => {
  await page.goto('/?m=hl&h=2700&l=3640');
  await loginFromHeader(page, freshSub());
  await page.getByTestId('save').click();
  await page.getByLabel('Navn').fill('Hovedtrapp');
  await page.getByRole('button', { name: 'Lagre', exact: true }).click();
  await expect(page.getByTestId('current')).toContainText('Hovedtrapp');

  // A change makes the draft unsaved; saving writes to the same draft.
  await page.getByLabel('Høyde', { exact: true }).fill('280');
  await expect(page.getByTestId('current')).toContainText('ikke lagret');
  await page.getByTestId('save').click();
  await expect(page.getByTestId('save')).toBeDisabled();
  await expect(page.getByTestId('my-stairs')).toContainText('(1)');

  // Another stair saved as new.
  await page.getByLabel('Høyde', { exact: true }).fill('120');
  await page.getByTestId('my-stairs').click();
  await page.getByRole('button', { name: 'Lagre denne trappen som ny' }).click();
  await page.getByLabel('Navn').fill('Terrasse');
  await page.getByRole('button', { name: 'Lagre', exact: true }).click();
  await expect(page.getByTestId('my-stairs')).toContainText('(2)');

  // A reload keeps the login and the list; opening the first draft brings its measurements back.
  await page.reload();
  await page.getByTestId('my-stairs').click();
  await page.locator('[data-draft="Hovedtrapp"] .name button').click();
  await expect(page.getByLabel('Høyde', { exact: true })).toHaveValue('280');
  await expect(page.getByTestId('current')).toContainText('Hovedtrapp');

  await page.getByTestId('my-stairs').click();
  page.once('dialog', (d) => d.accept('Trapp til loftet'));
  await page.locator('[data-draft="Hovedtrapp"]').getByRole('button', { name: 'Gi nytt navn' }).click();
  await expect(page.locator('[data-draft="Trapp til loftet"]')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.locator('[data-draft="Terrasse"]').getByRole('button', { name: 'Slett' }).click();
  await expect(page.locator('[data-draft="Terrasse"]')).toHaveCount(0);
  await expect(page.getByTestId('my-stairs')).toContainText('(1)');
});

test('one account cannot read or change another account\'s drafts', async ({ page, browser }) => {
  await page.goto('/');
  await loginFromHeader(page, freshSub('a'));
  const made = await page.evaluate(() => fetch('/api/drafts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Privat', data: { height: 2000 } }) }).then((r) => r.json()));
  expect(made.draft.data.height).toBe(2000);

  const other = await (await browser.newContext()).newPage();
  await other.goto('/');
  await loginFromHeader(other, freshSub('b'));
  const result = await other.evaluate(async (id) => {
    const call = (method, path, body) => fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then(async (r) => [r.status, await r.json()]);
    return { list: await call('GET', '/api/drafts'), put: await call('PUT', `/api/drafts/${id}`, { name: 'x' }), del: await call('DELETE', `/api/drafts/${id}`) };
  }, made.draft.id);
  expect(result.list[1].drafts).toEqual([]);
  expect(result.put[0]).toBe(404);
  expect(result.del[0]).toBe(404);
  await other.context().close();
});

test('the API refuses strangers, other origins and nonsense', async ({ page, request }) => {
  expect((await request.get('/api/drafts')).status()).toBe(401);
  expect((await request.get('/api/me')).status()).toBe(200);
  expect(await (await request.get('/api/me')).json()).toMatchObject({ user: null });

  await page.goto('/');
  await loginFromHeader(page, freshSub());
  const cookies = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
  const session = (await page.context().cookies()).find((c) => c.name === 'tk_session');
  expect(session.httpOnly).toBe(true);
  expect(session.sameSite).toBe('Lax');
  // With the cookie but from another site: refused.
  const foreign = await request.post('/api/drafts', { headers: { cookie: cookies, origin: 'https://evil.example', 'content-type': 'application/json' }, data: { name: 'x', data: {} } });
  expect(foreign.status()).toBe(403);
  // A forged cookie is nobody.
  const forged = await request.get('/api/drafts', { headers: { cookie: `tk_session=${session.value.slice(0, -3)}abc` } });
  expect(forged.status()).toBe(401);
  // Bad input is refused or cleaned, never stored as it came.
  const bad = await page.evaluate(async () => {
    const call = (body) => fetch('/api/drafts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => [r.status, await r.json()]);
    return { noName: await call({ name: '  ', data: {} }), longName: await call({ name: 'x'.repeat(81), data: {} }), junk: await call({ name: 'Rar', data: { height: -4, mode: '<script>', evil: 'yes' } }) };
  });
  expect(bad.noName[0]).toBe(400);
  expect(bad.longName[0]).toBe(400);
  expect(bad.junk[0]).toBe(201);
  expect(bad.junk[1].draft.data).toMatchObject({ height: 2700, mode: 'hl' });
  expect(bad.junk[1].draft.data.evil).toBeUndefined();
});

test('login never sends the browser to another site or into the API', async ({ page }) => {
  for (const til of ['//evil.example/', '/\\evil.example', 'https://evil.example/', '/auth/dev?sub=abc', '/api/me']) {
    await page.context().clearCookies();
    await nextLogin(page.request, freshSub());
    await page.goto(`/auth/login?til=${encodeURIComponent(til)}`);
    await expect(page.getByTestId('my-stairs')).toBeVisible();
    expect(new URL(page.url()).origin).toBe('http://localhost:8794');
    expect(new URL(page.url()).pathname).toBe('/');
  }
  // No Origin header at all is refused too.
  const cookies = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
  const res = await fetch('http://localhost:8794/api/me', { method: 'DELETE', headers: { cookie: cookies } });
  expect(res.status).toBe(403);
});

test('a cancelled login says so and leaves the stair alone', async ({ page }) => {
  await nextLogin(page.request, 'cancel');
  await page.goto('/?m=hl&h=2500&l=3300');
  await page.getByTestId('login').click();
  await page.getByTestId('login-go').click();
  await expect(page.getByTestId('notice')).toContainText('avbrutt');
  await expect(page.getByTestId('login')).toBeVisible();
  await expect(page.getByLabel('Høyde', { exact: true })).toHaveValue('250');
});

test('logging out, and deleting the account, end the session', async ({ page }) => {
  const sub = freshSub();
  await page.goto('/');
  await loginFromHeader(page, sub);
  await page.getByTestId('my-stairs').click();
  await page.getByTestId('logout').click();
  await expect(page.getByTestId('login')).toBeVisible();
  expect((await page.request.get('/api/drafts')).status()).toBe(401);

  await loginFromHeader(page, sub);
  await page.getByTestId('save').click();
  await page.getByRole('button', { name: 'Lagre', exact: true }).click();
  await expect(page.getByTestId('my-stairs')).toContainText('(1)');
  await page.getByTestId('my-stairs').click();
  await page.getByTestId('delete-account').click();
  await page.getByTestId('delete-account-confirm').click();
  await expect(page.getByTestId('login')).toBeVisible();
  // The same person logging in again starts empty.
  await loginFromHeader(page, sub);
  await expect(page.getByTestId('my-stairs')).toContainText('(0)');
});

test('a deletion event from Trygwe removes the account; a forged one does not', async ({ page, request }) => {
  const sub = freshSub();
  await page.goto('/');
  await loginFromHeader(page, sub);
  await page.getByTestId('save').click();
  await page.getByRole('button', { name: 'Lagre', exact: true }).click();
  await expect(page.getByTestId('my-stairs')).toContainText('(1)');

  const post = (body) => request.post('/auth/hendelser', { headers: { 'content-type': 'application/secevent+jwt' }, data: body });
  const set = await (await request.get(`${IDP}/__set?sub=${sub}`)).text();
  // Tampered with, or meant for another client: refused, and nothing is deleted.
  expect((await post(`${set.slice(0, -4)}AAAA`)).status()).toBe(400);
  expect((await post(await (await request.get(`${IDP}/__set?sub=${sub}&aud=someone-else`)).text())).status()).toBe(400);
  expect((await page.request.get('/api/drafts')).status()).toBe(200);

  expect((await post(set)).status()).toBe(202);
  expect((await post(set)).status()).toBe(202);
  // The cookie is still in the browser, but the account is gone.
  expect((await page.request.get('/api/drafts')).status()).toBe(401);
  await page.reload();
  await expect(page.getByTestId('login')).toBeVisible();
});
