import { APIRequestContext } from '@playwright/test';
import { test, expect, freshBrowser } from '../src/fixtures';
import { Account } from '../src/helpers/testdata';
import { config } from '../src/config';

/**
 * The dashboard backend (`dashboard.<host>/services/…`), called directly instead of through the pages.
 * These checks protect against security regressions that the UI cannot show: a page that hides a button
 * says nothing about whether the server would accept the request.
 *
 * The service URLs come from the app's own configuration (`/services/jsconfig/config`), as in the app.
 * The texts below are API messages, not UI texts, so they are not in src/i18n.ts.
 */
const AUTH_REQUIRED = 'Authentication required';
const CSRF_INVALID = 'CSRF failed to validate';
const CSRF_MISSING = 'Missing data for required field.';
const CSRF_NO_HEADER = 'CSRF missing custom X-Requested-With header';
/** The app sends this header on every call; the backend requires it before it looks at the token. */
const APP_HEADERS = { 'X-Requested-With': 'XMLHttpRequest' };
const FOREIGN_ORIGIN = 'https://evil.example';

type Urls = { personalData: string; security: string; letterProofing: string };

async function serviceUrls(request: APIRequestContext): Promise<Urls> {
  const response = await request.get(`${config.baseUrl}/services/jsconfig/config`);
  expect(response.ok()).toBe(true);
  const p = (await response.json()).payload;
  return { personalData: p.personal_data_service_url, security: p.security_service_url, letterProofing: p.letter_proofing_service_url };
}

async function userData(request: APIRequestContext, urls: Urls) {
  const response = await request.get(`${urls.personalData}all-user-data`);
  expect(response.status()).toBe(200);
  return (await response.json()).payload as { csrf_token: string; language?: string };
}

/** The same call the Account page makes when the language is changed. */
async function postLanguage(request: APIRequestContext, urls: Urls, data: object, headers: Record<string, string> = APP_HEADERS) {
  const response = await request.post(`${urls.personalData}user/language`, { data, headers });
  expect(response.status()).toBe(200); // the backend reports failures in the body
  return (await response.json()) as { error?: boolean; type: string; payload: { language?: string; error?: { csrf_token?: string[] } } };
}

/** Puts the account on Swedish with a valid request, so a later change to English shows that a request got through. */
async function startInSwedish(request: APIRequestContext, urls: Urls): Promise<void> {
  const answer = await postLanguage(request, urls, { language: 'sv', csrf_token: (await userData(request, urls)).csrf_token });
  expect(answer.error, JSON.stringify(answer)).toBeFalsy();
}

async function expectStillSwedish(request: APIRequestContext, urls: Urls): Promise<void> {
  expect((await userData(request, urls)).language).toBe('sv');
}

/** The same call the Identity page makes for "Namn & visningsnamn". */
async function postName(request: APIRequestContext, urls: Urls, names: Record<string, string>) {
  return request.post(`${urls.personalData}user/name`, { data: { ...names, csrf_token: (await userData(request, urls)).csrf_token }, headers: APP_HEADERS });
}

async function storedNames(request: APIRequestContext, urls: Urls) {
  const d = (await userData(request, urls)) as unknown as Record<string, string | undefined>;
  return { given_name: d.given_name, surname: d.surname, chosen_given_name: d.chosen_given_name, legal_name: d.legal_name };
}

