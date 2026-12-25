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

  test('reset-password-003 a wrong reset code is rejected and does not reveal the password form', async ({ page, app, account }) => {
    // A started reset and a wrong code change the account's state, so not sharedAccount (reset-password-010 relies on it).
    await startReset(page, app, account.email);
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

  test('reset-password-011 a digit in the code boxes can be erased with Backspace and re-entered', async ({ page, app, account }) => {
    await startReset(page, app, account.email);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.resetPassword.verifyEmailHeading);
    const code = await codes.resetPassword(page.context(), account.eppn!);
    const box = (i: number) => page.locator(`[id="v[${i}]"]`);

    // Type the first five digits; the sixth box stays empty, so nothing is submitted yet.
    await box(0).focus();
    for (const digit of code.slice(0, 5)) await page.keyboard.type(digit);
    await expect(box(4)).toHaveValue(code[4]);

    // Backspace from the empty sixth box steps back to the fifth; a second Backspace erases it.
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await expect(box(4)).toHaveValue('');

    // Entering all six digits again completes the (correct) code and shows the password step.
    await enterSixDigitCode(page, code);
    await expect(app.password.suggestedRadio).toBeVisible();
  });

  test('reset-password-012 a code pasted into the first box fills all six and is accepted', async ({ page, app, browser, account, browserName }) => {
    // The six boxes read a pasted code from the first box. Driving the system clipboard is only reliable
    // in Chromium, which is also where JavaScript coverage is measured, so the paste path is checked there.
    test.skip(browserName !== 'chromium', 'driving the system clipboard (paste) is only reliable in Chromium');
    await startReset(page, app, account.email);
    const code = await codes.resetPassword(page.context(), account.eppn!);

    // The "enter code" page has an explicit "Fortsätt" button, so a pasted code (which does not auto-submit) can be sent.
    const other = await freshBrowser(browser);
    await other.context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await other.app.start.openLogin();
    await other.app.login.forgotPassword.click();
    await other.app.resetPassword.enterCodeLink.click();
    await fillStable(other.app.resetPassword.codeEmailInput, account.email);

    await other.page.evaluate((text) => navigator.clipboard.writeText(text), code);
    await other.page.locator('[id="v[0]"]').focus();
    await other.page.keyboard.press('ControlOrMeta+V');
    await expect(other.page.locator('[id="v[0]"]')).toHaveValue(code[0]);
    await expect(other.page.locator('[id="v[5]"]')).toHaveValue(code[5]);

    await other.app.resetPassword.codeContinue.click();
    await expect(other.app.password.suggestedRadio).toBeVisible();
    await other.context.close();
  });

  test('reset-password-013 a wrong CAPTCHA answer is rejected with a new image; the right answer leads to the code step', async ({ page, app, account }) => {
    await app.start.openLogin();
    await app.login.forgotPassword.click();
    await fillStable(app.resetPassword.emailInput, account.email);
    await app.resetPassword.sendEmail.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.resetPassword.captchaHeading);
    await expect(app.register.captchaImage).toHaveAttribute('src', /.+/);
    const first = await app.register.captchaImage.getAttribute('src');

    await app.register.solveCaptcha('000000');
    await expect(page.getByText(texts.sv.errors.captchaFailed)).toBeVisible();
    // Still on the CAPTCHA step, with a new challenge rather than the one that was just guessed.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.resetPassword.captchaHeading);
    await expect(app.register.captchaImage).not.toHaveAttribute('src', first!);

    await app.register.solveCaptcha();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.resetPassword.verifyEmailHeading);
    await expect(page.locator('[id="v[0]"]')).toBeVisible();
  });

  test('reset-password-014 cancel at the CAPTCHA returns to login', async ({ page, app, account }) => {
    await app.start.openLogin();
    await app.login.forgotPassword.click();
    await fillStable(app.resetPassword.emailInput, account.email);
    await app.resetPassword.sendEmail.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.resetPassword.captchaHeading);
    await app.register.captchaCancel.click();
    await expect(app.login.submit).toBeVisible();
  });
});

/** The login page passes an address that is already typed in on to reset password, which then only asks to confirm it. */
test.describe('Reset password from the login page with the address typed in', () => {
  for (const lang of LANGS) {
    test(`reset-password-015 the reset asks to confirm the typed address, and "Skicka e-post" continues to the CAPTCHA (${lang})`, async ({ page, app, account }) => {
      const t = texts[lang].resetPassword;
      await app.start.openLogin();
      await setLanguage(page, lang);
      await fillStable(app.login.username, account.email);
      await app.login.forgotPassword.click();

      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.confirmEmailHeading);
      await expect(page.getByRole('main')).toContainText(account.email);
      await expect(app.resetPassword.emailInput).toHaveCount(0); // nothing to type in
      await page.getByRole('main').getByRole('button', { name: new RegExp(t.sendEmail, 'i') }).click();

      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.captchaHeading);
      await app.register.solveCaptcha();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.verifyEmailHeading);
      await expect(page.getByRole('main')).toContainText(account.email);
    });
  }

  test('reset-password-016 "Tillbaka" on the confirm page returns to login, where the password still works', async ({ page, app, account }) => {
    await app.start.openLogin();
    await fillStable(app.login.username, account.email);
    await app.login.forgotPassword.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.resetPassword.confirmEmailHeading);
    await app.resetPassword.goBack.click();
    await expect(app.login.submit).toBeVisible();
    await app.login.loginToDashboard(account.email, account.password);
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
      // The code boxes can be cleared while the page initialises (like fillStable()): type until all six hold their digit.
      const boxes = [0, 1, 2, 3, 4, 5].map((i) => page.locator(`[id="v[${i}]"]`));
      await expect(async () => {
        for (const [i, box] of boxes.entries()) await box.fill(String(i + 1));
        for (const [i, box] of boxes.entries()) await expect(box).toHaveValue(String(i + 1), { timeout: 1_000 });
      }).toPass({ timeout: 15_000 });
      await boxes[5].press('Enter');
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
