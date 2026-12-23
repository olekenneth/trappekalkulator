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
