import { Page } from '@playwright/test';
import { test, expect } from '../src/fixtures';
import { LANGS, texts } from '../src/i18n';
import { config } from '../src/config';
import { codes } from '../src/helpers/codes';
import { enterSixDigitCode, fillStable, setLanguage } from '../src/helpers/ui';
import { App, freshBrowser } from '../src/fixtures';

async function startReset(page: Page, app: App, email: string): Promise<void> {
  await app.start.openLogin();
  await app.login.forgotPassword.click();
  await expect(app.resetPassword.emailInput).toBeVisible();
  await fillStable(app.resetPassword.emailInput, email);
  await app.resetPassword.sendEmail.click();
  await app.register.solveCaptcha();
}

test.describe('Reset password', () => {
  for (const lang of LANGS) {
    test(`reset-password-001 reset password start page texts (${lang})`, async ({ page, app }) => {
      const t = texts[lang];
      await app.start.openLogin();
      await app.login.forgotPassword.click();
      await setLanguage(page, lang);
      await expect(page).toHaveTitle(t.titles.resetPassword);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.resetPassword.enterEmailHeading);
      await expect(app.resetPassword.emailInput).toHaveAttribute('placeholder', t.register.emailPlaceholder);
      await expect(app.resetPassword.sendEmail).toHaveText(new RegExp(t.resetPassword.sendEmail, 'i'));
    });
  }

  test('reset-password-002 reset password without extra security, then log in with the new password @smoke', async ({ page, app, account }) => {
    await startReset(page, app, account.email);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.resetPassword.verifyEmailHeading);
    await expect(page.getByText(account.email)).toBeVisible();

    await enterSixDigitCode(page, await codes.resetPassword(page.context(), account.eppn!));
    // Accounts without verified identity or MFA go straight to the password step: no "extra security" step.
    const newPassword = await app.password.useSuggested();

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.resetPassword.completedHeading);
    await expect(page.locator('#user-email')).toHaveText(account.email);
    await expect(page.locator('#user-password')).toHaveText(newPassword);
    await app.resetPassword.finished.click();

    await app.login.login(account.email, account.password);
    await expect(page.getByText(texts.sv.login.wrongCredentials)).toBeVisible();
    await app.login.loginToDashboard(account.email, newPassword);
  });

  test('reset-password-003 a wrong reset code is rejected and does not reveal the password form', async ({ page, app, sharedAccount }) => {
    await startReset(page, app, sharedAccount.email);
    await enterSixDigitCode(page, '000000');
    await expect(page.getByText(texts.sv.errors.resetCodeFailed)).toBeVisible();
    await expect(app.password.suggestedRadio).toHaveCount(0);
  });

  test('reset-password-004 cancel on the reset page returns to login', async ({ page, app }) => {
    await app.start.openLogin();
    await app.login.forgotPassword.click();
    await app.resetPassword.cancel.click();
    await expect(page.locator('#login-form-button')).toBeVisible();
  });

  test('reset-password-005 an unknown email address gets a neutral message that does not confirm whether it is registered @security', async ({ page, app }) => {
    await startReset(page, app, `no-such-user-${Date.now()}@dev.eduid.sunet.se`);
    // OBS-02 (fixed): the page used to answer "Användaren hittades inte", which revealed which
    // addresses are registered. It now gives the same neutral message for an unknown address.
    await expect(page.getByText(texts.sv.resetPassword.resetNeutralMessage)).toBeVisible();
    // The old enumerating wording is gone.
    await expect(page.getByText('hittades inte')).toHaveCount(0);
  });

  test('reset-password-007 starting over within 5 minutes sends no new code, and the first code still works', async ({ page, app, account }) => {
    const heading = page.getByRole('heading', { level: 1 });
    await startReset(page, app, account.email);
    await expect(heading).toHaveText(texts.sv.resetPassword.verifyEmailHeading);
    const firstCode = await codes.resetPassword(page.context(), account.eppn!);

    // The page says: if the code has not arrived, cancel and start over. dev sends one e-mail per 5 minutes
    // (resetpw.email-throttled) and keeps the first code, which is valid for 2 hours.
    await page.locator('#response-code-abort-button').click();
    await app.start.openLogin();
    await app.login.forgotPassword.click();
    await fillStable(app.resetPassword.emailInput, account.email);
    await app.resetPassword.sendEmail.click();
    // No CAPTCHA this time: the session has already passed it.
    await expect(heading).toHaveText(texts.sv.resetPassword.verifyEmailHeading);
    expect(await codes.resetPassword(page.context(), account.eppn!)).toBe(firstCode);

    await enterSixDigitCode(page, firstCode);
    await app.password.useSuggested();
    await expect(heading).toHaveText(texts.sv.resetPassword.completedHeading);
  });
});

