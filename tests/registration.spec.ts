import { Page } from '@playwright/test';
import { App, freshBrowser, test, expect } from '../src/fixtures';
import { config } from '../src/config';
import { LANGS, texts } from '../src/i18n';
import { addNinCookie, codes } from '../src/helpers/codes';
import { expectIdentityNotVerified, expectIdentityVerified } from '../src/helpers/flows';
import { eidasPerson, Person, randomPerson, uniqueEmail } from '../src/helpers/testdata';
import { enterSixDigitCode, errorNotification, setLanguage } from '../src/helpers/ui';

test.describe('Registration — page content', () => {
  for (const lang of LANGS) {
    test(`registration-001 registration method page texts, labels and placeholders (${lang}) @smoke`, async ({ page, app }) => {
      const t = texts[lang].register;
      await app.register.open();
      await setLanguage(page, lang);

      await expect(page).toHaveTitle(texts[lang].titles.register);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.heading);
      await expect(page.getByText(t.intro)).toBeVisible();
      await expect(page.getByText(t.withDigitalId, { exact: true })).toBeVisible();
      for (const [id, label] of [['bankid', 'BankID'], ['freja', 'Freja+'], ['eidas', 'eIDAS'], ['freja-eid', 'Freja eID']]) {
        await expect(page.locator(`#signup-${id}`)).toHaveText(new RegExp(`^${label.replace('+', '\\+')}$`, 'i'));
      }

      await expect(app.register.expandForm).toHaveText(new RegExp(t.showForm, 'i'));
      await app.register.showNameAndEmailForm();
      await expect(app.register.expandForm).toHaveText(new RegExp(t.hideForm, 'i'));
      await expect(app.register.givenName).toHaveAttribute('placeholder', t.givenNamePlaceholder);
      await expect(app.register.surname).toHaveAttribute('placeholder', t.surnamePlaceholder);
      await expect(app.register.email).toHaveAttribute('placeholder', t.emailPlaceholder);
      await expect(page.locator('#given_name-wrapper label')).toContainText(t.givenName);
      await expect(page.locator('#surname-wrapper label')).toContainText(t.surname);
      await expect(page.locator('#email-wrapper label')).toContainText(t.email);

      await expect(app.register.stepIndicator).toHaveCount(5);
      await expect(app.register.stepIndicator.first()).toHaveClass(/active/);
      await expect(app.register.stepIndicator.first()).toContainText(t.step1);
    });
  }

  test('registration-002 the form cannot be submitted with empty or invalid fields', async ({ page, app }) => {
    await app.register.open();
    await app.register.showNameAndEmailForm();
    await expect(app.register.submit).toBeDisabled();

    await app.register.fillNameAndEmail({ givenName: 'Test', surName: 'Person' }, 'not-an-email');
    await expect(app.register.submit).toBeDisabled();

    await app.register.givenName.fill('');
    await app.register.givenName.blur();
    await expect(page.getByText(texts.sv.register.emptyField).first()).toBeVisible();

    await app.register.fillNameAndEmail({ givenName: 'Test', surName: 'Person' }, uniqueEmail());
    await expect(app.register.submit).toBeEnabled();
  });
});

