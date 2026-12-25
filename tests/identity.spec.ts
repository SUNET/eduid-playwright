import { APIRequestContext } from '@playwright/test';
import { test, expect, verifyIdentityWithFreja } from '../src/fixtures';
import { config } from '../src/config';
import { LANGS, texts } from '../src/i18n';
import { addNinCookie, codes } from '../src/helpers/codes';
import { randomPerson } from '../src/helpers/testdata';
import { errorNotification, fillStable, setLanguage } from '../src/helpers/ui';
import { VirtualAuthenticator } from '../src/helpers/webauthn';

const APP_HEADERS = { 'X-Requested-With': 'XMLHttpRequest' };

/** The personal-data service's view of the logged-in user, with the CSRF token and verified number. */
async function userNames(request: APIRequestContext) {
  const cfg = (await (await request.get(`${config.baseUrl}/services/jsconfig/config`)).json()).payload;
  const p = (await (await request.get(`${cfg.personal_data_service_url}all-user-data`)).json()).payload;
  return {
    given_name: p.given_name as string,
    surname: p.surname as string,
    chosen_given_name: p.chosen_given_name as string | undefined,
    csrf_token: p.csrf_token as string,
    nin: p.identities?.nin as { number: string; verified: boolean } | undefined,
  };
}

/** The SAML service that the Freja+ (and eIDAS/BankID) identity proofing posts to. */
async function samlServiceUrl(request: APIRequestContext): Promise<string> {
  return (await (await request.get(`${config.baseUrl}/services/jsconfig/config`)).json()).payload.bankid_service_url as string;
}

test.describe('Identity page', () => {
  for (const lang of LANGS) {
    test(`identity-001 identity page lists the verification methods and names (${lang})`, async ({ page, app, sharedAccount }) => {
      const t = texts[lang];
      await app.start.openLogin();
      await app.login.loginToDashboard(sharedAccount.email, sharedAccount.password);
      await setLanguage(page, lang);
      await app.header.goTo('identity');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.identity.heading);
      await expect(page.locator('#verify-identity')).toContainText(t.identity.swedish);
      await expect(page.locator('#verify-identity')).toContainText(t.identity.eu);
      await expect(page.locator('#verify-identity')).toContainText(t.identity.world);
      await expect(page.locator('#personal-data')).toContainText(t.identity.names);
      await expect(app.identity.shownGivenName).toHaveText(sharedAccount.givenName);
      await expect(app.identity.shownSurname).toHaveText(sharedAccount.surName);
      await setLanguage(page, 'sv');
    });
  }
});

