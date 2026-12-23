import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { freshSub, loginFromHeader } from './helpers.js';

/** A Pro account without a payment: the local test login can give it (it does not exist outside localhost). */
const proLogin = (page, sub, to = '/') => page.goto(`/auth/dev?sub=${sub}&pro=1&til=${encodeURIComponent(to)}`);

async function pdfOf(page, kind) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator(`[data-pdf="${kind}"]`).click()]);
  const bytes = fs.readFileSync(await download.path());
  return { name: download.suggestedFilename(), text: bytes.toString('latin1'), pages: (bytes.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length };
}

test('Pro downloads the working drawing with the numbers of the stair on the screen', async ({ page }) => {
  await proLogin(page, freshSub('pro'), '/?m=hl&h=2700&l=3640&ch=2400');
  await expect(page.getByTestId('pro-status')).toContainText('Du har Pro');
  const pdf = await pdfOf(page, 'plan');
  expect(pdf.name).toBe('trapp-arbeidstegning.pdf');
  expect(pdf.text.startsWith('%PDF-')).toBe(true);
  expect(pdf.pages).toBe(3);
  for (const s of ['Arbeidstegning', 'Oppmerking av vangen', 'Kappliste', '1:50', '(180 mm)', '(260 mm)', '(316,2 mm)', '(3 322 mm)', '(4 427,2)', 'TEK17 § 12-14 \\(1\\) d']) {
    expect(pdf.text, s).toContain(s.replace(/§/g, '\xa7'));
  }
});

test('the workshop sheet and the 1:1 template follow the stair and its name', async ({ page }) => {
  await proLogin(page, freshSub('pro'), '/?m=hl&h=2400&l=3400');
  await page.getByTestId('save').click();
  await page.getByLabel('Navn').fill('Hytta, loft');
  await page.getByRole('button', { name: 'Lagre', exact: true }).click();
  await expect(page.getByTestId('current')).toContainText('Hytta, loft');

  const sheet = await pdfOf(page, 'workshop');
  expect(sheet.name).toBe('trapp-verkstedark-hytta-loft.pdf');
  expect(sheet.pages).toBe(1);
  expect(sheet.text).toContain('(171,4)');
  expect(sheet.text).toContain('Hytta, loft');

  // 171 x 262 mm fits on A4; a deck step of 150 x 340 needs A3.
  const a4 = await pdfOf(page, 'template');
  expect(a4.text).toContain('Trinnmal 1:1 \\(A4\\)');
  expect(a4.text).toMatch(/\/MediaBox \[0 0 841\.\d+ 595\.\d+\]/);
  await page.goto('/?m=hl&h=1200&l=2720&top=u&p=outdoor&n=8');
  const a3 = await pdfOf(page, 'template');
  expect(a3.text).toContain('Trinnmal 1:1 \\(A3\\)');
  expect(a3.text).toMatch(/\/MediaBox \[0 0 1190\.\d+ 841\.\d+\]/);
});

test('English documents for English pages', async ({ browser }) => {
  const page = await (await browser.newContext({ locale: 'en-GB' })).newPage();
  await proLogin(page, freshSub('pro'));
  const pdf = await pdfOf(page, 'plan');
  expect(pdf.name).toBe('stair-working-drawing.pdf');
  expect(pdf.text).toContain('Marking out the stringer');
  await page.context().close();
});

test('without Pro there is no PDF: a visitor is asked to log in, an account is shown what Pro is', async ({ page }) => {
  let downloads = 0;
  page.on('download', () => downloads++);
  const chunks = [];
  page.on('request', (r) => /build-.*\.js|jspdf/.test(r.url()) && chunks.push(r.url()));
  await page.goto('/');
  await expect(page.getByTestId('pro-status')).toContainText('49 kr');
  await page.locator('[data-pdf="plan"]').click();
  await expect(page.getByTestId('login-dialog')).toContainText('Pro');
  await page.getByRole('button', { name: 'Avbryt' }).click();

  await loginFromHeader(page, freshSub());
  await page.locator('[data-pdf="plan"]').click();
  await expect(page.getByTestId('pro-dialog')).toBeVisible();
  expect(downloads).toBe(0);
  // The PDF code itself is not even fetched.
  expect(chunks).toEqual([]);
});
