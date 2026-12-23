import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { devLogin, freshSub, loginFromHeader, saveAs, unlockOpenDraft } from './helpers.js';

async function pdfOf(page, kind) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator(`[data-pdf="${kind}"]`).click()]);
  const bytes = fs.readFileSync(await download.path());
  return { name: download.suggestedFilename(), text: bytes.toString('latin1'), pages: (bytes.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length };
}

test('a stair with bought drawings downloads the working drawing with the numbers on the screen', async ({ page }) => {
  await devLogin(page, freshSub('pro'), '/?m=hl&h=2700&l=3640&ch=2400');
  await saveAs(page, 'Kjellertrapp');
  await unlockOpenDraft(page);
  await expect(page.getByTestId('pro-status')).toContainText('Tegningene er kjøpt for denne trappen');
  const pdf = await pdfOf(page, 'plan');
  expect(pdf.name).toBe('trapp-arbeidstegning-kjellertrapp.pdf');
  expect(pdf.text.startsWith('%PDF-')).toBe(true);
  expect(pdf.pages).toBe(3);
  for (const s of ['Arbeidstegning', 'Kjellertrapp', 'Oppmerking av vangen', 'Kappliste', '1:50', '(180 mm)', '(260 mm)', '(316,2 mm)', '(3 322 mm)', '(4 427,2)', 'TEK17 § 12-14 \\(1\\) d']) {
    expect(pdf.text, s).toContain(s.replace(/§/g, '\xa7'));
  }
});

test('the workshop sheet and the 1:1 template follow the stair; adjusting it keeps the drawings', async ({ page }) => {
  await devLogin(page, freshSub('pro'), '/?m=hl&h=2400&l=3400');
  await saveAs(page, 'Hytta, loft');
  await unlockOpenDraft(page);

  const sheet = await pdfOf(page, 'workshop');
  expect(sheet.name).toBe('trapp-verkstedark-hytta-loft.pdf');
  expect(sheet.pages).toBe(1);
  expect(sheet.text).toContain('(171,4)');
  expect(sheet.text).toContain('Hytta, loft');

  // 171 x 262 mm fits on A4.
  const a4 = await pdfOf(page, 'template');
  expect(a4.text).toContain('Trinnmal 1:1 \\(A4\\)');
  expect(a4.text).toMatch(/\/MediaBox \[0 0 841\.\d+ 595\.\d+\]/);

  // Measured again, 3 cm more: still the same stair. The change is saved and the new numbers are in the PDF.
  await page.getByLabel('Høyde', { exact: true }).fill('243');
  const adjusted = await pdfOf(page, 'workshop');
  expect(adjusted.text).toContain('(173,6)');
  await expect(page.getByTestId('save')).toBeDisabled();
});

test('a long deck step goes on A3, and English pages give English documents', async ({ browser }) => {
  const page = await (await browser.newContext({ locale: 'en-GB' })).newPage();
  await devLogin(page, freshSub('pro'), '/?m=hl&h=1200&l=2720&top=u&p=outdoor&n=8');
  await page.getByTestId('save').click();
  await page.getByLabel('Name').fill('Deck');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByTestId('save-dialog').waitFor({ state: 'hidden' });
  await unlockOpenDraft(page);
  const a3 = await pdfOf(page, 'template');
  expect(a3.name).toBe('stair-step-template-deck.pdf');
  expect(a3.text).toContain('Step template 1:1 \\(A3\\)');
  expect(a3.text).toMatch(/\/MediaBox \[0 0 1190\.\d+ 841\.\d+\]/);
  const plan = await pdfOf(page, 'plan');
  expect(plan.text).toContain('Marking out the stringer');
  await page.context().close();
});

test('another stair needs its own drawings, and the paid one is not written over', async ({ page }) => {
  await devLogin(page, freshSub('pro'), '/?m=hl&h=2700&l=3640');
  await saveAs(page, 'Hovedtrapp');
  await unlockOpenDraft(page);
  let downloads = 0;
  page.on('download', () => downloads++);

  // A stair of quite another height, with the paid draft still open.
  await page.getByLabel('Høyde', { exact: true }).fill('120');
  await page.locator('[data-pdf="plan"]').click();
  await expect(page.getByTestId('notice')).toContainText('høyde 270 cm');
  expect(downloads).toBe(0);
  // The saved stair is untouched.
  const saved = await page.evaluate(() => fetch('/api/drafts').then((r) => r.json()));
  expect(saved.drafts[0].data.height).toBe(2700);
  expect(saved.drafts[0].pro).toMatchObject({ paid: true, ok: true, height: 2700 });

  // Saved as a new stair, it is asked to be bought.
  await page.getByTestId('my-stairs').click();
  await page.getByRole('button', { name: 'Lagre denne trappen som ny' }).click();
  await page.getByLabel('Navn').fill('Terrasse');
  await page.getByRole('button', { name: 'Lagre', exact: true }).click();
  await page.locator('[data-pdf="plan"]').click();
  await expect(page.getByTestId('pro-for')).toContainText('Terrasse');
  expect(downloads).toBe(0);
});

test('without bought drawings there is no PDF: log in, save the stair, then the offer', async ({ page }) => {
  let downloads = 0;
  page.on('download', () => downloads++);
  const chunks = [];
  page.on('request', (r) => /build-.*\.js|jspdf/.test(r.url()) && chunks.push(r.url()));
  await page.goto('/');
  await expect(page.getByTestId('pro-status')).toContainText('99 kr per trapp');
  await page.locator('[data-pdf="plan"]').click();
  await expect(page.getByTestId('login-dialog')).toContainText('arbeidstegninger');
  await page.getByRole('button', { name: 'Avbryt' }).click();

  await loginFromHeader(page, freshSub());
  await page.locator('[data-pdf="plan"]').click();
  await expect(page.getByTestId('save-dialog')).toContainText('Tegningene kjøpes for én lagret trapp');
  await saveAs(page, 'Loftstrapp');
  await expect(page.getByTestId('pro-for')).toContainText('Loftstrapp');
  expect(downloads).toBe(0);
  // The PDF code itself is not even fetched.
  expect(chunks).toEqual([]);
});
