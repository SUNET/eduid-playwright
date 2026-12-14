import { Page } from '@playwright/test';
import { test, expect, App, freshBrowserWithKey, verifyIdentityWithEidas } from '../src/fixtures';
import { config } from '../src/config';
import { texts } from '../src/i18n';
import { addNinCookie, codes } from '../src/helpers/codes';
import { Account, eidasPerson, randomPerson, uniqueEmail } from '../src/helpers/testdata';
import { VirtualAuthenticator } from '../src/helpers/webauthn';
import { chooseOtherAuthOption, enterSixDigitCode, errorNotification, fillStable } from '../src/helpers/ui';
import { Attributes, ReleaseCheckPage } from '../src/pages/ReleaseCheckPage';

/*
 * Logging in to a university service with eduID, the way eduID is used in practice: the service is a SAML service
 * provider in the SWAMID federation, the user picks the organisation in SWAMID's discovery service (SeamlessAccess),
 * eduID authenticates, and the service reads the SAML answer. SWAMID's release check (release-check.qa.swamid.se,
 * QA federation) plays the service; it lists what it received, so the tests can check the answer itself:
 * who the user is, the assurance level, whether MFA was done, and what personal data each kind of service gets.
 * "eduID staging" in the organisation list is dev.eduid.se.
 *
 * SeamlessAccess crashes in Playwright's default headless Chromium ("requestStorageAccess not allowed": the shell
 * build has no Storage Access API), so these tests run Chromium as the full browser (channel 'chromium').
 */
test.use({ channel: [async ({ browserName }, use) => use(browserName === 'chromium' ? 'chromium' : undefined), { scope: 'worker' }] });

const AL1 = 'http://www.swamid.se/policy/assurance/al1';
const AL2 = 'http://www.swamid.se/policy/assurance/al2';
const IAP_LOW = 'https://refeds.org/assurance/IAP/low';
const IAP_MEDIUM = 'https://refeds.org/assurance/IAP/medium';
const PASSWORD_CONTEXT = 'urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport';
const REFEDS_MFA = 'https://refeds.org/profile/mfa';
/** The name eduID shows for release-check's main service (from its SAML metadata, so the same in both languages). */
const SERVICE = 'SWAMID Entity Category Release Check';
/** Attributes that identify the person (name, address, ID numbers): never for anonymous or pseudonymous services. */
const PERSONAL = ['eduPersonPrincipalName', 'subject-id', 'mail', 'mailLocalAddress', 'displayName', 'cn', 'givenName', 'sn',
  'norEduPersonLegalName', 'norEduPersonNIN', 'personalIdentityNumber', 'schacDateOfBirth', 'eduPersonTargetedID'];
/** The Swedish personal identity number, under either of its attribute names. */
const NIN = ['norEduPersonNIN', 'personalIdentityNumber'];

type Step = 'password' | 'security key' | 'identity required' | 'MFA';

/** Thrown by loginThroughEduid() when eduID shows an "HTTP 500" banner instead of the next step. */
class ServerErrorDuringLogin extends Error {}

/**
 * Takes the browser from the discovery service through eduID back to the service, answering what eduID asks.
 * Returns the eduID steps in the order they were shown, so a test can check what was (not) asked.
 * `stopAt` ends the walk when that step is shown, without answering it.
 */
