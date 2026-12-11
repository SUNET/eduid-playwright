import { Page } from '@playwright/test';
import { test, expect, freshBrowser } from '../src/fixtures';
import { config } from '../src/config';
import { LANGS, texts } from '../src/i18n';
import { errorNotification, setLanguage } from '../src/helpers/ui';

/**
 * Linking the account with ORCID and with ESI (European Student Identifier, fetched from Ladok).
 * What dev allows:
 * - ORCID: the button hands over to sandbox.orcid.org; finishing there needs an ORCID sandbox account,
 *   so only the hand-over and eduID's handling of the answer are tested (like Freja eID).
 * - ESI: dev's Ladok has no data for the test persons, so a verified account ends at "no ESI information";
 *   a successful link cannot be tested on dev.
 */
const APP_HEADERS = { 'X-Requested-With': 'XMLHttpRequest' };

async function serviceUrls(page: Page) {
  const p = (await (await page.request.get(`${config.baseUrl}/services/jsconfig/config`)).json()).payload;
  return { personalData: p.personal_data_service_url as string, orcid: p.orcid_service_url as string, ladok: p.ladok_service_url as string };
}

async function userData(page: Page) {
  const { personalData } = await serviceUrls(page);
  return (await (await page.request.get(`${personalData}all-user-data`)).json()).payload;
}

/** The university names from the Ladok service, in the given language, in the order the app lists them. */
async function universityNames(page: Page, lang: 'sv' | 'en'): Promise<string[]> {
  const { ladok } = await serviceUrls(page);
  const unis = (await (await page.request.get(`${ladok}universities`, { headers: APP_HEADERS })).json()).payload.universities;
  return Object.values(unis as Record<string, { name: Record<string, string> }>).map((u) => u.name[lang]);
}

test.describe('ESI (Ladok)', () => {
  for (const lang of LANGS) {
    test(`linking-001 an account without a verified identity cannot link its ESI (${lang})`, async ({ page, app, loggedInAccount }) => {
      const t = texts[lang].account;
      await app.header.goTo('account');
      await setLanguage(page, lang);
      await expect(app.account.esiSection.getByRole('heading', { name: t.esi, exact: true })).toBeVisible();
      await expect(app.account.esiToggle).not.toBeChecked();
      await expect(app.account.esiSection).toContainText(t.esiToggle);

      await app.account.openEsiUniversities();
      await expect(app.account.esiSection).toContainText(t.esiChooseUniversity);
      // The list is the one the Ladok service offers, in the page language.
      const expected = await universityNames(page, lang);
      expect(expected.length).toBeGreaterThan(0);
      expect(await app.account.esiUniversityOptions()).toEqual(expected);
      await page.getByRole('option', { name: expected[0], exact: true }).click();
      await expect(errorNotification(page)).toHaveText(t.esiNeedsVerifiedNin);

      // Nothing was stored: after a reload the switch is off again.
      expect((await userData(page)).ladok).toBeUndefined();
      await page.reload();
      await expect(app.account.esiSection).toBeVisible();
      await expect(app.account.esiToggle).not.toBeChecked();
    });
  }

  test('linking-002 a verified account with no ESI at the chosen university gets "no ESI information" and nothing is linked', async ({ page, app, verifiedAccount }) => {
    await app.start.openLogin();
    await app.login.loginToDashboard(verifiedAccount.email, verifiedAccount.password);
    await setLanguage(page, 'sv');
    await app.header.goTo('account');
    await app.account.openEsiUniversities();
    const [first] = await app.account.esiUniversityOptions();
    const linkResponse = page.waitForResponse((r) => r.url().endsWith('/link-user') && r.request().method() === 'POST');
    await page.getByRole('option', { name: first, exact: true }).click();
    // The refusal is about Ladok, not about the identity: the account is verified.
    expect((await (await linkResponse).json()).payload.message).toBe('ladok.no-data-for-user');
    await expect(errorNotification(page)).toHaveText(texts.sv.account.esiNoData);
    expect((await userData(page)).ladok).toBeUndefined();
  });

  test('linking-003 the Ladok service refuses an unknown university and checks the identity first @security', async ({ page, browser, verifiedAccount, loggedInAccount }) => {
    // loggedInAccount is logged in on `page`; verifiedAccount gets its own browser below.
    const linkUser = async (p: Page, ladokName: string) => {
      const { ladok } = await serviceUrls(p);
      const csrf = (await userData(p)).csrf_token;
      return (await (await p.request.post(`${ladok}link-user`, { headers: APP_HEADERS, data: { ladok_name: ladokName, csrf_token: csrf } })).json());
    };
    const unverified = await linkUser(page, 'gu');
    expect(unverified.error).toBe(true);
    expect(unverified.payload.message).toBe('ladok.no-verified-nin');

    const { page: other, app: otherApp, context } = await freshBrowser(browser);
    await otherApp.start.openLogin();
    await otherApp.login.loginToDashboard(verifiedAccount.email, verifiedAccount.password);
    for (const name of ['no-such-university', '../gu', '']) {
      const r = await linkUser(other, name);
      expect(r.error, `ladok_name "${name}"`).toBe(true);
      expect(r.payload.message, `ladok_name "${name}"`).toBe('ladok.missing-university');
    }
    expect((await userData(other)).ladok).toBeUndefined();
    await context.close();
  });
});