test.describe('Registration — full flows', () => {
  test('registration-003 register with suggested password, log in and see an unverified account on the dashboard @smoke', async ({ page, app }) => {
    const account = await app.register.registerWithEmail();
    await app.login.loginToDashboard(account.email, account.password);

    const t = texts.sv.dashboard;
    await expect(app.dashboard.welcomeHeading).toContainText(`${t.welcome}${account.givenName} ${account.surName}!`);
    await expect(app.dashboard.statusOverview).toContainText(t.confirmedAccount);
    await expect(app.dashboard.statusOverview).toContainText(t.verifyIdentity);
    await expect(app.dashboard.statusOverview).toContainText(t.enhanceSecurity);
    await expect(page.locator('#header')).toContainText(account.email);
  });

  test('registration-004 register with a custom password and log in with it', async ({ app }) => {
    const customPassword = `Pw-${Date.now()}-Strong!x9Q`;
    const account = await app.register.registerWithEmail({ customPassword });
    expect(account.password).toBe(customPassword);
    await app.login.loginToDashboard(account.email, customPassword);
  });

  test('registration-005 cancel at the terms of use goes back to the start of registration', async ({ page, app }) => {
    await app.register.open();
    await app.register.submitNameAndEmail(randomPerson(), uniqueEmail());
    await app.register.solveCaptcha();
    await expect(page.getByText(texts.sv.register.termsIntro)).toBeVisible();
    await app.register.cancelTerms.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.register.heading);
  });

  test('registration-006 cancel at email verification goes back to the registration method page', async ({ page, app }) => {
    await app.register.open();
    await app.register.submitNameAndEmail(randomPerson(), uniqueEmail());
    await app.register.solveCaptcha();
    await app.register.acceptTerms.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.register.verifyEmailHeading);
    await app.register.codeAbort.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.register.heading);
  });

  test('registration-016 after cancel at the e-mail code, the name and e-mail form can be filled in again [known defect DEF-20]', async ({ page, app }) => {
    // A user who notices a typo in the address cancels and starts over. The signup state on the server is
    // clean again (already_signed_up false, no e-mail), but the form opens without its fields.
    test.fail(true, 'DEF-20: after cancel at the code step, "Visa formulär" shows no name/e-mail fields');
    await app.register.open();
    await app.register.submitNameAndEmail(randomPerson(), uniqueEmail());
    await app.register.solveCaptcha();
    await app.register.acceptTerms.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.register.verifyEmailHeading);
    await app.register.codeAbort.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.register.heading);
    await app.register.showNameAndEmailForm();
    await expect(app.register.email).toBeEditable();
  });

  test('registration-007 an incorrect email code is rejected and the correct one then works', async ({ page, app }) => {
    const email = uniqueEmail();
    await app.register.open();
    await app.register.submitNameAndEmail(randomPerson(), email);
    await app.register.solveCaptcha();
    await app.register.acceptTerms.click();

    const t = texts.sv.register;
    await expect(page.getByText(`${t.verifyEmailText} ${email}`)).toBeVisible();
    const correct = await codes.signup(page.context(), email);
    const wrong = correct === '987654' ? '123123' : '987654';
    await enterSixDigitCode(page, wrong);
    await expect(page.getByText(t.emailVerificationFailed)).toBeVisible();

    await enterSixDigitCode(page, correct);
    await expect(app.register.password.suggestedRadio.or(app.register.password.showForm).first()).toBeVisible();
  });

  test('registration-008 registering an already registered email address is refused', async ({ page, app, sharedAccount }) => {
    await app.register.open();
    await app.register.submitNameAndEmail(randomPerson(), sharedAccount.email);
    await app.register.solveCaptcha();
    await app.register.acceptTerms.click();
    await expect(page.getByText(texts.sv.register.alreadyRegistered)).toBeVisible();
  });

  test('registration-009 two accounts can be registered after each other in the same browser session [known defect DEF-03]', async ({ app }) => {
    // After a completed registration, the next "Show form" click never renders the name/email fields.
    test.fail(true, 'DEF-03: registration form does not render for a second registration in the same session');
    test.setTimeout(60_000);
    await app.register.registerWithEmail();
    await app.register.open();
    await app.register.showNameAndEmailForm();
  });

  test('registration-010 a second account can be registered in the same session after a page reload', async ({ page, app }) => {
    const first = await app.register.registerWithEmail();
    await app.register.open();
    // Reload only once the register page has rendered: an early reload (seen in Firefox) leaves the broken DEF-03 state.
    await expect(app.register.expandForm).toBeVisible();
    await page.reload();
    await expect(app.register.expandForm).toBeVisible();
    const second = await app.register.registerWithEmail();
    expect(second.email).not.toBe(first.email);
    await app.login.loginToDashboard(second.email, second.password);
  });

  test('registration-011 a wrong CAPTCHA answer is rejected', async ({ page, app }) => {
    await app.register.open();
    await app.register.submitNameAndEmail(randomPerson(), uniqueEmail());
    await app.register.solveCaptcha('000000');
    await expect(page.getByText(texts.sv.errors.captchaFailed)).toBeVisible();
    await expect(app.register.acceptTerms).toHaveCount(0);
  });

  test('registration-012 HTML in the name is shown as text, not rendered @security', async ({ page, app }) => {
    const givenName = '<b>Bold</b><img src=x onerror="window.__xss=1">';
    const account = await app.register.registerWithEmail({ person: { ...randomPerson(), givenName } });
    await app.login.loginToDashboard(account.email, account.password);
    await expect(app.dashboard.welcomeHeading).toContainText(givenName);
    await expect(app.dashboard.welcomeHeading.locator('b, img')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  });

  test('registration-020 a reload at the e-mail code step stays on that step, and the code still works', async ({ page, app }) => {
    // Before the terms are accepted nothing is stored on the server, so a reload there starts over (by design);
    // from the code step on, the registration is resumed from the server's state.
    const email = uniqueEmail();
    await app.register.open();
    await app.register.submitNameAndEmail(randomPerson(), email);
    await app.register.solveCaptcha();
    await app.register.acceptTerms.click();
    await expect(page.locator('[id="v[0]"]')).toBeVisible();
    const code = await codes.signup(page.context(), email);

    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.register.verifyEmailHeading);
    await expect(page.getByRole('main')).toContainText(email);
    expect(await codes.signup(page.context(), email), 'the reload sends no new code').toBe(code);

    await enterSixDigitCode(page, code);
    const password = await app.register.password.useSuggested();
    await expect(app.register.finished).toBeVisible();
    await app.register.finished.click();
    await app.login.loginToDashboard(email, password);
  });

  test('registration-021 a reload on the completed page starts a new registration; the new account works', async ({ page, app }) => {
    const { email } = await app.register.startEmailRegistration();
    const password = await app.register.password.useSuggested();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.register.completedHeading);

    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.register.heading);
    await expect(app.register.withFreja).toBeVisible();

    await app.start.openLogin();
    await app.login.loginToDashboard(email, password);
  });
});