/** "Använd din kod" on the reset start page: the e-mailed code entered in a browser that did not start the reset. */
test.describe('Reset password: code entered in another browser', () => {
  for (const lang of LANGS) {
    test(`reset-password-008 the "enter code" page asks for the address with the code (${lang})`, async ({ page, app }) => {
      const t = texts[lang].resetPassword;
      await app.start.openLogin();
      await app.login.forgotPassword.click();
      await setLanguage(page, lang);
      await expect(app.resetPassword.enterCodeLink).toHaveText(t.enterCodeLink);
      await app.resetPassword.enterCodeLink.click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.enterCodeHeading);
      await expect(page.getByText(t.enterCodeLead)).toBeVisible();
      await expect(app.resetPassword.codeEmailInput).toBeVisible();
      // A full code and Enter without an address: the page says what is missing and sends nothing.
      let sent = false;
      page.on('request', (r) => { if (r.url().includes('/reset-password/verify-email')) sent = true; });
      for (let i = 0; i < 6; i++) await page.locator(`[id="v[${i}]"]`).fill(String(i + 1));
      await page.locator('[id="v[5]"]').press('Enter');
      await expect(app.resetPassword.codeEmailMissing).toHaveText(t.enterCodeMissingEmail);
      expect(sent).toBe(false);
    });
  }

  test('reset-password-009 a reset started in one browser can be finished in another with the address and the code', async ({ page, app, browser, account }) => {
    await startReset(page, app, account.email);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.resetPassword.verifyEmailHeading);
    const code = await codes.resetPassword(page.context(), account.eppn!);

    const other = await freshBrowser(browser);
    await other.app.start.openLogin();
    await other.app.login.forgotPassword.click();
    await other.app.resetPassword.enterCodeLink.click();
    await fillStable(other.app.resetPassword.codeEmailInput, account.email);
    await enterSixDigitCode(other.page, code);
    const newPassword = await other.app.password.useSuggested();
    await expect(other.page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.resetPassword.completedHeading);
    await expect(other.page.locator('#user-email')).toHaveText(account.email);
    await other.context.close();

    await app.start.openLogin();
    if (await app.login.notYou.isVisible()) await app.login.notYou.click();
    await app.login.loginToDashboard(account.email, newPassword);
  });

  test('reset-password-010 a code is only accepted with the address it was sent to @security', async ({ page, app, browser, account, sharedAccount }) => {
    await startReset(page, app, account.email);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.resetPassword.verifyEmailHeading);
    const code = await codes.resetPassword(page.context(), account.eppn!);

    const other = await freshBrowser(browser);
    await other.app.start.openLogin();
    await other.app.login.forgotPassword.click();
    await other.app.resetPassword.enterCodeLink.click();
    // Another registered address (sharedAccount has no reset in progress, so nothing is locked) and an unknown one.
    for (const wrongAddress of [sharedAccount.email, `nobody-${Date.now()}@example.com`]) {
      await fillStable(other.app.resetPassword.codeEmailInput, wrongAddress);
      await enterSixDigitCode(other.page, code);
      await expect(other.page.getByText(texts.sv.errors.resetCodeFailed)).toBeVisible();
      await expect(other.app.password.suggestedRadio).toHaveCount(0);
      await other.page.locator('#close-error').click();
    }
    // The code itself still works with its own address.
    await fillStable(other.app.resetPassword.codeEmailInput, account.email);
    await enterSixDigitCode(other.page, code);
    await expect(other.app.password.suggestedRadio.or(other.app.password.showForm).first()).toBeVisible();
    await other.context.close();
  });
});

test.describe('Test back-doors are closed without the magic cookie', () => {
  test.use({ magicCookie: false });

  test('reset-password-006 get-code endpoints do not hand out codes without the autotests cookie @security', async ({ request, sharedAccount }) => {
    // `request` is a fresh API context without the cookie.
    const urls = [
      config.resetPwCodeUrl + sharedAccount.eppn,
      config.signupCodeUrl + encodeURIComponent(sharedAccount.email),
      `${config.emailCodeUrl}?email=${encodeURIComponent(sharedAccount.email)}&eppn=${sharedAccount.eppn}`,
      config.letterCodeUrl,
    ];
    for (const url of urls) {
      const response = await request.get(url, { failOnStatusCode: false });
      const body = (await response.text()).trim();
      expect.soft(response.ok(), `${new URL(url).pathname} status ${response.status()}`).toBe(false);
      expect.soft(body, `${new URL(url).pathname} body`).not.toMatch(/^[0-9a-z]{6,10}$/i);
    }
  });
});
