export const IDP = 'http://localhost:8795';

let n = 0;
/** A subject nobody has used in this run. */
export const freshSub = (prefix = 'user') => `${prefix}-${Date.now().toString(36)}-${n++}`;

/** Says who the stand-in for Trygwe logs in next. */
export const nextLogin = (request, sub) => request.get(`${IDP}/__next?sub=${encodeURIComponent(sub)}`);

/** Logs in through the real flow (the stand-in answers at once), starting from the button in the header. */
export async function loginFromHeader(page, sub) {
  await nextLogin(page.request, sub);
  await page.getByTestId('login').click();
  await page.getByTestId('login-go').click();
  await page.getByTestId('my-stairs').waitFor();
}

/** Saves the stair on the screen as a new draft with this name (from the header button or an open save dialog). */
export async function saveAs(page, name) {
  if (!(await page.getByTestId('save-dialog').isVisible())) await page.getByTestId('save').click();
  await page.getByLabel('Navn').fill(name);
  await page.getByRole('button', { name: 'Lagre', exact: true }).click();
  await page.getByTestId('save-dialog').waitFor({ state: 'hidden' });
}

/** Logs in without Trygwe (the local test login; it does not exist outside localhost). */
export const devLogin = (page, sub, to = '/') => page.goto(`/auth/dev?sub=${sub}&til=${encodeURIComponent(to)}`);

/** Opens the drawings of the draft that is open, without a payment (local test endpoint), and reloads. */
export async function unlockOpenDraft(page) {
  const status = await page.evaluate(() => fetch(`/api/dev/unlock/${sessionStorage.getItem('draft')}`, { method: 'POST' }).then((r) => r.status));
  if (status !== 200) throw new Error(`unlock: ${status}`);
  await page.reload();
}

export const drafts = (page) => page.evaluate(() => fetch('/api/drafts').then((r) => r.json()).then((r) => r.drafts));
