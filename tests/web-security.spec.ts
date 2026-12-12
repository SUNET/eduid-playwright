import { APIRequestContext, APIResponse, Page } from '@playwright/test';
import { test, expect } from '../src/fixtures';
import { config } from '../src/config';
import { VirtualAuthenticator } from '../src/helpers/webauthn';
import { openOnDevice2, startOtherDeviceRemembered } from '../src/helpers/flows';

/*
 * Redirects and output escaping, tested through eduID's normal pages and its logout endpoint.
 * registration-012 (registration.spec.ts) covers HTML in the name on the dashboard.
 */

/** Text that would add elements and run script if a page rendered it as HTML. */
const HTML_NAME = '<b>Bold</b><img src=x onerror="window.__xss=1">';
const HTML_KEY_NAME = '<i>k</i><img src=x onerror="window.__xss=1">'; // key names: max 50 characters

/** The text is shown literally, nothing from it was turned into elements, and no script ran. */
async function expectShownAsText(page: Page, where: string, text: string): Promise<void> {
  await expect(page.locator('main, #root').first(), where).toContainText(text);
  await expect(page.locator('img[src="x"]'), `${where}: no injected <img>`).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss), `${where}: no script ran`).toBeUndefined();
}

test.describe('Redirects @security', () => {
  test.use({ magicCookie: false });

  const logout = `https://dashboard.${config.host}/services/authn/logout`;
  // `.invalid` is reserved (RFC 2606), so these addresses can never resolve.
  for (const next of ['https://redirect-test.invalid/', '//redirect-test.invalid/', '/\\redirect-test.invalid/']) {
    test(`web-security-001 logout ignores an outside "next" address (${next})`, async ({ request }) => {
      const response = await request.get(`${logout}?next=${encodeURIComponent(next)}`, { maxRedirects: 0, failOnStatusCode: false });
      expect(response.status()).toBe(302);
      const location = new URL(response.headers()['location'], logout);
      expect(location.origin).toBe(config.baseUrl);
    });
  }
});

test.describe('Redirect after login @security', () => {
  test('web-security-002 a login started from a deep link ends on eduID\'s own dashboard', async ({ page, app, sharedAccount }) => {
    await page.goto('/account');
    await expect(app.login.submit).toBeVisible();
    await app.login.login(sharedAccount.email, sharedAccount.password);
    await expect(page.locator('#header')).toContainText(sharedAccount.email, { timeout: 30_000 });
    // The target after login is chosen on the server (frontend_action), not taken from the URL. The deep link
    // itself is not kept: the user lands on /start, not /account (observation OBS-23).
    await expect(page).toHaveURL(`${config.baseUrl}/start`);
  });
});

test.describe('Output escaping @security', () => {
  test('web-security-003 HTML in the names is shown as text on every page that shows them, also on the other-device page', async ({ page, app, loggedInAccount, browser }) => {
    await app.header.goTo('identity');
    await app.identity.updateNames(HTML_NAME, 'Escape');
    await expectShownAsText(page, 'identity', HTML_NAME);

    for (const section of ['start', 'account', 'security'] as const) {
      await app.header.goTo(section);
      await expect(page.locator('#root')).toBeVisible();
      await expect(page.locator('img[src="x"]'), `${section}: no injected <img>`).toHaveCount(0);
    }
    await app.header.goTo('start');
    await expectShownAsText(page, 'dashboard', HTML_NAME);

    // Device 2 of "log in with another device" shows the remembered user's name (OBS-16).
    await app.header.logout();
    await startOtherDeviceRemembered(app, loggedInAccount);
    const device2 = await openOnDevice2(browser, app);
    try {
      await expectShownAsText(device2.page, 'other device, device 2', HTML_NAME);
    } finally {
      await device2.context.close();
    }
  });

  test('web-security-004 HTML in a security key name is shown as text', async ({ page, app, loggedInAccount, browserName }) => {
    test.skip(browserName !== 'chromium', 'virtual authenticator needs Chromium');
    void loggedInAccount;
    await VirtualAuthenticator.attach(page);
    await app.header.goTo('security');
    await app.security.addKey(HTML_KEY_NAME);
    await expectShownAsText(page, 'security', HTML_KEY_NAME);
    await page.reload();
    await expectShownAsText(page, 'security after reload', HTML_KEY_NAME);
  });
});

/** One answer of each kind from every eduID host: the app, the IdP, the dashboard API, signup and eID, incl. 401/404. */
async function eduidAnswers(request: APIRequestContext): Promise<[string, APIResponse][]> {
  const c = (await (await request.get(`${config.baseUrl}/services/jsconfig/config`)).json()).payload as Record<string, string>;
  const urls: [string, string][] = [
    ['app', `${config.baseUrl}/`],
    ['app, unknown page', `${config.baseUrl}/no-such-page`],
    ['IdP (reset password)', c.reset_password_service_url],
    ['dashboard API, 401', `${c.personal_data_service_url}all-user-data`],
    ['dashboard API, 404', `${c.personal_data_service_url}no-such-endpoint`],
    ['signup', `${c.signup_service_url}state`],
    ['eID, 401', c.eidas_service_url],
  ];
  return Promise.all(urls.map(async ([name, url]) => [`${name} ${url}`, await request.get(url, { failOnStatusCode: false, maxRedirects: 0 })] as [string, APIResponse]));
}

