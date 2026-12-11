import { test, expect, verifyIdentityWithFreja } from '../src/fixtures';
import { config } from '../src/config';
import { LANGS, texts } from '../src/i18n';
import { addNinCookie, codes } from '../src/helpers/codes';
import { errorNotification, fillStable, setLanguage } from '../src/helpers/ui';

/** The personal-data service's view of the logged-in user. */
async function userNames(request: import('@playwright/test').APIRequestContext) {
  const cfg = (await (await request.get(`${config.baseUrl}/services/jsconfig/config`)).json()).payload;
  const p = (await (await request.get(`${cfg.personal_data_service_url}all-user-data`)).json()).payload;
  return { given_name: p.given_name as string, surname: p.surname as string, chosen_given_name: p.chosen_given_name as string | undefined };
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
});
