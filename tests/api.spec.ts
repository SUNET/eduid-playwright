import { APIRequestContext } from '@playwright/test';
import { test, expect, freshBrowser } from '../src/fixtures';
import { Account, uniqueEmail } from '../src/helpers/testdata';
import { codes } from '../src/helpers/codes';
import { VirtualAuthenticator } from '../src/helpers/webauthn';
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

/** The services of a logged-in account, as the bundle names them, and the config key of their URL. */
const ACCOUNT_SERVICES: Record<string, string> = {
  email: 'emails_service_url', personalData: 'personal_data_service_url', security: 'security_service_url',
  letterProofing: 'letter_proofing_service_url', orcid: 'orcid_service_url', ladok: 'ladok_service_url',
  eidas: 'eidas_service_url', bankid: 'bankid_service_url', frejaeID: 'freja_eid_service_url', oidceid: 'oidceid_service_url',
  svipe: 'svipe_service_url', groupManagement: 'group_mgmt_service_url',
};
type StepUpCall = { stepUp: true; body: object };
type StepUpPolicy = StepUpCall | { stepUp: false; why: string } | { stepUp: 'pending'; why: string };
const NO_ACCESS = 'does not give access to the account';
const EXTERNAL = 'the external identity provider authenticates the user';
const PENDING = 'waiting for a decision by SUNET; not asserted here';
/**
 * Every call the app makes that changes a logged-in account (api-017 keeps this complete), and whether the backend
 * must demand a recent login for it. api-015 checks each `stepUp: true` call once the login is old.
 * Classified from the answers of dev on 2026-12-12.
 */
const STEP_UP_POLICY: Record<string, StepUpPolicy> = {
  'security/change-password/set-password': { stepUp: true, body: { new_password: 'Xk3#vQ9!mLp2$wZr' } },
  'security/terminate-account': { stepUp: true, body: {} },
  'security/webauthn/register/begin': { stepUp: true, body: { authenticator: 'cross-platform' } },
  'security/webauthn/register/complete': { stepUp: true, body: { response: {}, description: 'stale' } },
  'security/webauthn/remove': { stepUp: true, body: { credential_key: 'none' } },
  'security/remove-identity': { stepUp: true, body: { identity_type: 'nin' } },
  'personalData/preferences': { stepUp: true, body: { always_use_security_key: false } },
  'personalData/user/name': { stepUp: false, why: NO_ACCESS },
  'personalData/user/language': { stepUp: false, why: NO_ACCESS },
  'security/authn-status': { stepUp: false, why: 'reads the authentication status' },
  'security/add-nin': { stepUp: false, why: 'an unverified number ' + NO_ACCESS },
  'security/remove-nin': { stepUp: false, why: 'an unverified number ' + NO_ACCESS },
  'security/refresh-official-user-data': { stepUp: false, why: 'reloads names from the population register' },
  'letterProofing/proofing': { stepUp: false, why: 'the letter goes to the registered address' },
  'letterProofing/verify-code': { stepUp: false, why: 'needs the code from the letter' },
  'orcid/connect-orcid': { stepUp: false, why: 'ORCID authenticates the user' },
  'orcid/remove': { stepUp: false, why: NO_ACCESS },
  'orcid/get-status': { stepUp: false, why: 'reads the status' },
  'ladok/link-user': { stepUp: false, why: 'needs a verified identity; ' + NO_ACCESS },
  'ladok/unlink-user': { stepUp: false, why: NO_ACCESS },
  'eidas/get-status': { stepUp: false, why: 'reads the status' },
  'eidas/mfa-register': { stepUp: false, why: EXTERNAL },
  'bankid/get-status': { stepUp: false, why: 'reads the status' },
  'bankid/mfa-register': { stepUp: false, why: EXTERNAL },
  'frejaeID/get-status': { stepUp: false, why: 'reads the status' },
  'frejaeID/mfa-register': { stepUp: false, why: EXTERNAL },
  'oidceid/get-status': { stepUp: false, why: 'reads the status' },
  'oidceid/mfa-register': { stepUp: false, why: EXTERNAL },
  'email/new': { stepUp: 'pending', why: PENDING },
  'email/verify': { stepUp: 'pending', why: PENDING },
  'email/primary': { stepUp: 'pending', why: PENDING },
  'email/remove': { stepUp: 'pending', why: PENDING },
  'email/resend-code': { stepUp: 'pending', why: PENDING },
};

