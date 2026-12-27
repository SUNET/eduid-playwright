import { expect, Page } from '@playwright/test';
import { config } from '../config';

/** The AuthnContextClassRef values the release-check "Autentisering" tab can ask for (the form's radio ids). */
export type AuthnContextChoice = 'none' | 'password' | 'refeds-sfa' | 'refeds-mfa';

/** The single-purpose test services of release-check, one per entity category (attribute release rules). */
export type EntityCategoryService = 'noec' | 'anonymous' | 'pseudonymous' | 'personalized' | 'cocov2-1' | 'cocov2-3' | 'esi';

/** Attribute name → values, as release-check lists them (one value per line in the table cell). */
export type Attributes = Record<string, string[]>;

/**
 * SWAMID's release check (https://release-check.qa.swamid.se): a real SAML service provider in the SWAMID QA
 * federation that shows what an identity provider sent it. Here it stands in for "a university service" that a
 * user logs in to with eduID, after choosing the organisation in SWAMID's discovery service (SeamlessAccess).
 *
 * The site follows the browser language; the suite runs in Swedish, so headings are matched in both languages.
 */
export class ReleaseCheckPage {
  get loginButton() { return this.page.getByRole('button', { name: /Logga in och visa attributen|Login and show attributes/ }); }
  /**
   * Discovery service: the search box of "Hitta din organisation". SeamlessAccess follows the browser language
   * (Swedish since December 2026); the organisation entries below stay "Select …" in both languages.
   */
  get organisationSearch() { return this.page.getByRole('textbox', { name: /Hitta din organisation|Find your institution/ }); }
  /** Discovery service: the organisation in the search results or in "Nyligen använda" (recently used). */
  get organisation() { return this.page.getByRole('listitem', { name: `Select ${config.swamidOrganisation}` }); }
  /** Discovery service: leaves "Nyligen använda" for the search. */
  get chooseAnotherOrganisation() { return this.page.getByRole('button', { name: /Välj en annan organisation|Choose another institution/ }); }
  get testAuthnContextButton() { return this.page.getByRole('button', { name: /Testa? authnContextClassRef/i }); }
  get testForceAuthnButton() { return this.page.getByRole('button', { name: /Testa? forceAuthN/i }); }

  constructor(private readonly page: Page) {}

  /** True once the browser is back on release-check's own result pages (the SAML response was accepted). */
  isOnService(): boolean {
    const url = new URL(this.page.url());
    const host = new URL(config.releaseCheckUrl).host;
    if (url.host === host) return url.pathname.startsWith('/result');
    // The entity-category services answer on their own host: "/?singleTest", or "/" for ESI.
    return url.host.endsWith(`.${host}`) && url.pathname === '/' && !url.search.includes('SAML');
  }

  /** The "Attribut" tab: log in and show everything the IdP releases to release-check's main entity. */
  async startAttributeLogin(): Promise<void> {
    await this.page.goto(`${config.releaseCheckUrl}/`);
    await this.loginButton.click();
  }

  /** The "Autentisering" tab, step 1: ask the IdP for a specific AuthnContextClassRef. */
  async startAuthnContextLogin(choice: AuthnContextChoice): Promise<void> {
    await this.page.goto(`${config.releaseCheckUrl}/?tab=acc`);
    await this.page.locator(`#${choice}`).check();
    await this.testAuthnContextButton.click();
  }

  /** Step 2: the same request with ForceAuthn, i.e. the IdP must authenticate the user again. */
  async startForceAuthnLogin(): Promise<void> {
    await this.testForceAuthnButton.click();
  }

  /** One of the entity-category test services, each a separate SAML service with its own attribute rules. */
  async startEntityCategoryLogin(service: EntityCategoryService): Promise<void> {
    const host = `https://${service}.${new URL(config.releaseCheckUrl).host}`;
    const target = service === 'esi' ? `${host}/` : `${host}/?singleTest`;
    // Redirects straight on to the discovery service, whose iframes can hold back "load"; chooseOrganisation() waits.
    await this.page.goto(`${host}/Shibboleth.sso/Login?target=${encodeURIComponent(target)}`, { waitUntil: 'commit' });
  }

  /**
   * Picks eduID in SWAMID's discovery service: from "recently used" if the browser remembers it, otherwise by search.
   * The search reacts to key events (typed slowly; it ignores fast input while it loads its entity list).
   */
  async chooseOrganisation(): Promise<void> {
    // The page goes through several states while it loads: the search box first, then "Nyligen använda" (recently
    // used) once the stored choices are read, and that list can stay empty for a while. Retry until eduID is listed.
    await expect(async () => {
      if (await this.organisation.isVisible()) return;
      if (await this.organisationSearch.isVisible()) {
        await this.organisationSearch.fill('');
        await this.organisationSearch.pressSequentially(config.swamidOrganisation, { delay: 80 });
      } else if (await this.chooseAnotherOrganisation.isVisible()) {
        await this.chooseAnotherOrganisation.click(); // an empty "recently used" list: go to the search
      }
      await expect(this.organisation).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 60_000, intervals: [1_000, 2_000, 5_000] });
    await this.organisation.click();
  }

  /** The two-column table that follows the heading (`Attribut | Värde` rows; one value per line). */
  async table(heading: RegExp): Promise<Attributes> {
    const table = this.page.locator('h3, h4').filter({ hasText: heading }).first().locator('xpath=following-sibling::table[1]');
    return table.evaluate((t) => {
      const result: Record<string, string[]> = {};
      for (const row of Array.from(t.querySelectorAll('tr'))) {
        const name = row.querySelector('th')?.textContent?.trim();
        const cell = row.querySelector('td') as HTMLElement | null;
        if (!name || !cell) continue; // the header row has two <th>
        result[name] = cell.innerText.split('\n').map((v) => v.trim()).filter(Boolean);
      }
      return result;
    });
  }

  /** Attributes the IdP released (main result page "Result för …", or "Mottagna attribut" on a single test). */
  releasedAttributes(): Promise<Attributes> {
    return this.table(/^(Result för|Result for|Mottagna attribut|Received attributes)/);
  }

  /** Authentication-Instant, AuthnContext-Class etc. of the SAML session (main result page). */
  sessionAttributes(): Promise<Attributes> {
    return this.table(/sessions-attribut|session attributes/i);
  }

  /** The "Autentisering" verdicts: "AuthnContextClassRef status", "ForceAuthn status", "AL2 status", … */
  authnTestResult(): Promise<Attributes> {
    return this.table(/^Test result/);
  }

  /** "Mottaget i Steg n": AuthnContext-Class and Authentication-Instant received in step 1 or 2. */
  async received(step: 1 | 2): Promise<Record<string, string>> {
    const items = await this.page.locator('.col').filter({ hasText: new RegExp(`(Mottaget i Steg|Received in Step) ${step}`) }).locator('li').allInnerTexts();
    return Object.fromEntries(items.map((item) => [item.slice(0, item.indexOf(':')).trim(), item.slice(item.indexOf(':') + 1).trim()]));
  }
}