test.describe('Registration — without the magic cookie', () => {
  test.use({ magicCookie: false });

  test('registration-013 the test CAPTCHA backdoor is closed when the autotests cookie is absent @security', async ({ page, app }) => {
    await app.register.open();
    await app.register.submitNameAndEmail(randomPerson(), uniqueEmail());
    await app.register.solveCaptcha();
    await expect(errorNotification(page)).toBeVisible();
    await expect(app.register.acceptTerms).toHaveCount(0);
  });
});

test.describe('Registration — code expiry and a new code', () => {
  /** Name + e-mail → CAPTCHA → terms. Ends on the code step, with the code sent. */
  async function toCodeStep(page: Page, app: App, email: string): Promise<void> {
    await app.register.submitNameAndEmail(randomPerson(), email);
    await app.register.solveCaptcha();
    await app.register.acceptTerms.click();
    await expect(page.locator('[id="v[0]"]')).toBeVisible();
  }

  for (const lang of LANGS) {
    test(`registration-014 after 10 minutes the code boxes give way to "send me a new code" (${lang}, fake clock)`, async ({ page, app }) => {
      const t = texts[lang].register;
      const email = uniqueEmail();
      await page.clock.install();
      await app.register.open();
      await setLanguage(page, lang);
      await toCodeStep(page, app, email);

      // dev: the code is valid for 600 s (expires_time_max in the signup state). The page counts down by itself.
      await page.clock.fastForward('10:05');
      await expect(page.getByRole('main')).toContainText(t.codeNoLongerValid.replace('{email}', email));
      await expect(page.getByRole('main')).toContainText(t.codeExpiredHint);
      await expect(app.register.sendNewCode).toHaveText(new RegExp(t.sendNewCode, 'i'));
      await expect(page.locator('[id="v[0]"]')).toHaveCount(0);
      // What "send me a new code" does needs the server to have expired the code too: see registration-015.
    });
  }

  test('registration-015 after 10 real minutes "send me a new code" sends a new code; the old one is refused @slow', async ({ page, app }) => {
    test.setTimeout(15 * 60_000);
    const t = texts.sv.register;
    const email = uniqueEmail();
    await app.register.open();
    await toCodeStep(page, app, email);
    const oldCode = await codes.signup(page.context(), email);

    // A deliberate real-time wait, like other-device-015: the server's expiry (10 min) and resend limit (5 min)
    // cannot be moved with a fake clock. The page's own countdown shows when the 10 minutes are up.
    await expect(app.register.sendNewCode).toBeVisible({ timeout: 11 * 60_000 });
    // OBS-29: the button can appear a fraction of a second before the server's expiry; a click then sends no code,
    // and the page soon offers the button again. Click again in that case (as a user would) until a new code exists.
    let newCode = oldCode;
    await expect(async () => {
      if (await app.register.sendNewCode.isVisible()) await app.register.sendNewCode.click();
      newCode = await codes.signup(page.context(), email);
      expect(newCode, 'a new code is issued').not.toBe(oldCode);
    }).toPass({ timeout: 60_000, intervals: [3_000, 5_000] });
    await expect(page.locator('[id="v[0]"]')).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(t.codeExpiredHint);

    await enterSixDigitCode(page, oldCode);
    await expect(page.getByText(t.emailVerificationFailed)).toBeVisible();
    await enterSixDigitCode(page, newCode);
    await expect(app.register.password.suggestedRadio.or(app.register.password.showForm).first()).toBeVisible();
  });
});

/** The names stored on the logged-in account (personal-data service). */
async function storedNames(page: Page): Promise<{ given_name: string; surname: string }> {
  const p = (await (await page.request.get(`${config.baseUrl}/services/jsconfig/config`)).json()).payload;
  const data = (await (await page.request.get(`${p.personal_data_service_url}all-user-data`)).json()).payload;
  return { given_name: data.given_name, surname: data.surname };
}