test.describe('Backend API @security', () => {
  test('api-001 the account endpoints answer 401 without a session', async ({ page }) => {
    const urls = await serviceUrls(page.request);
    const calls: [string, string][] = [
      ['GET', `${urls.personalData}all-user-data`],
      ['GET', `${urls.personalData}user`],
      ['GET', `${urls.security}credentials`],
      ['GET', `${urls.letterProofing}proofing`],
      ['POST', `${urls.personalData}user/language`],
    ];
    for (const [method, url] of calls) {
      const response = await page.request.fetch(url, { method, headers: APP_HEADERS, data: method === 'POST' ? { language: 'en' } : undefined });
      expect.soft(response.status(), `${method} ${url}`).toBe(401);
      expect.soft(await response.text(), `${method} ${url}`).toContain(AUTH_REQUIRED);
    }
  });

  test('api-002 a wrong CSRF token is refused; the right one is accepted', async ({ page, loggedInAccount }) => {
    void loggedInAccount;
    const urls = await serviceUrls(page.request);
    await startInSwedish(page.request, urls);

    const refused = await postLanguage(page.request, urls, { language: 'en', csrf_token: 'x'.repeat(40) });
    expect(refused.error).toBe(true);
    expect(refused.payload.error?.csrf_token).toEqual([CSRF_INVALID]);
    await expectStillSwedish(page.request, urls);

    // Control: the same request with the session's own token goes through, so the refusal above was the token.
    const accepted = await postLanguage(page.request, urls, { language: 'en', csrf_token: (await userData(page.request, urls)).csrf_token });
    expect(accepted.error, JSON.stringify(accepted)).toBeFalsy();
    expect(accepted.payload.language).toBe('en');
  });

  test('api-003 a request without a CSRF token is refused', async ({ page, loggedInAccount }) => {
    void loggedInAccount;
    const urls = await serviceUrls(page.request);
    await startInSwedish(page.request, urls);

    const refused = await postLanguage(page.request, urls, { language: 'en' });
    expect(refused.error).toBe(true);
    expect(refused.payload.error?.csrf_token).toEqual([CSRF_MISSING]);
    await expectStillSwedish(page.request, urls);
  });

  test('api-004 a CSRF token from another session of the same user is refused', async ({ page, browser, loggedInAccount }) => {
    const urls = await serviceUrls(page.request);
    await startInSwedish(page.request, urls);

    const other = await freshBrowser(browser);
    await other.app.start.openLogin();
    await other.app.login.loginToDashboard(loggedInAccount.email, loggedInAccount.password);
    const otherToken = (await userData(other.page.request, urls)).csrf_token;
    await other.context.close();

    const refused = await postLanguage(page.request, urls, { language: 'en', csrf_token: otherToken });
    expect(refused.error).toBe(true);
    expect(refused.payload.error?.csrf_token).toEqual([CSRF_INVALID]);
    await expectStillSwedish(page.request, urls);
  });

  test('api-005 a valid CSRF token is refused without the X-Requested-With header', async ({ page, loggedInAccount }) => {
    void loggedInAccount;
    const urls = await serviceUrls(page.request);
    await startInSwedish(page.request, urls);

    // A cross-site form post cannot set this header, and a cross-site script cannot without passing CORS (api-006).
    const refused = await postLanguage(page.request, urls, { language: 'en', csrf_token: (await userData(page.request, urls)).csrf_token }, {});
    expect(refused.error).toBe(true);
    expect(refused.payload.error?.csrf_token).toEqual([CSRF_NO_HEADER]);
    await expectStillSwedish(page.request, urls);
  });

  test('api-006 CORS lets the app call the API, but not another site', async ({ page }) => {
    const urls = await serviceUrls(page.request);
    const preflight = (origin: string) =>
      page.request.fetch(`${urls.personalData}user/language`, {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-requested-with' },
      });

    const own = (await preflight(config.baseUrl)).headers();
    expect(own['access-control-allow-origin']).toBe(config.baseUrl);
    expect(own['access-control-allow-credentials']).toBe('true');

    const foreign = (await preflight(FOREIGN_ORIGIN)).headers();
    expect(foreign['access-control-allow-origin']).toBeUndefined();
    expect(foreign['access-control-allow-credentials']).toBeUndefined();
  });

  test('api-007 an endpoint that changes data does not accept GET', async ({ page, loggedInAccount }) => {
    void loggedInAccount;
    const urls = await serviceUrls(page.request);
    expect((await page.request.get(`${urls.personalData}user/language`)).status()).toBe(405);
  });

  test('api-008 after logout the old session cookies get 401 from the API', async ({ page, app, browser, loggedInAccount }) => {
    void loggedInAccount;
    const urls = await serviceUrls(page.request);
    await userData(page.request, urls); // the session works
    const stolen = await page.context().storageState();
    await app.header.logout();

    // dashboard-006 checks the pages; this checks the API, which the pages could hide behind a client-side redirect.
    const replay = await browser.newContext({ storageState: stolen });
    const response = await replay.request.get(`${urls.personalData}all-user-data`);
    expect(response.status()).toBe(401);
    expect(await response.text()).toContain(AUTH_REQUIRED);
    await replay.close();
  });

  test('api-009 a name request with legal_name gets a clean answer, not a server error [known defect DEF-21]', async ({ page, loggedInAccount }) => {
    // The request schema accepts legal_name, but the handler does not take it: dev answers HTTP 500.
    test.fail(true, 'DEF-21: POST user/name with legal_name answers HTTP 500');
    const urls = await serviceUrls(page.request);
    const before = await storedNames(page.request, urls);
    const response = await postName(page.request, urls, { given_name: loggedInAccount.givenName, surname: loggedInAccount.surName, legal_name: 'Mallory Fraudster' });
    expect(await storedNames(page.request, urls)).toEqual(before); // nothing is stored either way
    expect(response.status()).toBe(200);
    expect((await response.json()).type).toMatch(/^POST_PERSONAL_DATA_USER_NAME_/);
  });

  test('api-010 the names of a verified identity cannot be changed', async ({ page, app, verifiedAccount }) => {
    await app.start.openLogin();
    await app.login.loginToDashboard(verifiedAccount.email, verifiedAccount.password);
    const urls = await serviceUrls(page.request);
    const before = await storedNames(page.request, urls);
    expect(before.legal_name).toBe(`${before.given_name} ${before.surname}`);

    const response = await postName(page.request, urls, { given_name: 'Mallory', surname: 'Fraudster' });
    expect(response.status()).toBe(200);
    // OBS-25: the answer says "saved" (POST_PERSONAL_DATA_USER_NAME_SUCCESS) although the names are kept.
    expect(await storedNames(page.request, urls)).toEqual(before);
  });

  test('api-011 the chosen given name must be one of the given names', async ({ page, loggedInAccount }) => {
    const urls = await serviceUrls(page.request);
    const person: Pick<Account, 'givenName' | 'surName'> = { givenName: 'Anna Maria', surName: loggedInAccount.surName };
    const names = (chosen: string) => ({ given_name: person.givenName, surname: person.surName, chosen_given_name: chosen });

    for (const invalid of ['Mallory', 'Anna Mallory']) {
      const answer = await (await postName(page.request, urls, names(invalid))).json();
      expect.soft(answer.type, invalid).toBe('POST_PERSONAL_DATA_USER_NAME_FAIL');
      expect.soft(answer.payload?.message, invalid).toBe('pdata.chosen_given_name_invalid');
    }
    for (const valid of ['Maria', 'Anna Maria']) {
      const answer = await (await postName(page.request, urls, names(valid))).json();
      expect.soft(answer.type, valid).toBe('POST_PERSONAL_DATA_USER_NAME_SUCCESS');
      expect.soft((await storedNames(page.request, urls)).chosen_given_name, valid).toBe(valid);
    }
  });
});