/** The directives of a Content-Security-Policy header. */
function cspDirectives(header: string | undefined): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const part of (header ?? '').split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) result.set(name.toLowerCase(), sources);
  }
  return result;
}

test.describe('Security headers and cookies on every eduID host @security', () => {
  test.use({ magicCookie: false });

  test('web-security-005 every eduID host sends HSTS, nosniff and frame-ancestors \'none\', also on 401 and 404 answers', async ({ request }) => {
    // dashboard-008 checks the start page of three hosts; this covers the API hosts and error answers too.
    for (const [name, response] of await eduidAnswers(request)) {
      const h = response.headers();
      expect.soft(h['strict-transport-security'], `${name}: HSTS`).toMatch(/max-age=\d{8,}/);
      expect.soft(h['x-content-type-options'], `${name}: nosniff`).toBe('nosniff');
      expect.soft(cspDirectives(h['content-security-policy']).get('frame-ancestors'), `${name}: frame-ancestors`).toEqual(["'none'"]);
    }
  });

  test('web-security-006 the Content-Security-Policy runs scripts only from eduID: no inline or eval\'d script, no wildcard', async ({ request }) => {
    for (const [name, response] of await eduidAnswers(request)) {
      const csp = cspDirectives(response.headers()['content-security-policy']);
      expect.soft(csp.size, `${name}: has a CSP`).toBeGreaterThan(0);
      // Without script-src, default-src decides what may run.
      const scripts = csp.get('script-src') ?? csp.get('default-src') ?? ['*'];
      for (const source of scripts) {
        expect.soft(source, `${name}: script source`).not.toMatch(/^('unsafe-inline'|'unsafe-eval'|'unsafe-hashes'|\*|data:|blob:|http:|https:)$/);
        if (/^https:\/\//.test(source)) {
          const host = new URL(source).hostname;
          expect.soft(host === config.host || host.endsWith(`.${config.host}`), `${name}: script source ${source} is eduID`).toBe(true);
        }
      }
    }
  });

  test('web-security-007 eduID pages tell the browser not to pass their address on to other sites (Referrer-Policy) [known defect DEF-23]', async ({ request }) => {
    test.fail(true, 'DEF-23: no eduID host sends a Referrer-Policy header');
    // Reset and confirmation links carry codes in the address; the header makes sure they never leave eduID.
    for (const [name, response] of await eduidAnswers(request)) {
      expect.soft(response.headers()['referrer-policy'] ?? '(none)', `${name}: Referrer-Policy`).toMatch(/^(no-referrer|same-origin|strict-origin|strict-origin-when-cross-origin)$/);
    }
  });

  test('web-security-008 every cookie eduID sets is Secure and HttpOnly; the session cookie states its SameSite rule', async ({ request }) => {
    const c = (await (await request.get(`${config.baseUrl}/services/jsconfig/config`)).json()).payload as Record<string, string>;
    // The services that start a session before login. dashboard-007 checks the cookies after a login in the browser.
    const cookies = [];
    for (const url of [c.reset_password_service_url, `${c.signup_service_url}state`, `https://idp.${config.host}/`]) {
      const response = await request.get(url, { failOnStatusCode: false, maxRedirects: 0 });
      for (const { name, value } of response.headersArray()) if (name.toLowerCase() === 'set-cookie') cookies.push({ url, header: value });
    }
    expect(cookies.length).toBeGreaterThan(0);
    let sessionCookies = 0;
    for (const { url, header } of cookies) {
      const [nameValue, ...attributes] = header.split(';').map((a) => a.trim().toLowerCase());
      const cookie = `${nameValue.split('=')[0]} from ${url}`;
      expect.soft(attributes, `${cookie}: Secure`).toContain('secure');
      expect.soft(attributes, `${cookie}: HttpOnly`).toContain('httponly');
      if (/sid$/.test(nameValue.split('=')[0])) {
        sessionCookies++;
        // SameSite=None is needed: services post the SAML request to eduID from their own site (swamid.spec.ts),
        // and the session must come along for single sign-on. CSRF is stopped by the token checks (api-002…005).
        expect.soft(attributes.find((a) => a.startsWith('samesite=')), `${cookie}: SameSite`).toMatch(/^samesite=(none|lax|strict)$/);
      }
    }
    expect(sessionCookies, 'a session cookie was set').toBeGreaterThan(0);
  });
});
