import { expect, test } from '@playwright/test';

const value = (page, id) => page.getByTestId(id);

test('starts with a stair that passes and draws it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trappekalkulator');
  await expect(value(page, 'risers')).toHaveText('15');
  await expect(value(page, 'riser')).toContainText('180 mm');
  await expect(value(page, 'going')).toContainText('260 mm');
  await expect(value(page, 'formula')).toContainText('620 mm');
  await expect(value(page, 'checks')).toHaveAttribute('data-ok', 'true');
  await expect(page.locator('svg.stair-diagram polyline')).toHaveCount(1);
  await expect(page).toHaveURL(/m=hl&h=2700&l=3640/);
});

test('height and run: typing a new height suggests another number of risers', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Høyde', { exact: true }).fill('240');
  await page.getByLabel('Lengde', { exact: true }).fill('340');
  await expect(value(page, 'risers')).toHaveText('14');
  await expect(value(page, 'riser')).toContainText('171,4 mm');
  await expect(page).toHaveURL(/h=2400&l=3400/);
});

test('a stair that is too steep is flagged, and an alternative can be chosen', async ({ page }) => {
  await page.goto('/?m=hl&h=2700&l=2800&n=15');
  await expect(value(page, 'checks')).toHaveAttribute('data-ok', 'false');
  await expect(page.locator('[data-check="going"]')).toHaveAttribute('data-ok', 'false');
  await expect(page.locator('[data-check="going"]')).toContainText('minst 250 mm');
  await page.locator('[data-alt="13"] button').click();
  await expect(value(page, 'risers')).toHaveText('13');
  await expect(page).toHaveURL(/n=13/);
});

test('too little room: the shortest stair that passes is offered', async ({ page }) => {
  await page.goto('/?m=hl&h=2700&l=2800');
  await expect(page.getByTestId('fix')).toContainText('325 cm');
  await page.getByRole('button', { name: 'Bruk 325 cm' }).click();
  await expect(page.getByLabel('Lengde', { exact: true })).toHaveValue('325');
  await expect(page.getByTestId('checks')).toHaveAttribute('data-ok', 'true');
  await expect(page.getByTestId('fix')).toHaveCount(0);
});

test('height only: the going comes from the stair formula', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-mode="h"]').click();
  await page.getByLabel('Høyde', { exact: true }).fill('250');
  await expect(value(page, 'risers')).toHaveText('14');
  await expect(value(page, 'formula')).toContainText('620 mm');
  await page.getByLabel('Ønsket inntrinn').fill('28');
  await expect(value(page, 'going')).toContainText('280 mm');
});

test('deck stair with the top tread flush has as many goings as risers', async ({ page }) => {
  await page.goto('/?m=h&h=1190&p=outdoor&top=u');
  await expect(page.getByRole('heading', { name: 'Kontroll mot anbefalinger for utetrapp' })).toBeVisible();
  const risers = Number(await value(page, 'risers').textContent());
  await expect(value(page, 'going')).toContainText(`× ${risers}`);
  await page.getByLabel('Gulvet er øverste trinn').check();
  await expect(value(page, 'going')).toContainText(`× ${risers - 1}`);
});

test('an old link opens as the same stair', async ({ page }) => {
  await page.goto('/?c=330&a=30&steps=10&unit=cm');
  await expect(page.locator('[data-mode="ca"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Trappevange')).toHaveValue('330');
  await expect(value(page, 'risers')).toHaveText('10');
  await expect(value(page, 'riser')).toContainText('165 mm');
  await expect(value(page, 'height')).toContainText('165 cm');
});

test('ceiling height gives the stairwell opening, and units switch', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Flere mål').click();
  await page.getByLabel(/Takhøyde nede/).fill('240');
  await expect(value(page, 'openingLength')).toContainText('332,2 cm');
  await page.getByRole('button', { name: 'mm', exact: true }).click();
  await expect(value(page, 'openingLength')).toContainText('3 322 mm');
  await expect(page.getByLabel('Høyde', { exact: true })).toHaveValue('2700');
});

test('English for other browsers, and the language can be switched', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Stair Calculator');
  await page.getByTestId('lang').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trappekalkulator');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trappekalkulator');
  await context.close();
});

test('nothing overflows on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('the page cannot be printed: no print button, and blank on paper', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Skriv ut' })).toHaveCount(0);
  await expect(page.locator('#root')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('body')).toBeHidden();
  expect(await page.evaluate(() => document.body.getBoundingClientRect().height)).toBe(0);
});