test.describe('Verify identity', () => {
  test('identity-002 verify identity by letter (code fetched from the test endpoint); dashboard then shows a verified identity', async ({ page, app, loggedInAccount }) => {
    await app.header.goTo('identity');
    await page.locator('#swedish-button').click();
    await page.locator('#se-letter-button').click();

    // The national ID field masks its value (••••), so it cannot be read back — type it once.
    await expect(app.identity.ninInput).toHaveAttribute('placeholder', /12|åååå|yyyy/i);
    await app.identity.ninInput.pressSequentially(loggedInAccount.identityNumber);
    await addNinCookie(page.context(), loggedInAccount.identityNumber);
    await app.identity.addNin.click();
    await expect(page.locator('#se-letter')).toContainText(loggedInAccount.identityNumber.slice(0, 8) + '****');

    // Order the letter.
    await page.locator('#se-letter button', { hasText: /fortsätt|proceed|continue/i }).click();
    const accept = page.locator('#letter-confirm-modal-accept-button');
    if (await accept.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await accept.click();

    // "Receive" it.
    const code = await codes.letter(page.context());
    const proceed = page.locator('#se-letter button', { hasText: /fortsätt|proceed/i });
    if (!(await app.identity.letterCodeInput.isVisible())) await proceed.click();
    await fillStable(app.identity.letterCodeInput, code);
    await app.identity.letterCodeSubmit.click();

    await app.header.goTo('start');
    await expect(app.dashboard.statusOverview).toContainText(texts.sv.dashboard.verifiedIdentity);
  });

  test('identity-003 a wrong letter code is rejected', async ({ page, app, loggedInAccount }) => {
    await app.header.goTo('identity');
    await page.locator('#swedish-button').click();
    await page.locator('#se-letter-button').click();
    await app.identity.ninInput.pressSequentially(loggedInAccount.identityNumber);
    await addNinCookie(page.context(), loggedInAccount.identityNumber);
    await app.identity.addNin.click();
    await page.locator('#se-letter button', { hasText: /fortsätt|proceed|continue/i }).click();
    const accept = page.locator('#letter-confirm-modal-accept-button');
    if (await accept.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await accept.click();

    const proceed = page.locator('#se-letter button', { hasText: /fortsätt|proceed/i });
    if (!(await app.identity.letterCodeInput.isVisible())) await proceed.click();
    await fillStable(app.identity.letterCodeInput, '1qvw3fw2q3');
    await app.identity.letterCodeSubmit.click();
    await expect(errorNotification(page)).toBeVisible();
    await app.header.goTo('start');
    await expect(app.dashboard.statusOverview).toContainText(texts.sv.dashboard.verifyIdentity);
  });

  test('identity-004 an invalid Swedish national ID number is rejected client-side', async ({ page, app, loggedInAccount }) => {
    void loggedInAccount;
    await app.header.goTo('identity');
    await page.locator('#swedish-button').click();
    await page.locator('#se-letter-button').click();
    await app.identity.ninInput.pressSequentially('190001011234'); // fails the Luhn check
    await app.identity.ninInput.blur();
    await expect(app.identity.addNin).toBeDisabled();
  });
});

test.describe('Names of a verified identity', () => {
  // The display-name select only lets you choose when there is more than one given name, so these
  // tests verify a two-given-name identity ("Anna Maria"); the national ID number comes from the
  // worker's own pool (loggedInAccount). api-010/011 cover the same rules through the API only.

  test('identity-005 with several given names, one can be chosen as the display name', async ({ page, app, loggedInAccount }) => {
    test.setTimeout(3 * 60_000);
    const surname = loggedInAccount.surName;
    await verifyIdentityWithFreja(page, { ...loggedInAccount, givenName: 'Anna Maria' });
    await app.header.goTo('identity');

    // Both given names make up the display name to begin with, and the names are shown read-only.
    await expect(app.identity.shownGivenName).toHaveText('Anna Maria');
    await expect(app.identity.shownSurname).toHaveText(surname);
    await expect(app.identity.shownDisplayName).toHaveText(`Anna Maria ${surname}`);

    // Drop "Anna" from the display name and save.
    await app.identity.changeNames.click();
    await app.identity.removeGivenName('Anna').click();
    await app.identity.saveNames.click();

    // The display name is now just "Maria <surname>"; the full given names are unchanged.
    await expect(app.identity.shownDisplayName).toHaveText(`Maria ${surname}`);
    await expect(app.identity.shownGivenName).toHaveText('Anna Maria');
    expect(await userNames(page.request)).toMatchObject({ given_name: 'Anna Maria', surname, chosen_given_name: 'Maria' });
  });

  test('identity-006 the names can be refreshed from the population register', async ({ page, app, loggedInAccount, browserName }) => {
    // refresh-official-user-data is a Navet lookup that dev answers with 5xx under load (OBS-18); the flow
    // itself does not depend on the browser engine, so it is checked in Chromium only to stay reliable.
    test.skip(browserName !== 'chromium', 'refresh-official-user-data is too 5xx-prone on dev under cross-browser load');
    test.setTimeout(3 * 60_000);
    await verifyIdentityWithFreja(page, { ...loggedInAccount, givenName: 'Anna Maria' });
    await app.header.goTo('identity');
    await app.identity.changeNames.click();

    // One click re-fetches the names; the endpoint is rate-limited, so it must not be retried. dev sometimes
    // answers 5xx (OBS-18); treat that as an environment problem and skip rather than fail.
    const response = page.waitForResponse((r) => r.url().includes('refresh-official-user-data'), { timeout: 20_000 });
    await app.identity.refreshNames.click();
    const status = (await response).status();
    test.skip(status >= 500, `dev answered HTTP ${status} to refresh-official-user-data (OBS-18)`);

    // The shown names now reflect the register (what all-user-data holds); typically no longer "Anna Maria".
    const official = await userNames(page.request);
    await expect(app.identity.shownGivenName).toHaveText(official.given_name);
    await expect(app.identity.shownSurname).toHaveText(official.surname);
  });

  test('identity-009 removing every given name from the display name resets it to all given names [known defect DEF-22]', async ({ page, app, loggedInAccount }) => {
    test.fail(true, 'DEF-22: with no given name chosen, Save sends the previously chosen name again');
    test.setTimeout(3 * 60_000);
    const surname = loggedInAccount.surName;
    await verifyIdentityWithFreja(page, { ...loggedInAccount, givenName: 'Anna Maria' });
    await app.header.goTo('identity');

    // First choose "Maria" only, as in identity-005.
    await app.identity.changeNames.click();
    await app.identity.removeGivenName('Anna').click();
    await app.identity.saveNames.click();
    await expect(app.identity.shownDisplayName).toHaveText(`Maria ${surname}`);

    // Then remove the last chosen name too: the display name falls back to the full given names.
    // The reopened editor initialises again right after mounting, which can bring the chip back, so remove it
    // until it stays gone.
    await app.identity.changeNames.click();
    await expect(async () => {
      if (await app.identity.removeGivenName('Maria').isVisible()) await app.identity.removeGivenName('Maria').click();
      await expect(app.identity.removeGivenName('Maria')).toHaveCount(0, { timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    await app.identity.saveNames.click();
    await expect(app.identity.shownDisplayName).toHaveText(`Anna Maria ${surname}`);
    expect((await userNames(page.request)).given_name).toBe('Anna Maria');
  });
});

test.describe('Re-proofing a verified identity', () => {
  test('identity-007 a verified Swedish identity is not replaced by a second Freja+ proofing as another person @security', async ({ page, app, loggedInAccount }) => {
    test.setTimeout(3 * 60_000);
    const saml = await samlServiceUrl(page.request);

    // Person A is verified with Freja+ at the reference IdP.
    await verifyIdentityWithFreja(page, loggedInAccount);
    const before = await userNames(page.request);
    expect(before.nin?.verified).toBe(true);
    await page.goto('/identity');
    await expect(app.identity.verifiedNin).toBeVisible();
    await expect(app.identity.verifyOptions).toHaveCount(0); // the UI no longer offers a new proofing

    // Start a fresh Freja+ proofing with the call the UI hides, and authenticate as a different person B.
    const b = randomPerson();
    expect(b.identityNumber).not.toBe(before.nin?.number);
    const start = await (await page.request.post(`${saml}verify-identity`, {
      headers: APP_HEADERS,
      data: { method: 'freja', frontend_action: 'verifyIdentity', csrf_token: before.csrf_token },
    })).json();
    const location = start.payload?.location as string | undefined;
    // Record which path ran, so a pass says whether the backend refused to start or rejected B's answer.
    if (!location) {
      test.info().annotations.push({ type: 'path', description: `verify-identity refused to start: ${JSON.stringify(start.payload)}` });
    } else {
      // The IdP authenticates B; the point is that the backend must not apply B to this account.
      await addNinCookie(page.context(), b.identityNumber);
      await page.goto(location);
      // Not caught: if the IdP login breaks, the attack was never carried out and the test must not pass.
      // authenticateAs returns once the browser is back on eduID, i.e. after the backend has handled B's answer.
      await app.refIdp.authenticateAs(b);
      test.info().annotations.push({ type: 'path', description: 'reference IdP authenticated person B; backend answer checked below' });
    }

    // The account still describes person A only: B's number and names did not replace A's.
    const after = await userNames(page.request);
    expect(after.nin?.number).toBe(before.nin?.number);
    expect(after.given_name).toBe(before.given_name);
    expect(after.surname).toBe(before.surname);
  });
});

test.describe('Removing a verified identity', () => {
  test('identity-008 with a security key, removing the verified identity needs a step-up with the key', async ({ page, app, verifiedAccount, browserName }) => {
    test.skip(browserName !== 'chromium', 'virtual authenticator (CDP) only');
    test.setTimeout(3 * 60_000);
    await VirtualAuthenticator.attach(page);
    await app.start.openLogin();
    await app.login.loginToDashboard(verifiedAccount.email, verifiedAccount.password);
    await app.header.goTo('security');
    await app.security.addKey('identity-008');

    await app.header.goTo('identity');
    await app.identity.removeVerifiedNin.click();
    // A security check instead of the plain "remove?" dialog, then re-authentication with the key.
    await expect(app.identity.removeIdentityConfirm).toBeHidden();
    await app.security.securityConfirmAccept.click();
    await app.login.mfaSecurityKey.click();

    // Back on the identity page, and the identity is gone.
    await expect(page).toHaveURL(/\/identity/, { timeout: 30_000 });
    await expect(app.identity.verifyOptions).toBeVisible();
    await expect(app.identity.removeVerifiedNin).toHaveCount(0);
    expect((await userNames(page.request)).nin?.verified ?? false).toBe(false);
  });
});