async function loginThroughEduid(page: Page, account: Account, options: { stopAt?: Step } = {}): Promise<Step[]> {
  const app = new App(page);
  const service = new ReleaseCheckPage(page);
  const mfaHeading = page.getByRole('heading', { level: 1, name: texts.sv.login.mfaHeading });
  const identityRequired = page.getByRole('heading', { level: 1, name: texts.sv.login.identityRequiredHeading });
  const steps: Step[] = [];

  const serverError = errorNotification(page).filter({ hasText: 'HTTP 500' });

  const current = async (): Promise<Step | 'service' | 'server error' | 'waiting'> => {
    if (service.isOnService()) return 'service';
    if (await serverError.isVisible()) return 'server error';
    if (await identityRequired.isVisible()) return 'identity required';
    if (await app.login.password.isVisible()) return 'password';
    if (await app.login.mfaSecurityKey.isVisible()) return (await mfaHeading.isVisible()) ? 'MFA' : 'security key';
    return 'waiting';
  };

  for (let i = 0; i < 6; i++) {
    let step = 'waiting' as Step | 'service' | 'server error' | 'waiting';
    // Logins and the hops through dashboard/idp can take more than 10 s on dev under load (OBS-11).
    await expect.poll(async () => (step = await current()), { timeout: 45_000, message: 'eduID shows a step or hands back to the service' }).not.toBe('waiting');
    if (step === 'server error') throw new ServerErrorDuringLogin(`HTTP 500 from eduID after the steps ${steps.join(' → ') || '(none)'}`);
    if (step === 'service' || step === 'waiting') return steps;
    steps.push(step);
    if (step === options.stopAt) return steps;
    switch (step) {
      case 'identity required':
        // The click hands back to release-check, whose result page never finishes loading in Firefox; the loop
        // below waits for the service instead of the click waiting for that load.
        await page.getByRole('button', { name: new RegExp(texts.sv.login.continueAnyway, 'i') }).click({ noWaitAfter: true });
        await expect(identityRequired).toBeHidden({ timeout: 30_000 });
        break;
      case 'password':
        await app.login.login(account.email, account.password);
        await expect(app.login.password).toBeHidden({ timeout: 30_000 });
        break;
      case 'security key':
      case 'MFA': {
        // The key button shows again for a moment after the click. Clicking it then sends a second mfa_auth, which
        // collides with idp/next (HTTP 500, DEF-09). Wait until eduID has accepted the key instead.
        const accepted = page.waitForResponse(
          async (response) => response.url().endsWith('/services/idp/mfa_auth') && (await response.json().catch(() => ({})))?.payload?.finished === true,
          { timeout: 30_000 },
        );
        accepted.catch(() => {}); // not awaited when the button only flashed (below)
        try {
          await app.login.mfaSecurityKey.click({ timeout: 5_000 });
        } catch (error) {
          // The flash came after the key had been accepted, and eduID has moved on: not a step of its own.
          if (await app.login.mfaSecurityKey.isVisible()) throw error;
          steps.pop();
          break;
        }
        await accepted;
        break;
      }
    }
  }
  throw new Error(`Not back at the service after the eduID steps ${steps.join(' → ')}`);
}

/** Logs in on eduID's own dashboard first, so the service login can use the existing eduID session (SSO). */
async function loginToEduid(app: App, account: Account): Promise<void> {
  await app.start.openLogin();
  account.eppn = await app.login.loginToDashboard(account.email, account.password);
}

const values = (attributes: Attributes, name: string) => attributes[name] ?? [];
/** The EPPN as a SAML attribute: scoped with eduID's domain. */
const scopedEppn = (account: Account) => `${account.eppn}@${config.host}`;