/** `service/path` → the URL of the call, from the app's configuration. */
function callUrl(appConfig: Record<string, string>, call: string): string {
  const [service, ...path] = call.split('/');
  return appConfig[ACCOUNT_SERVICES[service]] + path.join('/');
}

type Urls = { personalData: string; security: string; letterProofing: string };

async function serviceUrls(request: APIRequestContext): Promise<Urls> {
  const response = await request.get(`${config.baseUrl}/services/jsconfig/config`);
  expect(response.ok()).toBe(true);
  const p = (await response.json()).payload;
  return { personalData: p.personal_data_service_url, security: p.security_service_url, letterProofing: p.letter_proofing_service_url };
}

/** All service URLs the app knows, from its own configuration. */
async function appConfig(request: APIRequestContext): Promise<Record<string, string>> {
  const response = await request.get(`${config.baseUrl}/services/jsconfig/config`);
  expect(response.ok()).toBe(true);
  return (await response.json()).payload;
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

  test('api-012 every account service answers 401 without a session', async ({ page }) => {
    const c = await appConfig(page.request);
    // One reading and the changing calls of each service that needs a logged-in user. BankID shares the eIDAS
    // service (eid.<host>/saml/). Group management and Svipe ID are configured but not deployed on dev (404).
    const calls: [string, string][] = [
      ['GET', `${c.emails_service_url}all`],
      ['POST', `${c.emails_service_url}new`],
      ['POST', `${c.security_service_url}change-password/set-password`],
      ['POST', `${c.security_service_url}terminate-account`],
      ['POST', `${c.security_service_url}webauthn/register/begin`],
      ['POST', `${c.letter_proofing_service_url}proofing`],
      ['GET', c.orcid_service_url],
      ['POST', `${c.orcid_service_url}connect-orcid`],
      ['GET', c.ladok_service_url],
      ['POST', `${c.ladok_service_url}link-user`],
      ['POST', `${c.eidas_service_url}verify-identity`],
      ['POST', `${c.bankid_service_url}verify-identity`],
      ['POST', `${c.freja_eid_service_url}verify-identity`],
      ['POST', `${c.oidceid_service_url}verify-identity`],
    ];
    for (const [method, url] of calls) {
      const response = await page.request.fetch(url, { method, headers: APP_HEADERS, data: method === 'POST' ? {} : undefined });
      expect.soft(response.status(), `${method} ${url}`).toBe(401);
      expect.soft(await response.text(), `${method} ${url}`).toContain(AUTH_REQUIRED);
    }
  });

  test('api-013 the services used before login refuse a missing or wrong CSRF token', async ({ page }) => {
    const c = await appConfig(page.request);
    const request = page.request;
    // Each service hands out a session and a token on its first call, as the app does when the page opens.
    const services = [
      { name: 'signup', start: `${c.signup_service_url}state`, change: `${c.signup_service_url}accept-tou`, data: { tou_accepted: true, tou_version: '2016-v1' }, control: `${c.signup_service_url}get-captcha` },
      { name: 'reset password', start: c.reset_password_service_url, change: c.reset_password_service_url, data: { email: 'nobody@dev.eduid.sunet.se' }, control: `${c.reset_password_service_url}get-captcha` },
    ];
    for (const service of services) {
      const token = (await (await request.get(service.start)).json()).payload.csrf_token as string;
      const missing = await (await request.post(service.change, { headers: APP_HEADERS, data: service.data })).json();
      expect.soft(missing.payload?.error?.csrf_token, `${service.name}: no token`).toEqual([CSRF_MISSING]);
      const wrong = await (await request.post(service.change, { headers: APP_HEADERS, data: { ...service.data, csrf_token: 'x'.repeat(40) } })).json();
      expect.soft(wrong.payload?.error?.csrf_token, `${service.name}: wrong token`).toEqual([CSRF_INVALID]);
      // Control: the session's own token is accepted, so the refusals above were the token.
      const control = await (await request.post(service.control, { headers: APP_HEADERS, data: { csrf_token: token } })).json();
      expect.soft(control.type, `${service.name}: valid token`).toMatch(/_SUCCESS$/);
    }
    // The login service checks the token before anything else.
    const login = await (await request.post(c.login_next_url, { headers: APP_HEADERS, data: {} })).json();
    expect.soft(login.payload?.error?.csrf_token, 'login: no token').toEqual([CSRF_MISSING]);
  });

  test('api-014 CORS on every service host lets the app in and turns another site away', async ({ page }) => {
    const c = await appConfig(page.request);
    const endpoints = [
      `${c.emails_service_url}new`,
      `${c.signup_service_url}accept-tou`,
      c.reset_password_service_url,
      c.login_next_url,
      `${c.eidas_service_url}verify-identity`,
      `${c.oidceid_service_url}verify-identity`,
      `${c.freja_eid_service_url}verify-identity`,
    ];
    const preflight = (url: string, origin: string) =>
      page.request.fetch(url, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-requested-with' } });
    for (const url of endpoints) {
      expect.soft((await preflight(url, config.baseUrl)).headers()['access-control-allow-origin'], `${url}: the app`).toBe(config.baseUrl);
      const foreign = (await preflight(url, FOREIGN_ORIGIN)).headers();
      expect.soft(foreign['access-control-allow-origin'], `${url}: another site`).toBeUndefined();
      expect.soft(foreign['access-control-allow-credentials'], `${url}: another site`).toBeUndefined();
    }
  });

  test('api-015 once the login is old, every step-up action demands a new login @slow', async ({ page, loggedInAccount }) => {
    void loggedInAccount;
    test.setTimeout(10 * 60_000);
    const c = await appConfig(page.request);
    const urls = await serviceUrls(page.request);
    const csrf = async () => (await userData(page.request, urls)).csrf_token;
    const authnStatus = async (frontendAction: string) =>
      (await (await page.request.post(`${c.security_service_url}authn-status`, { headers: APP_HEADERS, data: { frontend_action: frontendAction, csrf_token: await csrf() } })).json())
        .payload?.authn_status as string;
    const protectedActions = ['changepwAuthn', 'terminateAccountAuthn', 'addSecurityKeyAuthn', 'removeSecurityKeyAuthn', 'removeIdentity', 'changeSecurityPreferencesAuthn', 'verifyCredential'];

    // Right after login the login itself counts as the recent authentication (the key actions answer "no-mfa": no key yet).
    for (const action of protectedActions) expect.soft(await authnStatus(action), `${action} right after login`).toMatch(/^(ok|no-mfa)$/);

    // A deliberate real-time wait, like other-device-015: the server's own clock decides. On dev a password change
    // needs a new login after about 3 minutes, the other actions after about 5 (the backend default).
    await expect.poll(() => authnStatus('terminateAccountAuthn'), { timeout: 7 * 60_000, intervals: [15_000] }).toBe('stale');
    for (const action of protectedActions) expect.soft(await authnStatus(action), `${action} once the login is old`).toBe('stale');

    // Every call classified as step-up in STEP_UP_POLICY, sent as the app would; deleting the account goes last.
    const stepUp = Object.entries(STEP_UP_POLICY).filter(([, policy]) => policy.stepUp === true) as [string, StepUpCall][];
    stepUp.sort(([a], [b]) => Number(a === 'security/terminate-account') - Number(b === 'security/terminate-account'));
    for (const [call, policy] of stepUp) {
      const answer = await (await page.request.post(callUrl(c, call), { headers: APP_HEADERS, data: { ...policy.body, csrf_token: await csrf() } })).json();
      expect.soft(answer.payload?.message, call).toBe('authn_status.must-authenticate');
      expect.soft(answer.meta?.authn_status, call).toBe('stale');
    }

    // Nothing was changed: the account still answers with the same session.
    expect((await page.request.get(`${urls.personalData}all-user-data`)).status()).toBe(200);
  });

  test('api-017 every call the app makes to change a logged-in account is classified as step-up or not', async ({ page }) => {
    // Read the calls from the app's own bundle (RTK Query: `name: builder.query({ query: … ({ url: "x", body … }),
    // extraOptions: { service: "y" } })`). A call with a body changes something. A new one fails this test until
    // someone decides whether it needs a recent login and adds it to STEP_UP_POLICY (and so to api-015).
    const html = await (await page.request.get(`${config.baseUrl}/`)).text();
    const bundleUrl = html.match(/src="([^"]*\/static\/front-build\/[^"]+\.js[^"]*)"/)?.[1];
    expect(bundleUrl, 'the app bundle').toBeTruthy();
    const bundle = (await (await page.request.get(new URL(bundleUrl!, config.baseUrl).toString())).text()).replace(/\\n|\s+/g, ' ');
    const calls = new Set<string>();
    for (const m of bundle.matchAll(/(\w+):\s*builder\.(?:query|mutation)\(\{\s*query:[^=]*=>\s*\(\{\s*url:\s*"([^"]*)"([\s\S]{0,250}?)extraOptions:\s*\{\s*service:\s*"(\w+)"/g)) {
      const [, , url, rest, service] = m;
      if (ACCOUNT_SERVICES[service] && /\bbody\b/.test(rest)) calls.add(`${service}/${url}`);
    }
    expect(calls.size, 'calls found in the bundle (the parser still matches the build)').toBeGreaterThan(20);
    expect([...calls].filter((call) => !(call in STEP_UP_POLICY)).sort(), 'calls nobody has classified yet').toEqual([]);
    expect.soft(Object.keys(STEP_UP_POLICY).filter((call) => !calls.has(call)).sort(), 'classified calls the app no longer makes').toEqual([]);
  });
});

test.describe('One account cannot change another @security', () => {
  test('api-016 a logged-in user cannot remove, make primary or resend codes for another account\'s address, nor remove its security key', async ({ page, browser, loggedInAccount, browserName }) => {
    test.skip(browserName !== 'chromium', 'virtual authenticator needs Chromium');
    void loggedInAccount;
    const c = await appConfig(page.request);

    // Account B, in its own browser: a second (unconfirmed) address and a security key.
    const b = await freshBrowser(browser);
    const bAccount = await b.app.register.registerWithEmail();
    bAccount.eppn = await b.app.login.loginToDashboard(bAccount.email, bAccount.password);
    const bExtra = uniqueEmail('victim');
    const bCsrf = async () => (await userData(b.page.request, await serviceUrls(b.page.request))).csrf_token;
    const bPost = async (url: string, data: object) =>
      (await (await b.page.request.post(url, { headers: APP_HEADERS, data: { ...data, csrf_token: await bCsrf() } })).json());
    expect((await bPost(`${c.emails_service_url}new`, { email: bExtra, verified: false, primary: false })).type).toBe('POST_EMAIL_NEW_SUCCESS');
    await VirtualAuthenticator.attach(b.page);
    await b.app.header.goTo('security');
    await b.app.security.addKey('victim-key');
    const bState = async () => ({
      emails: (await (await b.page.request.get(`${c.emails_service_url}all`)).json()).payload.emails,
      credentials: (await (await b.page.request.get(`${c.security_service_url}credentials`)).json()).payload.credentials,
    });
    const before = await bState();
    // The password is listed as a credential too; take the security key.
    const bKey = (before.credentials as { key: string; credential_type: string }[]).find((k) => /webauthn/i.test(k.credential_type))?.key;
    expect(bKey, 'B has a security key').toBeTruthy();

    // Account A (logged in on `page`, so the session is fresh enough for step-up actions) targets B's data.
    const aCsrf = async () => (await userData(page.request, await serviceUrls(page.request))).csrf_token;
    const attempts: [string, string, object][] = [
      ['remove B\'s primary address', `${c.emails_service_url}remove`, { email: bAccount.email }],
      ['remove B\'s extra address', `${c.emails_service_url}remove`, { email: bExtra }],
      ['make B\'s address primary', `${c.emails_service_url}primary`, { email: bAccount.email }],
      ['resend B\'s confirmation code', `${c.emails_service_url}resend-code`, { email: bExtra }],
      ['remove B\'s security key', `${c.security_service_url}webauthn/remove`, { credential_key: bKey }],
    ];
    for (const [what, url, data] of attempts) {
      const answer = await (await page.request.post(url, { headers: APP_HEADERS, data: { ...data, csrf_token: await aCsrf() } })).json();
      expect.soft(answer.type, `${what}: refused`).not.toMatch(/_SUCCESS$/);
    }

    // B's account is unchanged, and the confirmation code B was sent still works (A's resend replaced nothing).
    expect.soft(await bState(), 'B\'s addresses and keys are unchanged').toEqual(before);
    const bCode = await codes.emailConfirmation(b.context, bExtra, bAccount.eppn);
    expect((await bPost(`${c.emails_service_url}verify`, { email: bExtra, code: bCode })).type).toBe('POST_EMAIL_VERIFY_SUCCESS');
    await b.context.close();
  });
});
