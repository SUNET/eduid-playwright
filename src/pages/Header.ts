import { expect, Locator, Page, Request } from '@playwright/test';
import { currentLanguage, eitherLanguage } from '../helpers/ui';
import { Lang } from '../i18n';

export type Section = 'start' | 'identity' | 'security' | 'account';

/** Logged-in header: main menu (desktop layout) and logout. */
export class Header {
  get logoutButton() { return this.page.locator('#logout'); }
  get logo() { return this.page.locator('#header a.eduid-logo'); }
  get mobileMenuButton() { return this.page.locator('#header nav > button'); }

  constructor(private readonly page: Page) {}

  menuLink(section: Section) {
    return this.page.locator(`#header a.menu-item[href="/${section}"], #header a.menu[href="/${section}"]`).first();
  }

  /**
   * Navigates through the menu (not page.goto) so the SPA keeps its state,
   * and waits for the matching page title instead of a fixed sleep.
   */
  async goTo(section: Section): Promise<void> {
    const titles: Record<Section, RegExp> = {
      start: eitherLanguage((t) => t.titles.dashboard),
      identity: eitherLanguage((t) => t.titles.identity),
      security: eitherLanguage((t) => t.titles.security),
      account: eitherLanguage((t) => t.titles.account),
    };
    // The first time an account without a stored language opens the Account page, the page saves the
    // current language by itself (POST …/user/language, sent twice). Until then neither language radio
    // is checked, and each answer applies the saved language again, which undoes a language switch made
    // in between. So the page counts as open once a language is stored and no save is in flight.
    const tracksLanguageSave = section === 'account';
    const pending = new Set<Request>();
    let savedLanguage: Lang | undefined;
    const onRequest = (request: Request) => {
      if (request.method() !== 'POST' || !request.url().endsWith('/personal-data/user/language')) return;
      pending.add(request);
      savedLanguage = (request.postDataJSON() as { language: Lang }).language;
    };
    const onDone = (request: Request) => pending.delete(request);
    if (tracksLanguageSave) {
      this.page.on('request', onRequest);
      this.page.on('requestfinished', onDone);
      this.page.on('requestfailed', onDone);
    }
    try {
      await this.revealInMenu(this.menuLink(section));
      await this.menuLink(section).click();
      await expect(this.page).toHaveTitle(titles[section]);
      if (tracksLanguageSave) {
        const storedLanguage = this.page.locator('#Svenska:checked, #English:checked');
        await expect
          .poll(
            async () =>
              (await storedLanguage.count()) > 0 &&
              pending.size === 0 &&
              (savedLanguage === undefined || (await currentLanguage(this.page)) === savedLanguage),
            { message: 'the Account page has a stored language and no language save in flight' },
          )
          .toBe(true);
      }
    } finally {
      this.page.off('request', onRequest);
      this.page.off('requestfinished', onDone);
      this.page.off('requestfailed', onDone);
    }
  }

  /**
   * At phone width the items sit in a collapsible menu. Open it only when the item is hidden (the
   * button toggles), and tap again if a tap during a re-render was lost.
   */
  private async revealInMenu(item: Locator): Promise<void> {
    await expect(async () => {
      if (!(await item.isVisible()) && (await this.mobileMenuButton.isVisible())) {
        await this.mobileMenuButton.click();
      }
      await expect(item).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
  }

  async logout(): Promise<void> {
    await this.revealInMenu(this.logoutButton);
    await this.logoutButton.click();
    await expect(this.page.locator('#login-button')).toBeVisible();
  }
}