test.describe('Logging in to a university service through SWAMID', () => {
  test('swamid-001 a user without a verified identity chooses eduID in the SWAMID organisation list, logs in with a password and reaches the service as themselves @mobile', async ({ page, account }) => {
    const service = new ReleaseCheckPage(page);
    await service.startAttributeLogin();
    await service.chooseOrganisation();
    await expect(page).toHaveTitle(texts.sv.titles.login, { timeout: 30_000 });
    // release-check asks for a verified identity: eduID says so and lets the user continue anyway.
    expect(await loginThroughEduid(page, account)).toEqual(['password', 'identity required']);

    const released = await service.releasedAttributes();
    expect(values(released, 'eduPersonPrincipalName')).toEqual([scopedEppn(account)]);
    expect.soft(values(released, 'mail')).toEqual([account.email]);
    expect.soft(values(released, 'eduPersonAssurance'), 'a confirmed e-mail address only: AL1, low').toEqual(expect.arrayContaining([AL1, IAP_LOW]));
    expect.soft(values(released, 'eduPersonAssurance'), 'not AL2 without a verified identity').not.toEqual(expect.arrayContaining([AL2]));
    expect.soft(values(released, 'eduPersonAssurance')).not.toEqual(expect.arrayContaining([IAP_MEDIUM]));
    for (const name of NIN) expect.soft(released[name], `${name} without a verified identity`).toBeUndefined();

    const session = await service.sessionAttributes();
    expect.soft(values(session, 'Identity-Provider')).toEqual([config.idpEntityId]);
    expect.soft(values(session, 'AuthnContext-Class')).toEqual([PASSWORD_CONTEXT]);
  });

  test('swamid-002 a user with a verified identity reaches the service directly, with AL2 and the verified personal identity number', async ({ page, verifiedAccount }) => {
    const service = new ReleaseCheckPage(page);
    await service.startAttributeLogin();
    await service.chooseOrganisation();
    expect(await loginThroughEduid(page, verifiedAccount)).toEqual(['password']);

    const released = await service.releasedAttributes();
    expect.soft(values(released, 'eduPersonPrincipalName')).toEqual([scopedEppn(verifiedAccount)]);
    expect.soft(values(released, 'eduPersonAssurance')).toEqual(expect.arrayContaining([AL1, AL2, IAP_LOW, IAP_MEDIUM]));
    expect.soft(values(released, 'personalIdentityNumber')).toEqual([verifiedAccount.identityNumber]);
    expect.soft(values(released, 'norEduPersonNIN')).toEqual([verifiedAccount.identityNumber]);
  });

  test('swamid-003 a user already logged in to eduID reaches the service without typing the password again (single sign-on) @mobile', async ({ page, app, verifiedAccount }) => {
    await loginToEduid(app, verifiedAccount);
    const service = new ReleaseCheckPage(page);
    await service.startAttributeLogin();
    await service.chooseOrganisation();
    expect(await loginThroughEduid(page, verifiedAccount), 'no eduID step: the existing session is used').toEqual([]);
    expect(values(await service.releasedAttributes(), 'mail')).toEqual([verifiedAccount.email]);
  });

  test('swamid-004 a service that asks for MFA (REFEDS MFA) does not get a password-only login @security', async ({ page, app, verifiedAccount }) => {
    await loginToEduid(app, verifiedAccount);
    const service = new ReleaseCheckPage(page);
    await service.startAuthnContextLogin('refeds-mfa');
    await service.chooseOrganisation();
    // The password session is not enough: eduID asks for a second factor before it answers the service.
    expect(await loginThroughEduid(page, verifiedAccount, { stopAt: 'MFA' })).toEqual(['MFA']);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.login.mfaHeading);
    expect(service.isOnService()).toBe(false);
    await expect(page.getByRole('button', { name: new RegExp(texts.sv.login.continueAnyway, 'i') }), 'MFA cannot be skipped').toHaveCount(0);
  });

  test('swamid-006 ForceAuthn makes eduID ask for the password again, although the user has a session @security', async ({ page, verifiedAccount }) => {
    const service = new ReleaseCheckPage(page);
    await service.startAuthnContextLogin('password');
    await service.chooseOrganisation();
    expect(await loginThroughEduid(page, verifiedAccount)).toEqual(['password']);
    expect.soft(values(await service.authnTestResult(), 'AuthnContextClassRef status')).toEqual(['OK']);
    const first = await service.received(1);

    await service.startForceAuthnLogin();
    expect(await loginThroughEduid(page, verifiedAccount), 'ForceAuthn: the session alone is not enough').toEqual(['password']);
    const second = await service.received(2);
    expect.soft(Date.parse(second['Authentication-Instant'])).toBeGreaterThan(Date.parse(first['Authentication-Instant']));
    expect.soft(values(await service.authnTestResult(), 'ForceAuthn status')).toEqual(['OK']);
  });
});

test.describe('Logging in to a university service with a security key (Chromium)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'virtual authenticator needs Chromium');

  test('swamid-005 with a security key the service gets REFEDS MFA, and ForceAuthn asks for the key again @security', async ({ page, app, loggedInAccount }) => {
    await VirtualAuthenticator.attach(page);
    await app.header.goTo('security');
    await app.security.addKey('swamid');
    await app.header.logout();

    const service = new ReleaseCheckPage(page);
    await service.startAuthnContextLogin('refeds-mfa');
    await service.chooseOrganisation();
    const steps = await loginThroughEduid(page, loggedInAccount);
    expect(steps).toContain('security key');
    expect.soft(values(await service.authnTestResult(), 'AuthnContextClassRef status')).toEqual(['OK']);
    const first = await service.received(1);
    expect(first['AuthnContext-Class']).toBe(REFEDS_MFA);

    await service.startForceAuthnLogin();
    const again = await loginThroughEduid(page, loggedInAccount);
    expect(again.filter((s) => s === 'MFA' || s === 'security key'), 'the key is asked for again').not.toHaveLength(0);
    const second = await service.received(2);
    expect.soft(second['AuthnContext-Class']).toBe(REFEDS_MFA);
    expect.soft(Date.parse(second['Authentication-Instant'])).toBeGreaterThan(Date.parse(first['Authentication-Instant']));
    expect.soft(values(await service.authnTestResult(), 'ForceAuthn status')).toEqual(['OK']);
  });

  test('swamid-008 a security key without PIN or biometrics is not enough on its own for REFEDS MFA: the password is asked as well @security', async ({ page, app, loggedInAccount }) => {
    // A key that proves possession only (no user verification) is one factor. With the remembered user, eduID offers
    // the key first; the service may only get REFEDS MFA once the password has been given as well.
    await VirtualAuthenticator.attach(page, 'usb', false, true, false);
    await app.header.goTo('security');
    await app.security.addKey('no-uv');
    await app.header.logout();

    const service = new ReleaseCheckPage(page);
    await service.startAuthnContextLogin('refeds-mfa');
    await service.chooseOrganisation();
    const steps = await loginThroughEduid(page, loggedInAccount);
    expect(steps).toContain('password');
    expect(steps.some((s) => s === 'MFA' || s === 'security key')).toBe(true);
    expect((await service.received(1))['AuthnContext-Class']).toBe(REFEDS_MFA);
  });
});

