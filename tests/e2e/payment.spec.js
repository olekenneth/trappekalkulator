import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { drafts, freshSub, IDP, loginFromHeader, saveAs } from './helpers.js';

const SECRET = 'whsec_test_local';

/** A webhook call signed the way Stripe signs it. */
function event(request, type, object, o = {}) {
  const body = JSON.stringify({ id: o.id ?? `evt_${Math.random().toString(36).slice(2)}`, type, data: { object } });
  const t = o.t ?? Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', o.secret ?? SECRET).update(`${t}.${body}`).digest('hex');
  return request.post('/stripe/webhook', { headers: { 'stripe-signature': `t=${t},v1=${sig}`, 'content-type': 'application/json' }, data: body });
}

const lastSession = async (request) => (await request.get(`${IDP}/__last-session`)).json();
const open = async (page) => (await drafts(page)).map((d) => d.pro.ok);

/** Logged in, with a saved stair and the offer for its drawings on the screen. */
async function atOffer(page, name = 'Trapp') {
  await loginFromHeader(page, freshSub('buyer'));
  await page.locator('[data-pdf="plan"]').click();
  await saveAs(page, name);
  await expect(page.getByTestId('pro-for')).toContainText(name);
}

test('buying the drawings for a stair: checkout, back to the same stair, and the PDF opens up', async ({ page }) => {
  await page.goto('/?m=hl&h=2600&l=3500');
  await atOffer(page, 'Kjellertrapp');
  await expect(page.getByTestId('pro-dialog')).toContainText('99 kr per trapp');
  await expect(page.getByTestId('pro-dialog')).toContainText('angrerett');
  await expect(page.getByTestId('test-mode')).toContainText('Testmodus');
  await page.getByTestId('buy').click();

  await expect(page.getByTestId('notice')).toContainText('Tegningene for denne trappen er åpnet');
  await expect(page).toHaveURL(/h=2600&l=3500/);
  await expect(page).not.toHaveURL(/session=/);
  await expect(page.getByTestId('pro-status')).toContainText('Tegningene er kjøpt');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-pdf="plan"]').click()]);
  expect(download.suggestedFilename()).toBe('trapp-arbeidstegning-kjellertrapp.pdf');

  // What was sent to Stripe: one payment, our product mark, our own ids (not the Trygwe subject), VAT.
  const s = await lastSession(page.request);
  const [draft] = await drafts(page);
  expect(s.form).toMatchObject({ mode: 'payment', 'metadata[product]': 'trappekalkulator-pro', 'metadata[draft_id]': draft.id, 'line_items[0][price]': 'price_test', 'line_items[0][tax_rates][0]': 'txr_test' });
  expect(s.form['metadata[user_id]']).toMatch(/^[0-9a-f-]{36}$/);
  expect(s.form.success_url).toContain('/?m=hl&h=2600&l=3500&pro=ok&session={CHECKOUT_SESSION_ID}');
  // Buying the same stair twice is refused; a stair that is not one's own cannot be bought for.
  const again = await page.evaluate((id) => fetch('/api/pro/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draftId: id }) }).then((r) => r.status), draft.id);
  expect(again).toBe(409);
  const none = await page.evaluate(() => fetch('/api/pro/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draftId: '00000000-0000-4000-8000-000000000000' }) }).then((r) => r.status));
  expect(none).toBe(404);

  // The purchase is for that stair only: a second saved stair is offered for sale.
  await page.getByLabel('Høyde', { exact: true }).fill('120');
  await page.getByTestId('my-stairs').click();
  await expect(page.locator('[data-draft="Kjellertrapp"]')).toContainText('tegninger kjøpt');
  await page.getByRole('button', { name: 'Lagre denne trappen som ny' }).click();
  await page.getByLabel('Navn').fill('Terrasse');
  await page.getByRole('button', { name: 'Lagre', exact: true }).click();
  await expect(page.getByTestId('pro-status')).toContainText('99 kr per trapp');
  await page.locator('[data-pdf="plan"]').click();
  await expect(page.getByTestId('pro-for')).toContainText('Terrasse');
  expect((await open(page)).sort()).toEqual([false, true]);
});

test('a cancelled purchase gives nothing', async ({ page }) => {
  await page.goto('/');
  await atOffer(page);
  await page.request.get(`${IDP}/__pay?do=cancel`);
  await page.getByTestId('buy').click();
  await expect(page.getByTestId('notice')).toContainText('avbrutt');
  expect(await open(page)).toEqual([false]);
});

test('the webhook opens the drawings when the browser never comes back, and a full refund closes them', async ({ page, request }) => {
  await page.goto('/');
  await atOffer(page);
  await page.request.get(`${IDP}/__pay?do=later`);
  await page.getByTestId('buy').click();
  await expect(page.locator('body')).toContainText('paid cs_test_');
  const s = await lastSession(request);

  // Paid at Stripe, but nobody has told us yet.
  await page.goto('/');
  expect(await open(page)).toEqual([false]);

  const object = { id: s.id, metadata: { product: 'trappekalkulator-pro', user_id: s.form['metadata[user_id]'], draft_id: s.form['metadata[draft_id]'] } };
  // Wrong secret, an old timestamp, or no signature: refused.
  expect((await event(request, 'checkout.session.completed', object, { secret: 'whsec_wrong' })).status()).toBe(400);
  expect((await event(request, 'checkout.session.completed', object, { t: Math.floor(Date.now() / 1000) - 3600 })).status()).toBe(400);
  expect((await request.post('/stripe/webhook', { data: '{}' })).status()).toBe(400);
  expect(await open(page)).toEqual([false]);

  const ok = await event(request, 'checkout.session.completed', object);
  expect(await ok.json()).toEqual({ ok: true });
  expect(await open(page)).toEqual([true]);
  // Delivered twice: still fine.
  expect((await event(request, 'checkout.session.completed', object)).status()).toBe(200);

  // A partial refund changes nothing; a full one closes the drawings, and a replay of the purchase does not reopen them.
  await event(request, 'charge.refunded', { id: 'ch_1', refunded: false, payment_intent: s.payment_intent });
  expect(await open(page)).toEqual([true]);
  expect(await (await event(request, 'charge.refunded', { id: 'ch_1', refunded: true, payment_intent: s.payment_intent })).json()).toEqual({ ok: true });
  expect(await open(page)).toEqual([false]);
  await event(request, 'checkout.session.completed', object);
  expect(await open(page)).toEqual([false]);
});

test('events about the other products of the Stripe account are ignored', async ({ page, request }) => {
  await page.goto('/');
  await atOffer(page);
  const a = await event(request, 'checkout.session.completed', { id: 'cs_test_other', metadata: { product: 'keysmash-plus', user_id: 'x' } });
  expect(await a.json()).toEqual({ ok: true, ignored: 'not ours' });
  const b = await event(request, 'charge.refunded', { id: 'ch_x', refunded: true, payment_intent: 'pi_of_someone_else' });
  expect(await b.json()).toEqual({ ok: true, ignored: 'not ours' });
  const c = await event(request, 'customer.created', { id: 'cus_1' });
  expect(await c.json()).toEqual({ ok: true, ignored: 'customer.created' });
  expect(await open(page)).toEqual([false]);
});

test('one account cannot claim another account\'s payment', async ({ page, browser, request }) => {
  await page.goto('/');
  await atOffer(page);
  await page.request.get(`${IDP}/__pay?do=later`);
  await page.getByTestId('buy').click();
  await expect(page.locator('body')).toContainText('paid cs_test_');
  const s = await lastSession(request);

  const thief = await (await browser.newContext()).newPage();
  await thief.goto('/');
  await atOffer(thief, 'Min');
  await thief.goto(`/?pro=ok&session=${s.id}`);
  await expect(thief.getByTestId('notice')).toContainText('ikke bekreftet');
  expect(await open(thief)).toEqual([false]);
  await thief.context().close();

  // The one who paid gets it by coming back with the session.
  await page.goto(`/?pro=ok&session=${s.id}`);
  await expect(page.getByTestId('notice')).toContainText('Tegningene for denne trappen er åpnet');
  expect(await open(page)).toEqual([true]);
});