/** Registration page → Freja+ → the reference IdP as `person`. Ends back on the registration page. */
async function registerWithFreja(page: Page, app: App, person: Person): Promise<void> {
  await addNinCookie(page.context(), person.identityNumber);
  await app.register.open();
  await app.register.withFreja.click();
  await app.refIdp.authenticateAs(person);
}

test.describe('Registration with a digital ID', () => {
  // Freja+ goes through the Sweden Connect reference IdP and eIDAS through test country XA, as in identity
  // verification. Registering with an identity needs no CAPTCHA; the names come from the identity.

  test('registration-017 register with a Freja+ identity that another account holds: the identity moves to the new account', async ({ page, app, browser, verifiedAccount }) => {
    await registerWithFreja(page, app, verifiedAccount);
    const t = texts.sv.register;
    await expect(app.register.collisionDialog).toBeVisible({ timeout: 20_000 });
    await expect(app.register.collisionDialog).toContainText(t.identityCollisionHeading);
    await expect(app.register.collisionDialog).toContainText(t.identityCollisionMoves);
    await expect(app.register.collisionAccept).toHaveText(new RegExp(t.identityCollisionAccept, 'i'));
    await app.register.collisionAccept.click();

    await expect(page.getByText(t.identityVerified, { exact: true })).toBeVisible();
    // The names come from the identity and cannot be changed here.
    await expect(app.register.givenName).toHaveValue(verifiedAccount.givenName);
    await expect(app.register.surname).toHaveValue(verifiedAccount.surName);
    await expect(app.register.givenName).not.toBeEditable();
    await expect(app.register.surname).not.toBeEditable();
    await expect(app.register.captchaInput).toHaveCount(0);
    const email = uniqueEmail('idreg');
    const password = await app.register.finishIdentityRegistration(email);

    await app.login.loginToDashboard(email, password);
    await expectIdentityVerified(app, verifiedAccount);
    expect(await storedNames(page)).toEqual({ given_name: verifiedAccount.givenName, surname: verifiedAccount.surName });

    // The account that held the identity no longer has it.
    const old = await freshBrowser(browser);
    await old.app.start.openLogin();
    await old.app.login.loginToDashboard(verifiedAccount.email, verifiedAccount.password);
    await expectIdentityNotVerified(old.app);
    await old.context.close();
  });

  test('registration-018 closing the "identity already registered" dialog keeps the identity on its account (en)', async ({ browser, verifiedAccount }) => {
    // An English browser: the dialog blocks the footer's language switch, and the IdP round trip loses a
    // language chosen before it.
    const { page, app, context } = await freshBrowser(browser, { locale: 'en-GB' });
    await registerWithFreja(page, app, verifiedAccount);
    const t = texts.en.register;
    await expect(app.register.collisionDialog).toBeVisible({ timeout: 20_000 });
    await expect(app.register.collisionDialog).toContainText(t.identityCollisionHeading);
    await expect(app.register.collisionDialog).toContainText(t.identityCollisionMoves);
    await expect(app.register.collisionAccept).toHaveText(new RegExp(t.identityCollisionAccept, 'i'));
    await app.register.collisionClose.click();
    await expect(app.register.collisionDialog).toBeHidden();
    await expect(app.register.withFreja).toBeVisible();
    await expect(page.getByText(t.identityVerified, { exact: true })).toHaveCount(0);
    await context.close();

    const owner = await freshBrowser(browser);
    await owner.app.start.openLogin();
    await owner.app.login.loginToDashboard(verifiedAccount.email, verifiedAccount.password);
    await expectIdentityVerified(owner.app, verifiedAccount);
    await owner.context.close();
  });

  test('registration-019 register with eIDAS: the account starts with a verified eIDAS identity', async ({ page, app }) => {
    const person = eidasPerson();
    await app.register.open();
    await app.register.withEidas.click();
    await app.eidas.authenticateAs(person);
    // The worker's XA person is on the account of an earlier eIDAS test, if any: then it moves here (see registration-017).
    await expect(app.register.collisionAccept.or(app.register.email)).toBeVisible({ timeout: 20_000 });
    if (await app.register.collisionAccept.isVisible()) await app.register.collisionAccept.click();
    await expect(page.getByText(texts.sv.register.identityVerified, { exact: true })).toBeVisible();
    await expect(app.register.givenName).toHaveValue(person.givenName);
    await expect(app.register.surname).toHaveValue(person.surName);
    const email = uniqueEmail('eidasreg');
    const password = await app.register.finishIdentityRegistration(email);

    await app.login.loginToDashboard(email, password);
    await expect(app.dashboard.statusOverview).toContainText(texts.sv.dashboard.verifiedIdentity);
    await app.header.goTo('identity');
    await expect(app.identity.removeVerifiedEidas).toBeVisible();
    expect(await storedNames(page)).toEqual({ given_name: person.givenName, surname: person.surName });
  });
});