test.describe('What each kind of service may learn about the user (entity categories)', () => {
  test('swamid-007 services get only the personal data their category allows; none outside SWAMID gets the personal identity number @security', async ({ page, verifiedAccount }) => {
    test.setTimeout(240_000);
    const service = new ReleaseCheckPage(page);
    // One full login first; the other services then use the eduID session (SSO).
    await service.startAttributeLogin();
    await service.chooseOrganisation();
    await loginThroughEduid(page, verifiedAccount);
    const eppn = values(await service.releasedAttributes(), 'eduPersonPrincipalName')[0];

    const releasedTo = async (name: Parameters<ReleaseCheckPage['startEntityCategoryLogin']>[0]) => {
      await service.startEntityCategoryLogin(name);
      await service.chooseOrganisation();
      await loginThroughEduid(page, verifiedAccount);
      return service.releasedAttributes();
    };

    // No entity category: the service gets nothing at all.
    expect.soft(Object.keys(await releasedTo('noec')), 'noec').toEqual([]);

    // Anonymous: nothing that identifies the person.
    const anonymous = await releasedTo('anonymous');
    for (const name of PERSONAL) expect.soft(anonymous[name], `anonymous: ${name}`).toBeUndefined();

    // Pseudonymous: a per-service pseudonym, but no name, address or ID number.
    const pseudonymous = await releasedTo('pseudonymous');
    for (const name of PERSONAL) expect.soft(pseudonymous[name], `pseudonymous: ${name}`).toBeUndefined();
    expect.soft(values(pseudonymous, 'pairwise-id'), 'pseudonymous: pairwise-id').toHaveLength(1);
    expect.soft(values(pseudonymous, 'pairwise-id')[0], 'the pseudonym is not the EPPN').not.toContain(eppn.split('@')[0]);

    // Personalized: who the user is, but not the personal identity number.
    const personalized = await releasedTo('personalized');
    expect.soft(values(personalized, 'subject-id'), 'personalized: subject-id').toEqual([eppn]);
    expect.soft(values(personalized, 'mail'), 'personalized: mail').toEqual([verifiedAccount.email]);
    for (const name of NIN) expect.soft(personalized[name], `personalized: ${name}`).toBeUndefined();

    // Code of Conduct, service outside SWAMID: it asks for the personal identity number but must not get it.
    const outside = await releasedTo('cocov2-3');
    expect.soft(values(outside, 'eduPersonPrincipalName'), 'CoCo outside SWAMID: EPPN').toEqual([eppn]);
    for (const name of NIN) expect.soft(outside[name], `CoCo outside SWAMID: ${name}`).toBeUndefined();
  });
});

test.describe('Starting at the service: create an account, reset the password', () => {
  test('swamid-009 a new user creates an eduID from the login page of the service and is taken back to the service as the new account @mobile', async ({ page, app }) => {
    const service = new ReleaseCheckPage(page);
    await service.startAttributeLogin();
    await service.chooseOrganisation();
    await expect(app.login.submit).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('main').getByText(SERVICE), 'the login page names the service').toBeVisible();
    await app.login.createAccount.click();

    const person = randomPerson();
    const email = uniqueEmail();
    await app.register.submitNameAndEmail(person, email);
    await app.register.solveCaptcha();
    await app.register.acceptTerms.click();
    await app.register.verifyEmailCode(email);
    const password = await app.password.useSuggested();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.register.completedHeading);
    await expect(app.register.finished, 'the completed page leads on to the service').toContainText(SERVICE);
    await app.register.finished.click();

    // The new account is logged in: no password is asked, only the notice that the service wants a verified identity.
    expect(await loginThroughEduid(page, { ...person, email, password })).toEqual(['identity required']);
    const released = await service.releasedAttributes();
    expect(values(released, 'mail')).toEqual([email]);
    expect.soft(values(released, 'eduPersonPrincipalName')).toHaveLength(1);
    expect.soft(values(released, 'eduPersonAssurance')).not.toEqual(expect.arrayContaining([AL2]));
  });

  test('swamid-010 a user who forgot the password resets it from the login page of the service and is taken back to the service [known defect DEF-24] @mobile', async ({ page, app, account }) => {
    test.fail(true, 'DEF-24: after a password reset started at a service, the login ends on the eduID dashboard instead of the service');
    const service = new ReleaseCheckPage(page);
    await service.startAttributeLogin();
    await service.chooseOrganisation();
    await expect(app.login.submit).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('main').getByText(SERVICE), 'the login page names the service').toBeVisible();
    await app.login.forgotPassword.click();

    await fillStable(app.resetPassword.emailInput, account.email);
    await app.resetPassword.sendEmail.click();
    await app.register.solveCaptcha();
    await enterSixDigitCode(page, await codes.resetPassword(page.context(), account.eppn!));
    const newPassword = await app.password.useSuggested();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.sv.resetPassword.completedHeading);
    await app.resetPassword.finished.click();

    // The login that follows still belongs to the service, as it did before the reset.
    await expect(app.login.password).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('main').getByText(SERVICE), 'the login page names the service').toBeVisible();
    expect(await loginThroughEduid(page, { ...account, password: newPassword })).toEqual(['password', 'identity required']);
    expect(values(await service.releasedAttributes(), 'mail')).toEqual([account.email]);
  });
});