const ORCID_AUTHORIZE = /^https:\/\/sandbox\.orcid\.org\/oauth\/authorize/;

/**
 * Clicks "Länka ORCID konto" and returns the authorization request the browser was sent to. The ORCID
 * page itself is replaced by a stub: it keeps loading scripts long enough that the next navigation
 * collides with it in Firefox and WebKit.
 */
async function startOrcidLink(page: Page, connect: () => Promise<void>): Promise<URL> {
  await page.route(ORCID_AUTHORIZE, (route) => route.fulfill({ contentType: 'text/html', body: '<title>ORCID (stub)</title>' }));
  await connect();
  await page.waitForURL(ORCID_AUTHORIZE, { timeout: 30_000 });
  return new URL(page.url());
}

test.describe('ORCID', () => {
  test('linking-004 "Länka ORCID konto" hands over to ORCID with an OpenID request that comes back to eduID', async ({ page, app, loggedInAccount }) => {
    await app.header.goTo('account');
    await expect(page.getByRole('heading', { name: texts.sv.account.orcid, exact: true })).toBeVisible();
    const { orcid } = await serviceUrls(page);
    const requests: URL[] = [];
    for (let i = 0; i < 2; i++) {
      await app.header.goTo('account');
      requests.push(await startOrcidLink(page, () => app.account.connectOrcid.click()));
      await page.goto(`${config.baseUrl}/account`);
    }
    for (const u of requests) {
      expect(u.searchParams.get('response_type')).toBe('code');
      expect(u.searchParams.get('scope')).toBe('openid');
      expect(u.searchParams.get('client_id')).toBeTruthy();
      expect(u.searchParams.get('redirect_uri')).toBe(`${orcid}authorization-response`);
      expect(u.searchParams.get('state')?.length).toBeGreaterThanOrEqual(20);
      expect(u.searchParams.get('nonce')?.length).toBeGreaterThanOrEqual(20);
    }
    // A new state and nonce for every attempt.
    expect(requests[1].searchParams.get('state')).not.toBe(requests[0].searchParams.get('state'));
    expect(requests[1].searchParams.get('nonce')).not.toBe(requests[0].searchParams.get('nonce'));
    // Whether ORCID accepts the client and redirect URI cannot be seen here: sandbox ORCID shows its sign-in
    // page even for an unknown client and only checks after the sign-in.
  });

  test('linking-005 an ORCID answer eduID did not ask for is refused and links nothing @security', async ({ page, app, loggedInAccount }) => {
    const { orcid } = await serviceUrls(page);
    // Start a real request, so the session has a state, then answer with another one.
    await app.header.goTo('account');
    const realState = (await startOrcidLink(page, () => app.account.connectOrcid.click())).searchParams.get('state')!;
    for (const [query, ctx] of [
      [`code=forged&state=${realState}x`, 'oidc_response_unsolicited'],
      ['code=forged&state=forged', 'oidc_response_unsolicited'],
      ['error=access_denied&state=forged', 'oidc_response_unsolicited'],
      ['', 'oidc_response_fail'],
    ]) {
      await page.goto(`${orcid}authorization-response?${query}`);
      await page.waitForURL(`${config.baseUrl}/errors?**`);
      expect(new URL(page.url()).searchParams.get('ctx'), query).toBe(ctx);
    }
    expect((await userData(page)).orcid).toBeUndefined();
  });
});
