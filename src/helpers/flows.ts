import { Browser, expect } from '@playwright/test';
import { App, freshBrowser } from '../fixtures';
import { texts } from '../i18n';
import { Account, Person } from './testdata';

/** "Log in with another device", device 1 without a remembered user: opens "Annan enhet". */
export async function startOtherDeviceAnonymous(app: App): Promise<void> {
  await app.start.openLogin();
  await app.login.setRememberMe(false);
  await app.login.otherDevice.click();
  await expect(app.otherDevice.qrUrl).toBeVisible();
}

/** Device 1 with a remembered user (logged in once with "remember me", then out): opens "Annan enhet". */
export async function startOtherDeviceRemembered(app: App, account: Account): Promise<void> {
  await app.start.openLogin();
  await app.login.setRememberMe(true);
  await app.login.loginToDashboard(account.email, account.password);
  await app.header.logout();
  await app.start.loginButton.click();
  await app.login.otherDevice.click();
  await expect(app.otherDevice.continue).toBeVisible();
}

/** Device 2: a separate browser that opens device 1's QR target. Close its `context` when done. */
export async function openOnDevice2(browser: Browser, device1: App) {
  const url = await device1.otherDevice.qrTarget();
  const device2 = await freshBrowser(browser);
  await device2.page.goto(url);
  await expect(device2.app.otherDevice.proceed).toBeVisible();
  return device2;
}

/** Dashboard and identity page show the person's national ID number as verified. */
export async function expectIdentityVerified(app: App, account: Person): Promise<void> {
  await app.header.goTo('start');
  await expect(app.dashboard.statusOverview).toContainText(texts.sv.dashboard.verifiedIdentity);
  await app.header.goTo('identity');
  await expect(app.identity.verifiedNin).toContainText(account.identityNumber.slice(0, 8) + '****');
  await expect(app.identity.verifyOptions).toHaveCount(0);
}

/** Dashboard and identity page offer verification; no verified national ID number. */
export async function expectIdentityNotVerified(app: App): Promise<void> {
  await app.header.goTo('start');
  await expect(app.dashboard.statusOverview).toContainText(texts.sv.dashboard.verifyIdentity);
  await expect(app.dashboard.statusOverview).not.toContainText(texts.sv.dashboard.verifiedIdentity);
  await app.header.goTo('identity');
  await expect(app.identity.verifyOptions).toBeVisible();
  await expect(app.identity.removeVerifiedNin).toHaveCount(0);
}