test.describe('A service that asks for MFA: the other second factors', () => {
  test('swamid-011 a user with a verified Swedish identity and no key completes REFEDS MFA with Freja+ @security', async ({ page, verifiedAccount }) => {
    await addNinCookie(page.context(), verifiedAccount.identityNumber);
    const app = new App(page);
    const service = new ReleaseCheckPage(page);
    await service.startAuthnContextLogin('refeds-mfa');
    await service.chooseOrganisation();
    expect(await loginThroughEduid(page, verifiedAccount, { stopAt: 'MFA' })).toEqual(['password', 'MFA']);
    await chooseOtherAuthOption(page, 'Freja+');
    await app.refIdp.authenticateAs(verifiedAccount);

    expect(await loginThroughEduid(page, verifiedAccount), 'nothing more is asked').toEqual([]);
    const result = await service.authnTestResult();
    expect.soft(values(result, 'AuthnContextClassRef status')).toEqual(['OK']);
    expect.soft(values(result, 'AL2 status')).toEqual(['OK']);
    expect((await service.received(1))['AuthnContext-Class']).toBe(REFEDS_MFA);
  });

  test('swamid-012 a user with a verified eIDAS identity and no key completes REFEDS MFA with eIDAS @security', async ({ page, app, loggedInAccount }) => {
    const person = eidasPerson();
    await verifyIdentityWithEidas(page, person);
    await app.header.logout();

    const service = new ReleaseCheckPage(page);
    await service.startAuthnContextLogin('refeds-mfa');
    await service.chooseOrganisation();
    expect(await loginThroughEduid(page, loggedInAccount, { stopAt: 'MFA' })).toEqual(['password', 'MFA']);
    await chooseOtherAuthOption(page, 'eIDAS');
    await app.eidas.authenticateAs(person);

    expect(await loginThroughEduid(page, loggedInAccount), 'nothing more is asked').toEqual([]);
    expect.soft(values(await service.authnTestResult(), 'AuthnContextClassRef status')).toEqual(['OK']);
    expect((await service.received(1))['AuthnContext-Class']).toBe(REFEDS_MFA);
  });
});

test.describe('A service that asks for MFA: passkey (Chromium)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'virtual authenticator needs Chromium');

  test('swamid-013 a passkey alone, without username or password, gives the service REFEDS MFA @security', async ({ page, app, browser, loggedInAccount }) => {
    const passkey = await VirtualAuthenticator.attach(page, 'internal');
    await app.header.goTo('security');
    await app.security.addThisDevice.click();
    await app.security.addKey('swamid-passkey', { dialogAlreadyOpen: true });
    await app.header.logout();

    // Another computer with the same passkey, no remembered user. Without autofill support only the button logs in.
    const other = await freshBrowserWithKey(browser, passkey, 'internal');
    await other.page.addInitScript(() => {
      PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
    });
    const service = new ReleaseCheckPage(other.page);
    await service.startAuthnContextLogin('refeds-mfa');
    await service.chooseOrganisation();
    await other.app.login.passkey.click({ timeout: 30_000 });
    await expect(other.app.login.password).toBeHidden({ timeout: 30_000 });

    // The account has no verified identity, so the service's notice is the only step.
    expect(await loginThroughEduid(other.page, loggedInAccount)).toEqual(['identity required']);
    expect.soft(values(await service.authnTestResult(), 'AuthnContextClassRef status')).toEqual(['OK']);
    expect((await service.received(1))['AuthnContext-Class']).toBe(REFEDS_MFA);
    await other.context.close();
  });
});
