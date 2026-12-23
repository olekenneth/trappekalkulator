import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { freshSub, IDP, loginFromHeader } from './helpers.js';

const SECRET = 'whsec_test_local';

/** A webhook call signed the way Stripe signs it. */
function event(request, type, object, o = {}) {
  const body = JSON.stringify({ id: o.id ?? `evt_${Math.random().toString(36).slice(2)}`, type, data: { object } });
  const t = o.t ?? Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', o.secret ?? SECRET).update(`${t}.${body}`).digest('hex');
  return request.post('/stripe/webhook', { headers: { 'stripe-signature': `t=${t},v1=${sig}`, 'content-type': 'application/json' }, data: body });
}

const me = (page) => page.evaluate(() => fetch('/api/me').then((r) => r.json()));
const lastSession = async (request) => (await request.get(`${IDP}/__last-session`)).json();

test('buying Pro: checkout, back to the same stair, and the PDF opens up', async ({ page }) => {
  await page.goto('/?m=hl&h=2600&l=3500');
  await loginFromHeader(page, freshSub('buyer'));
  await page.locator('[data-pdf="plan"]').click();
  await expect(page.getByTestId('pro-dialog')).toContainText('49 kr');
  await expect(page.getByTestId('pro-dialog')).toContainText('angrerett');
  await expect(page.getByTestId('test-mode')).toContainText('Testmodus');
  await page.getByTestId('buy').click();

  await expect(page.getByTestId('notice')).toContainText('Du har nå Pro');
  await expect(page).toHaveURL(/h=2600&l=3500/);
  await expect(page).not.toHaveURL(/session=/);
  await expect(page.getByTestId('pro-status')).toContainText('Du har Pro');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-pdf="plan"]').click()]);
  expect(download.suggestedFilename()).toBe('trapp-arbeidstegning.pdf');

  // What was sent to Stripe: one payment, our product mark, our own user id (not the Trygwe subject), VAT.
  const s = await lastSession(page.request);
  expect(s.form).toMatchObject({ mode: 'payment', 'metadata[product]': 'trappekalkulator-pro', 'line_items[0][price]': 'price_test', 'line_items[0][tax_rates][0]': 'txr_test' });
  expect(s.form['metadata[user_id]']).toMatch(/^[0-9a-f-]{36}$/);
  expect(s.form.success_url).toContain('/?m=hl&h=2600&l=3500&pro=ok&session={CHECKOUT_SESSION_ID}');
  // Buying twice is refused.
  const again = await page.evaluate(() => fetch('/api/pro/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.status));
  expect(again).toBe(409);
});

test('a cancelled purchase gives nothing', async ({ page }) => {
  await page.goto('/');
  await loginFromHeader(page, freshSub());
  await page.request.get(`${IDP}/__pay?do=cancel`);
  await page.locator('[data-pdf="workshop"]').click();
  await page.getByTestId('buy').click();
  await expect(page.getByTestId('notice')).toContainText('avbrutt');
  expect((await me(page)).user.pro).toBe(false);
});

test('the webhook gives Pro when the browser never comes back, and a full refund takes it away', async ({ page, request }) => {
  await page.goto('/');
  await loginFromHeader(page, freshSub());
  await page.request.get(`${IDP}/__pay?do=later`);
  await page.locator('[data-pdf="plan"]').click();
  await page.getByTestId('buy').click();
  await expect(page.locator('body')).toContainText('paid cs_test_');
  const s = await lastSession(request);

  // Paid at Stripe, but nobody has told us yet.
  await page.goto('/');
  expect((await me(page)).user.pro).toBe(false);

  const object = { id: s.id, metadata: { product: 'trappekalkulator-pro', user_id: s.form['metadata[user_id]'] } };
  // Wrong secret, an old timestamp, or no signature: refused.
  expect((await event(request, 'checkout.session.completed', object, { secret: 'whsec_wrong' })).status()).toBe(400);
  expect((await event(request, 'checkout.session.completed', object, { t: Math.floor(Date.now() / 1000) - 3600 })).status()).toBe(400);
  expect((await request.post('/stripe/webhook', { data: '{}' })).status()).toBe(400);
  expect((await me(page)).user.pro).toBe(false);

  const ok = await event(request, 'checkout.session.completed', object);
  expect(await ok.json()).toEqual({ ok: true });
  expect((await me(page)).user.pro).toBe(true);
  // Delivered twice: still fine.
  expect((await event(request, 'checkout.session.completed', object)).status()).toBe(200);

  // A partial refund changes nothing; a full one removes Pro, and a replay of the purchase event does not give it back.
  await event(request, 'charge.refunded', { id: 'ch_1', refunded: false, payment_intent: s.payment_intent });
  expect((await me(page)).user.pro).toBe(true);
  expect(await (await event(request, 'charge.refunded', { id: 'ch_1', refunded: true, payment_intent: s.payment_intent })).json()).toEqual({ ok: true });
  expect((await me(page)).user.pro).toBe(false);
  await event(request, 'checkout.session.completed', object);
  expect((await me(page)).user.pro).toBe(false);
});

test('events about the other products of the Stripe account are ignored', async ({ page, request }) => {
  await page.goto('/');
  await loginFromHeader(page, freshSub());
  const a = await event(request, 'checkout.session.completed', { id: 'cs_test_other', metadata: { product: 'keysmash-plus', user_id: 'x' } });
  expect(await a.json()).toEqual({ ok: true, ignored: 'not ours' });
  const b = await event(request, 'charge.refunded', { id: 'ch_x', refunded: true, payment_intent: 'pi_of_someone_else' });
  expect(await b.json()).toEqual({ ok: true, ignored: 'not ours' });
  const c = await event(request, 'customer.created', { id: 'cus_1' });
  expect(await c.json()).toEqual({ ok: true, ignored: 'customer.created' });
  expect((await me(page)).user.pro).toBe(false);
});

test('one account cannot claim another account\'s payment', async ({ page, browser, request }) => {
  await page.goto('/');
  await loginFromHeader(page, freshSub('payer'));
  await page.request.get(`${IDP}/__pay?do=later`);
  await page.locator('[data-pdf="plan"]').click();
  await page.getByTestId('buy').click();
  await expect(page.locator('body')).toContainText('paid cs_test_');
  const s = await lastSession(request);

  const thief = await (await browser.newContext()).newPage();
  await thief.goto('/');
  await loginFromHeader(thief, freshSub('thief'));
  await thief.goto(`/?pro=ok&session=${s.id}`);
  await expect(thief.getByTestId('notice')).toContainText('ikke bekreftet');
  expect((await me(thief)).user.pro).toBe(false);
  await thief.context().close();

  // The one who paid gets it by coming back with the session.
  await page.goto(`/?pro=ok&session=${s.id}`);
  await expect(page.getByTestId('notice')).toContainText('Du har nå Pro');
});
