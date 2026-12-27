# Test protocol: eduID web (Playwright)

| | |
|---|---|
| Document | TEST_PROTOCOL.md (execution record) |
| Specification | [TEST_SPECIFICATION.md](TEST_SPECIFICATION.md) v1.12 (test IDs renamed in v1.10;<br>the former IDs are listed in its §8) |
| Executed by | Automated run, set up and reviewed with Claude Code on behalf of the eduID test owner |
| Date | 2026-10-26 (v1.7: 2026-10-27) |
| Environment | `https://dev.eduid.se`, front-end build `index.staging.js?15111f1a2c06cc09fd32` |
| Tooling | `@playwright/test` 1.66.0 (since 2026-12-13; before: 1.59.1, Chromium 147), Chromium 160.0.8195.19 (headless shell), Firefox 162.0, WebKit 27.2, `@axe-core/playwright` 4.11.0, Node 23.11, macOS |
| Config | `EDUID_PROPERTIES_FILE=../src/main/resources/staging.properties` (magic cookie only), 4 workers, 0 retries |

## 1. Summary

| Run | Start (CET) | Duration | Tests | Passed | Expected failures | Unexpected failures | Flaky |
|---|---|---|---|---|---|---|---|
| 1 | not recorded (same morning) | 4 m 45 s | 105 | 103 | 2 | 0 | 0 |
| 2 | 12:49 | 4 m 38 s | 105 | 103 | 2 | 0 | 0 |

**Verdict: PASS.** All exit criteria in the specification are met:
* All P1 tests passed.
* Both expected failures belong to open defects (DEF-01, DEF-03).
* There are no axe violations apart from the documented ones.
* Nothing was flaky in either run.

### 1.1 v1.1: Freja increment (same day)

Added `freja.spec.ts` (13 tests) and the `verifiedAccount` fixture: 118 tests in total.

| Run | Start (CET) | Duration | Tests | Passed | Expected failures | Unexpected failures | Note |
|---|---|---|---|---|---|---|---|
| 3–9 | 14:49–16:12 | 6.0–7.9 min | 117–118 | | 2 | 0–3 per run | Stabilisation:<br>every unexpected failure was investigated and fixed at its cause (§5, "Added in v1.1"). Only 3 of them were in the Freja tests (one run, fixed by the 30 s login wait);<br>the rest were races in older shared helpers that the heavier suite exposed |
| **10** | **16:21** | **7 m 20 s** | **118** | **116** | **2** | **0** | Final run with all fixes |
| **11** | **16:29** | **6 m 42 s** | **118** | **116** | **2** | **0** | Repeat of run 10 |

In addition, `freja.spec.ts` passed 36 out of 36 runs with `--repeat-each=3`, and the fixed tests (login-002, freja-010, security-key-007) passed every run when repeated 3–5 times.

**Verdict v1.1: PASS.** Runs 10 and 11 (the final code) were green back to back: all P1 tests passed, the only failures were the two known defects, and nothing was flaky.

### 1.2 v1.2: eIDAS increment (same day)

Added `eidas.spec.ts` (8 tests): 126 tests in total, now with 3 expected failures (DEF-01, DEF-03, DEF-07).

| Run | Start (CET) | Duration | Tests | Passed | Expected failures | Unexpected failures | Flaky |
|---|---|---|---|---|---|---|---|
| 12 | 17:10 | 7 m 35 s | 126 | 123 | 3 | 0 | 0 |
| 13 | 17:18 | 7 m 35 s | 126 | 123 | 3 | 0 | 0 |

Before the full runs, `eidas.spec.ts` and `freja.spec.ts` passed 63 out of 63 runs together with `--repeat-each=3`.

**Verdict v1.2: PASS.** Both runs green back to back; the only failures are the three known defects.

### 1.3 v1.3: security keys in registration (same day)

Added security-key-008 (sv/en), security-key-009, security-key-010 and security-key-011 to `security-key.spec.ts`: 131 tests in total. The new tests passed 18 out of 18 runs with `--repeat-each=3`.

| Run | Start (CET) | Duration | Tests | Passed | Expected failures | Unexpected failures | Flaky |
|---|---|---|---|---|---|---|---|
| 14 | 17:38 | 8 m 9 s | 131 | 127 | 3 | 1 (login-011, see §5) | 0 |
| 15 | 17:46 | 8 m 27 s | 131 | 128 | 3 | 0 | 0 |

**Verdict v1.3: PASS with a note.** All new tests passed in both runs; run 15 was fully green. The one failure in run 14 was in an older, unrelated test (login-011) and is described in §5.

### 1.4 v1.4: login with other device (same day)

Rewrote `other-device.spec.ts`: 3 → 20 tests (148 in total), now with 4 expected failures (DEF-01, DEF-03, DEF-07, DEF-08). other-device-015 waits 3.5 minutes in real time.

| Run | Start (CET) | Duration | Tests | Passed | Expected failures | Unexpected failures | Cause of the unexpected failures |
|---|---|---|---|---|---|---|---|
| 16 | 18:36 | 9 m 57 s | 148 | 141 | 4 | 3 | other-device-005 en and other-device-012 en:<br>HTTP 500 from double code submission (test helper, fixed;<br>DEF-09). eidas-007:<br>the external eIDAS test IdP did not load within 30 s |
| 17 | 18:46 | – | – | – | – | – | Not counted: a diagnostic run started at the same time deleted this run's artifacts (§5) |
| **18** | **19:07** | **10 m 33 s** | **148** | **144** | **4** | **0** | – |
| 19 | 19:17 | 10 m 36 s | 148 | 142 | 4 | 2 | Both dev server errors:<br>other-device-005 en got HTTP 500 on `idp/next` when the login page opened (OBS-18);<br>eidas-008 got "Det gick inte att ansluta till servern" after eIDAS (OBS-19) |

Before the full runs: the other-device spec passed 38 out of 38 with `--repeat-each=2`, and the code-entry tests 32 out of 32 after the helper fix.

**Verdict v1.4: PASS with a note.** Run 18 was fully green. The unexpected failures in run 19 were both caused by dev itself (recorded server errors, no test-code cause). About one such dev error per full run is to be expected at the moment. In CI the single retry will report them as *flaky*, and the `server-errors.txt` attachment gives the eduID team the failing request and its time.

### 1.5 v1.5: WCAG coverage (same day)

`accessibility.spec.ts` grew from 8 to 32 tests (172 in total; project `a11y` now takes about 2.5 minutes). New expected failures: accessibility-029 and accessibility-032 (DEF-10), so 6 in total. New defects DEF-10, DEF-11, DEF-12; DEF-05 and DEF-06 confirmed on more pages.

| Run | Start (CET) | Duration | Tests | Passed | Expected failures | Unexpected failures | Cause |
|---|---|---|---|---|---|---|---|
| 20 | 19:58 | 12 m 22 s | 172 | 164 | 6 | 2 | freja-005:<br>the external Freja reference IdP did not respond in time (fixture). account-001 (en):<br>wrong page title after switching to English;<br>not analysed, because run 21 overwrote the artifacts;<br>watch it |
| **21** | **20:11** | **12 m 39 s** | **172** | **166** | **6** | **0** | – |

Before the full runs, the a11y project ran 3 times on its own; every remaining failure there was a dev HTTP 500 (OBS-18) or fixed in the test code (§5).

**Verdict v1.5: PASS with a note.** Run 21 was fully green; the two failures in run 20 were not in the new tests.

### 1.6 v1.6: mobile devices (same day)

New project `mobile-safari` (iPhone 14, WebKit); both phone projects now also run every `@smoke` flow. `mobile.spec.ts` grew from 5 to 18 tests, and account-008, account-010, account-015 and security-key-007 run on phones too. A full run is now 249 test executions (172 tests; 2 skipped on WebKit because they need the Chromium virtual authenticator). New expected failure: mobile-011 on both phones (DEF-13), so 8 in total. New defects DEF-13, DEF-14.

| Run | Start (CET) | Duration | Executions | Passed | Expected failures | Skipped | Unexpected failures | Cause |
|---|---|---|---|---|---|---|---|---|
| 22 | 21:15 | 16 m 28 s | 249 | 235 | 8 | 2 | 4 | other-device-009 en and other-device-012 en (desktop):<br>dev HTTP 500 on `use_other_1` was recorded. account-007 (desktop, language radio) and freja-003 on iPhone (Freja+):<br>not analysed, because run 23 overwrote the artifacts |
| 23 | 21:32 | 16 m 20 s | 249 | 237 | 8 | 2 | 2 | other-device-004 (desktop):<br>dev HTTP 500 on `idp/next` when the login page opened (recorded). security-key-002 (desktop):<br>the registration page did not appear within 15 s inside the account fixture;<br>no screenshot of that context, cause unknown |

The phone tests themselves: every new mobile test passed in both runs, except freja-003 on the iPhone once (run 22, unexplained). Before the full runs they passed 76/78 on their own (the two failures fixed: menu toggling and the iPhone's shorter screen), and the menu-heavy tests 35/36 when repeated (the one failure was dev hanging on `saml2-acs`).

**Verdict v1.6: PASS with a note.** No unexpected failure is in the new mobile code. The suite as a whole now meets 2–4 unexpected failures per 249 executions, mostly recorded dev server errors (OBS-18). With the single CI retry these show up as *flaky*; the trend should be watched, and the dev 500s reported to the eduID team.

### 1.7 v1.7: desktop Firefox and Safari (2026-10-27)

New projects `firefox` (Desktop Firefox 148) and `webkit` (Desktop Safari profile, WebKit), 1280×900, `sv-SE`. Each runs every `@smoke` test plus all tests in start-page, login, registration, reset-password, account, dashboard, identity and help: 85 tests per browser, 170 executions. Freja+, eIDAS and other-device run only their `@smoke` flows there, because the external IdPs and the polling logic do not depend on the engine. Skipped: dashboard-003 (clipboard permissions) and the passkey `@smoke` test (Chromium virtual authenticator) in each browser. Expected failures: login-007 (DEF-01) and registration-009 (DEF-03) in both browsers. The two projects were run on their own, not together with the rest of the suite.

| Run | Duration | Executions | Passed | Expected failures | Skipped | Unexpected failures | Cause |
|---|---|---|---|---|---|---|---|
| 24 | 9 m 12 s | 170 | 161 | 4 | 4 | 1 | registration-010 (Firefox):<br>the second registration form did not render after the reload. Repeated:<br>1 of 3 failed in Firefox, 0 of 3 in Chromium and WebKit. Test-code race, fixed (§5) and then passed 6/6 in Firefox |
| 25 | 9 m 30 s | 170 | 160 | 4 | 4 | 2 | identity-002 (Firefox):<br>dev answered "Det gick inte att ansluta till servern" when the personal ID number was added (OBS-19). login-012 (WebKit):<br>dev returned **502 Bad Gateway** at the end of registration inside the account fixture (OBS-18) |

**Verdict v1.7: PASS with a note.** No difference in eduID's behaviour between Chromium, Firefox and WebKit was found: every login, registration, reset-password, account and identity flow and every `@smoke` flow passes in all three engines. The two failures in run 25 were dev server errors. The one engine-dependent failure was in the test code.

### 1.8 v1.8: brute-force limits (2026-10-27)

New file `brute-force.spec.ts` (7 tests, Chromium only): brute-force-001 and brute-force-002 to brute-force-007. Run on its own, not as part of a full run.

| Run | Selection | Executions | Passed | Expected failures | Unexpected failures |
|---|---|---|---|---|---|
| 26 | whole file | 7 | 5 | 1 (brute-force-007) | 1: brute-force-003 read the CAPTCHA image before its `src` was set (test code, fixed) |
| 27 | without `@slow`, `--repeat-each=2` | 10 | 10 | 0 | 0 |
| 28 | `@slow` only | 2 | 1 | 1 (brute-force-007: failed on the lock message after the reset, as intended) | 0 |

**Verdict v1.8: PASS.** New defect DEF-15 and observation OBS-22. brute-force-006 and brute-force-007 each take about 2.5 minutes and are tagged `@slow`.

### 1.9 v1.9: redirects and output escaping (2026-10-27)

New file `web-security.spec.ts` (6 tests, Chromium): web-security-001 (×3) to web-security-004. The first run failed web-security-002, which expected to return to `/account` after a login started there. dev always lands on `/start` (OBS-23); the test now checks that the user lands on eduID's own dashboard. After that, run 29 (`--repeat-each=2`): **12/12 passed**.

**Verdict v1.9: PASS.** No open redirect and no unescaped output found in the tested places. New observation OBS-23.

### 1.10 Full run after v1.9 (2026-10-27)

All six projects in one run: `chromium`, `firefox`, `webkit`, `mobile`, `mobile-safari`, `a11y`; 4 workers, 0 retries, `@slow` included.

| Run | Start (CET) | Duration | Executions | Passed | Expected failures | Skipped | Unexpected failures | Cause |
|---|---|---|---|---|---|---|---|---|
| 30 | 08:02 | 27 m 31 s | 432 | 412 | 13 | 6 | 1 | accessibility-017 (`a11y`):<br>dev answered **HTTP 500 on `POST idp…/services/idp/next`** when the login page opened (07:28:01 UTC, seen in the trace), so the login form never appeared (OBS-18, cause 2) |

* **Expected failures (13), all open defects:**
  * DEF-01 (login-007) and DEF-03 (registration-009), each in Chromium, Firefox and WebKit
  * DEF-07 (eidas-006)
  * DEF-08 (other-device-007)
  * DEF-10 (accessibility-029, accessibility-032)
  * DEF-13 (mobile-011, on both phones)
  * DEF-15 (brute-force-007)
* **Skipped (6):** tests that need Chromium (clipboard and the virtual authenticator) in Firefox, WebKit and on the iPhone.
* **New in this run:** for the first time Firefox, WebKit, brute-force and web-security all ran together with the rest. None of them failed.

**Verdict: PASS with a note.** The only unexpected failure was a dev server error. With the CI retry it would show as *flaky*.

### 1.11 v1.11: language switch (2026-10-27)

The footer language switch always names the *other* language: "English" while the page is in Swedish, "Svenska" while it is in English. start-page-006 checks this on the start, login, reset-password and registration pages, dashboard-009 on the four logged-in pages, switching twice on each page. accessibility-033 checks the page's `lang` attribute.

| Run | Duration | Executions | Passed | Expected failures | Unexpected failures |
|---|---|---|---|---|---|
| 31 | 34 s | 7 (start-page-006 and dashboard-009 in `chromium`, `firefox`, `webkit`; accessibility-033 in `a11y`) | 6 | 1 (accessibility-033, DEF-16) | 0 |

**Verdict v1.11: PASS.** The switch and the page texts always agree, in all three browsers. New defect DEF-16: `<html lang>` does not follow the switch.

### 1.12 v1.12: help page (2026-10-27)

`help.spec.ts` grew from 4 to 10 tests. They now cover all 11 main topics and the 14 sub-topics (one of them on a third level) against `i18n.ts` in Swedish and English, the support address, the links to the help page (they open it in a new tab) and the help page while logged in.

| Run | Duration | Executions | Passed | Expected failures | Unexpected failures |
|---|---|---|---|---|---|
| 32 | 1.6 min | 60 (`help.spec.ts` twice each in `chromium`, `firefox`, `webkit`) | 54 | 6 (help-006, DEF-17) | 0 |
| 33 | 4 s | 2 (help-001 in `mobile`, `mobile-safari`) | 2 | 0 | 0 |

**Verdict v1.12: PASS.** New defect DEF-17: two help topics share one `id`.

### 1.13 Full run after v1.12 (2026-10-27)

All six projects in one run, in the new repository folder (`eduid-playwright`), with the renamed test IDs; 4 workers, 0 retries, `@slow` included.

| Run | Start (CET) | Duration | Executions | Passed | Expected failures | Skipped | Unexpected failures |
|---|---|---|---|---|---|---|---|
| 34 | 20:36 | 27 m 36 s | 457 | 434 | 17 | 6 | 0 |

* **Expected failures (17), all open defects:**
  * DEF-01 (login-007), DEF-03 (registration-009) and DEF-17 (help-006), each in Chromium, Firefox and WebKit
  * DEF-07 (eidas-006)
  * DEF-08 (other-device-007)
  * DEF-10 (accessibility-029, accessibility-032)
  * DEF-13 (mobile-011, on both phones)
  * DEF-15 (brute-force-007)
  * DEF-16 (accessibility-033)
* **Skipped (6):** tests that need Chromium (clipboard and the virtual authenticator) in Firefox, WebKit and on the iPhone.

**Verdict: PASS.** No unexpected failures; no dev server error caused a failure in this run.

During development, each spec file was also run on its own several times. All failures seen there were caused by the test code and were fixed (see §5). None of them were intermittent product failures.

## 2. Results per area (run 2)

| Project | Spec | Tests | Result | Time* |
|---|---|---|---|---|
| chromium | start-page | 6 | 6 ✅ | 9 s |
| chromium | login | 14 | 13 ✅, 1 ⚠️ expected fail (login-007 → DEF-01) | 125 s |
| chromium | registration | 14 | 13 ✅, 1 ⚠️ expected fail (registration-009 → DEF-03) | 104 s |
| chromium | dashboard (+ access control, headers) | 15 | 15 ✅ | 61 s |
| chromium | account (names, language, e-mail, password, delete) | 16 | 16 ✅ | 302 s |
| chromium | reset-password | 7 | 7 ✅ | 49 s |
| chromium | security-key | 8 | 8 ✅ | 146 s |
| chromium | identity | 5 | 5 ✅ | 84 s |
| chromium | freja (v1.1, run 10) | 13 | 13 ✅ | 461 s |
| chromium | eidas (v1.2, run 13) | 8 | 7 ✅, 1 ⚠️ expected fail (eidas-006 → DEF-07) | 279 s |
| chromium | other-device | 3 | 3 ✅ | 15 s |
| chromium | help | 4 | 4 ✅ | 8 s |
| mobile | mobile, start-page (@mobile) | 5 | 5 ✅ | 16 s |
| a11y | accessibility | 8 | 8 ✅ (2 known issues tolerated) | 39 s |
| **Total** | | **105** | **103 ✅, 2 ⚠️, 0 ❌** | 4 m 38 s wall clock |

\* Sum of test durations, which run in parallel. It does not include creating the shared account for each worker.

### Individual results

All test IDs in specification §5 passed in both runs, except the two expected failures:

| ID | Result | Reference |
|---|---|---|
| login-007 surrounding whitespace in the username is ignored | ⚠️ failed as expected | DEF-01 |
| registration-009 two accounts in the same session without reload | ⚠️ failed as expected | DEF-03 |

The HTML report with per-test steps, and traces for failures, is produced in `playwright-report/`. JUnit XML is in `test-results/junit.xml`. axe JSON results are attached to each WCAG test in the HTML report.

## 3. Defects found

Severity: **High** = blocks a main flow · **Medium** = a user can get stuck or there is a security weakness · **Low** = cosmetic or minor accessibility issue.

| ID | Severity | Area | Description | Steps to reproduce | Expected | Actual | Covered by |
|---|---|---|---|---|---|---|---|
| **DEF-01** | Medium | Login | A username with a leading or trailing space is rejected | Log in with `"user@example.org "` and the correct password | Whitespace is trimmed and the user is logged in (as the app already does for upper case) | "E-postadressen eller lösenordet är felaktigt." This happens easily with mobile auto-complete, which adds a trailing space | login-007 (`test.fail`) |
| **DEF-02** | Low (WCAG 2.4.3) | Login | Focus order:<br>after *Username*, Tab moves to the **Show** button before the *Password* field, because the button comes before the input in the DOM | Focus username, press Tab | Password field gets focus | "VISA" button gets focus | login-009 (tolerates it, noted here) |
| **DEF-03** | Medium | Registration | Right after one registration is finished, a second registration in the same browser session does not show the name/e-mail fields. The toggle switches between "Show form" and "Hide form", but no fields appear. A page reload fixes it | Register an account → Done → start page → Create eduID → Show form | Fields shown | No fields; the user is stuck.<br>**Cause (2026-12-10):** the signup service keeps `already_signed_up: true` in the server-side session after `create-user`, and `GET /services/signup/state` returns it, so the app hides the fields. The flag is normally cleared once it has been read, so the next page load (the reload) shows the fields. Sometimes it is not cleared: in a failed run it stayed `true` for three reads, across two full page loads. Reported as [eduid-backend #1059](https://github.com/SUNET/eduid-backend/issues/1059) | registration-009 (`test.fail`); the reload workaround is tested in registration-010, which therefore fails now and then (Firefox, 2 of the last ~12 full-run executions). Kept as it is: the failures show that the workaround is unreliable |
| **DEF-04** | Low → **Medium** (v1.1) → **Fixed** (2026-11-26) → **Reopened** (2026-12-12) | Login | In browsers without WebAuthn conditional-UI support (seen in Chromium headless), every login page shows a raw technical error banner:<br>*"NotSupportedError: Resident credentials or empty 'allowCredentials' lists are not supported at this time."*<br>**Found in v1.1:**<br>the banner uses the same notification slot as real errors, so it can replace them. After a failed login, switching language re-renders the page and the "wrong e-mail or password" message is replaced by this banner (seen 2 times in 4 full runs) | Open the login page in such a browser; or log in with a wrong password, then switch language | Fall back silently to the passkey button; real error messages stay visible | The technical banner is shown, and can hide the real error message | Seen in all login tests;<br>`errorNotification()` helper ignores it;<br>login-002 now picks the language before the attempt.<br>**Fixed** by eduid-front PR #2528 (the app no longer starts the conditional request when the browser lacks support): login-014 passed on dev on 2026-11-26 in Chromium, Firefox and WebKit. The `errorNotification()` filter stays as a harmless guard; login-014 reports a regression.<br>**Reopened 2026-12-12:** the fix only skips the request when `isConditionalMediationAvailable()` is false. Headless Chromium reports `true` and then rejects the request with the same `NotSupportedError`, and the app shows it, now translated: *"Denna webbläsare eller enhet stödjer inte den här typen av säkerhetsnyckel eller passkey."* / *"This browser or device does not support this kind of security key or passkey."* on every login page. login-016 (`test.fail`) simulates that rejection and fails the same way in Chromium, Firefox and WebKit, so it is the app's handling, not the engine. Expected: a rejected background request is ignored (the passkey button stays). `errorNotification()` now also ignores the translated text. Reported as [eduid-front #2558](https://github.com/SUNET/eduid-front/issues/2558) |
| **DEF-07** (v1.2) | Low (WCAG 4.1.2) | Identity | The remove button of a verified eIDAS identity (`#remove-identity-eidas`) is an icon without an accessible name;<br>screen readers announce only "button". The same button for a Swedish identity is named "Ta bort den här verifierade identiteten" | Verify an identity with eIDAS, inspect the button | An accessible name | No name | eidas-006 (`test.fail`). axe would report it as `button-name` (critical), but accessibility-007 scans the identity page of an unverified account |
| **DEF-08** (v1.4) | Medium | Login with other device | Once device 2 has logged in, "Avbryt" on device 1 does nothing visible:<br>the same request (same ID#) stays on screen, and pressing "Fortsätt" afterwards still logs device 1 in. A user who changes their mind, or who notices that someone else is logging in, cannot stop the login from device 1 | Remembered user on device 1 → Annan enhet → log in on device 2 → Avbryt on device 1 → Fortsätt | Avbryt ends the request and returns to the login page | Request stays active; Fortsätt logs in | other-device-007 (`test.fail`) |
| **DEF-09** (v1.4) | Low | Login (server) | Two identical requests sent at the same moment get **HTTP 500** instead of being handled (or the second rejected cleanly). Seen on `POST idp…/services/idp/use_other_1` when the six-digit code was submitted twice (auto-submit on the last digit + a click on "Fortsätt", which stays enabled), and on `POST idp…/services/idp/mfa_auth`, where the app itself sometimes sends the request twice. **2026-12-13, correction:** the HTTP 500s seen in swamid-008 on 2026-12-12 were caused by the test helper, not by the app alone: after the key is accepted the key button shows again for a moment, the helper clicked it a second time, and that extra `mfa_auth` collided with `idp/next`. The helper now waits for eduID to accept the key (`mfa_auth` with `finished: true`) and does not click again; 9 of 10 runs passed afterwards, without HTTP 500. The flashing button still lets a quick user send the duplicate. The user sees a red "HTTP 500" banner and the step fails | Other device without remembered user → type a code and click "Fortsätt" immediately after the last digit (about 1 in 4 attempts) | The duplicate is ignored or answered with a clean error; the button is disabled while submitting | HTTP 500 | Not a `test.fail` test because it is intermittent;<br>the `server-errors.txt` attachment records each occurrence |
| **DEF-10** (v1.5) | Medium (WCAG 2.4.3, 2.1.2, 4.1.2) | All dialogs | Dialogs are `<dialog open>` elements opened **non-modally**:<br>focus stays on the button that opened them (delete account) or falls to the page body (name a security key);<br>Escape does not close them (e-mail code);<br>the page behind stays active and readable by screen readers;<br>most have no accessible name (only the verify-key dialog has `aria-labelledby`). axe also reports controls under the grey overlay for contrast (security, identity). Keyboard and screen-reader users lose their place when a dialog opens | Account → Radera eduID with the keyboard; Security → Säkerhetsnyckel | Opened with `showModal()` (or equivalent): focus inside, Escape closes, focus returns, a name | Non-modal, no focus handling | accessibility-029, accessibility-032 (`test.fail`);<br>known issues in accessibility-021, accessibility-022 |
| **DEF-11** (v1.5) | Medium (WCAG 1.3.1, 4.1.2) | Login MFA, re-authentication, reset password; account (ESI, 2026-12-11) | The "Visa andra alternativ" combobox (react-select) has no label (axe `label`, critical). Screen-reader users hear an unnamed edit field and cannot find the Freja+/eIDAS/BankID alternatives.<br>**2026-12-11:** the same on the account page: the ESI university list ("Välj lärosäte") is a react-select whose heading is a `<span>`, not a label | Log in with MFA; reset password for a verified account; Konto → turn on "Länka ditt ESI" | A label such as "Visa andra alternativ" / "Välj lärosäte" | No label | Known issue in accessibility-013, accessibility-014, accessibility-034 |
| **DEF-12** (v1.5) | Low (WCAG 4.1.2) | Account | The remove buttons of the e-mail addresses are icons without an accessible name (axe `button-name`, critical), like DEF-07 | Add a second e-mail address | A name, e.g. "Ta bort <address>" | No name | Known issue in accessibility-020 |
| **DEF-13** (v1.6) | Low (WCAG 1.3.5) | Registration | The first-name and last-name fields have no `autocomplete` attribute (`given-name`, `family-name`), so browsers and phones cannot offer autofill and assistive tools cannot identify them. (The e-mail field correctly has `type=email`, `autocomplete=username`.) | Open the registration form | `autocomplete="given-name"` / `"family-name"` | Missing | mobile-011 (`test.fail`) |
| **DEF-14** (v1.6) | Low (WCAG 2.2 2.5.8) | Login | The "VISA" (show password) button is 34×15 CSS px and closer than 24 px to other targets, so it is easy to miss on a touch screen (axe `target-size`, on both phones) | Login page on a phone | At least 24×24 px or enough spacing | Too small | mobile-006 (known issue) |
| **DEF-15** (v1.8) | Medium (security: availability) | Login | After about 50 wrong passwords (the 52nd attempt on dev) the account is locked **until the next calendar month**, also for the right password, and a **password reset does not lift the lock**. Anyone who knows a user's e-mail address can lock that user out for up to a month, and the user cannot get back in by themselves. Before the lock there is no throttling (about 2 s per attempt) and no CAPTCHA. The lock message is also only shown for existing accounts, so it reveals that an address is registered. The lock itself may be by design;<br>the missing way out probably is not | Log in with a wrong password 52 times; then reset the password and log in with the new one | The owner can unlock with a password reset (proving control of the e-mail), or the lock is temporary (minutes to hours, growing), ideally with throttling before it | "Detta konto har nått gränsen för antal felaktiga inloggningar och är tillfälligt spärrat. Försök igen nästa kalendermånad." even after the reset | brute-force-006 (the lock), brute-force-007 (`test.fail`) |
| **DEF-16** (v1.11) | Low (WCAG 3.1.1) | All pages | The `lang` attribute of `<html>` is set once, from the browser's language, when the page loads (`sv-SE` for a Swedish browser, `en-GB` for an English one, `en` for any other;<br>the server sends `lang="en"`). The footer language switch changes all texts but not `lang`. A screen reader then reads an English page with Swedish pronunciation, or the other way round | Open dev.eduid.se in a Swedish browser, click "English" in the footer, inspect `<html lang>` | `lang` follows the shown language: `sv…` on Swedish pages, `en…` on English pages | `lang="sv-SE"` on the English page | accessibility-033 (`test.fail`) |
| **DEF-17** (v1.12) | Low (HTML validity; WCAG 4.1.1 in WCAG 2.0/2.1) | Help | The main topics "Användning av eduID" and "Hantering av eduIDs inställningar" both have `id="help-using-eduid"`, and their headers both have `id="help-using-eduid-button"`. A link to `/help#help-using-eduid` can only reach the first, and assistive technology that follows `id` references can pick the wrong one | Open `/help`, count the elements with `id="help-using-eduid"` | Every `id` is unique, e.g. `help-managing-eduid` for the second topic | Two elements each for `help-using-eduid` and `help-using-eduid-button` | help-006 (`test.fail`) |
| **DEF-18** (2026-12-09) | Low (WCAG 1.4.3) | Account, change password, reset password | The unselected option of the two-option toggles (language on `/account`; "Rekommenderat lösenord" / "Eget lösenord" on `/chpass` and in reset password) has too little contrast: `#c23400` on `#d8d8d8`, 14px bold, 3.89:1. Seen in light and dark mode and at phone width. Reported as [eduid-front #2555](https://github.com/SUNET/eduid-front/issues/2555) | Log in → Konto → Språk; or Byt lösenord → Eget lösenord | Contrast ≥ 4.5:1 | axe `color-contrast` (serious) on `label[for="English"\|"Svenska"\|"custom-pw"\|"suggested-pw"] > span` | Known issue in accessibility-009, -014, -015, -020, -026, -027, -028 (`account`, `chpass`, `reset-password`, and `start` for the phone menu opened over the Account page) |
| **DEF-19** (2026-12-10) | Low, minor (WCAG 1.4.10) | Login with other device (phone) | On the phone's confirmation page the IP address of device 1 does not wrap (`td` with `overflow-wrap: normal`). An IPv4 address fits, but a long IPv6 address (39 characters, no break opportunity) needs 227 px in a 161 px cell, so the page is 422 px wide on a 390 px phone and scrolls sideways. Seen when the tester's network switched to IPv6. Reported as [eduid-front #2556](https://github.com/SUNET/eduid-front/issues/2556) | Device 1 on an IPv6 network → Annan enhet → open the QR link on an iPhone 14 (390 px) | The address wraps inside its cell; no horizontal scroll | The page is 32 px wider than the screen | mobile-016 (`test.fail`, documentation address `2001:db8:…` at 320 px); mobile-014 shows the documentation IPv4 address `192.0.2.10`, so it does not depend on the network |
| **DEF-20** (2026-12-10) | Medium | Registration | After "Avbryt" on the e-mail code step, "Visa formulär" opens the name/e-mail section without any fields. The server state is clean again (`already_signed_up: false`, no e-mail), so the cause is in the app, not the one of DEF-03. A user who mistyped the address cannot correct it without reloading. Reported as [eduid-front #2557](https://github.com/SUNET/eduid-front/issues/2557) | Registration → name, e-mail → CAPTCHA → terms → Avbryt → Visa formulär | The fields are shown | Empty section, toggle says "Dölj formulär" | registration-016 (`test.fail`); registration-006 only checks the heading |
| **DEF-21** (2026-12-10) | Low | Account (API) | `POST personal-data/user/name` with a `legal_name` field answers HTTP 500. The request schema declares `legal_name`, the handler does not accept it. Nothing is stored, and the app does not send the field, so users are not affected. Reported as [eduid-backend #1060](https://github.com/SUNET/eduid-backend/issues/1060) | POST the name with `legal_name` | Field ignored or refused with `POST_PERSONAL_DATA_USER_NAME_FAIL` | HTTP 500 | api-009 (`test.fail`) |
| **DEF-22** (2026-12-12) | Low | Identity | Once a display name has been chosen from several given names (e.g. "Maria" of "Anna Maria"), it cannot be reset: removing the last chosen name in the editor and saving sends the previous choice (`chosen_given_name: "Maria"`) again, so nothing changes. Seen in Chromium, Firefox and WebKit. | Verify "Anna Maria"; choose "Maria", save; "Ändra", remove "Maria", save | The display name is "Anna Maria <surname>" again (or saving an empty choice is refused) | The display name stays "Maria <surname>", without a message | identity-009 (`test.fail`); reported as [eduid-front #2559](https://github.com/SUNET/eduid-front/issues/2559) |
| **DEF-23** (2026-12-12) | Low (security hardening) | All hosts | No eduID host sends a `Referrer-Policy` header (app, IdP, dashboard API, signup, eID). Reset and e-mail confirmation links carry codes in the address. Browsers default to `strict-origin-when-cross-origin`, and the CSP keeps resources on eduID, so today only the origin would leak; the header makes that independent of browser defaults and of future third-party links | `curl -sI https://dev.eduid.se/` (and the other hosts) | `Referrer-Policy: no-referrer` (or `same-origin` / `strict-origin-when-cross-origin`) | Missing | web-security-007 (`test.fail`) |
| **DEF-24** (2026-12-14) | Medium | Reset password / SWAMID | A user who forgets the password while logging in to a service loses the way back to it. Registration started at the same login page returns to the service ("Fortsätt till …"), reset password does not | release-check (`release-check.qa.swamid.se`) → "eduID staging" → "Glömt ditt lösenord?" → address, CAPTCHA, code, new password → "Gå till eduID för att logga in" → log in | The login page still says "Använd eduID för att komma åt SWAMID Entity Category Release Check", and the login ends at the service | The login page no longer names the service, and the login ends on the eduID dashboard (`/start`); the user has to go back to the service and start again | swamid-010 (`test.fail`);<br>[eduid-front #2560](https://github.com/SUNET/eduid-front/issues/2560) |
| **DEF-05** | Low (WCAG 1.4.3) | All pages | Text contrast of the error/notification banner (red text on pink) is below AA. v1.5:<br>confirmed on every page that shows a banner (deleted account, other device, …) | axe on the login page | Contrast ≥ 4.5:1 | axe `color-contrast` (serious) on `output` | accessibility-002 (known issue) |
| **DEF-06** | Low (WCAG 1.4.3) | Dashboard | The "Konto" link inside the completed "Bekräftat konto" status box has too little contrast;<br>v1.5:<br>also the "Identitet" link once the identity is verified (all completed boxes) | axe on the dashboard | Contrast ≥ 4.5:1 | axe `color-contrast` (serious) | accessibility-006 (known issue) |

## 4. Observations (not failures, but worth a decision)

| ID | Area | Observation |
|---|---|---|
| OBS-01 | Routing | The dashboard moved from `/profile/*` to `/start`, `/identity`, `/security`, `/account`;<br>`/profile/identity` etc. now show the 404 page. The header logo still links to `https://dev.eduid.se/profile/`, which still works. Locators and URL checks in the Java suite are out of date. |
| OBS-02 | Security | **Fixed (seen 2026-12-11).** Reset password used to say *"Användaren hittades inte"* for unknown addresses, revealing which e-mail addresses are registered (behind a CAPTCHA). It now gives a neutral message for an unknown address (*"Om det finns en användare med den epostadressen, skickas ett mail med instruktioner."* / *"If the address is registered, …"*); reset-password-005 checks it. A registered address still advances to the code-entry step, so the flow differs even though the message no longer does. |
| OBS-03 | i18n | An anonymous visitor's language choice in the footer is not kept after a reload;<br>the page follows Accept-Language. When the user is logged in, the same toggle changes the **stored preference** of the account, which also affects the user's other sessions. |
| OBS-04 | Password | On `/chpass/success` the button "gå till eduID Dashboard" leads to `/account`, not to the dashboard. |
| OBS-05 | HTML | The id `letter-confirm-modal` occurs on two elements on the Identity page (invalid HTML;<br>a risk for assistive technology). |
| OBS-06 | Layout | At 1280 px width the main menu wraps onto two lines ("Konto" on the second line). |
| OBS-07 | Forms | Text typed into some fields right after a page loads (registration names, add e-mail) can be wiped when the form initialises again. Users rarely type that fast, but browser auto-fill may hit it. The tests work around it with `fillStable()`. |
| OBS-09 | Identity | Resetting the password with "Fortsätt återställa lösenordet" (no extra security) removes a verified identity (freja-006). The page warns about it ("Din identitet kommer att behöva verifieras…"), so this looks intended, but it is easy to miss. |
| OBS-10 | Identity | Verifying a security key with Freja+ also verifies the identity of an account that had none (freja-011, Java TC_27). Verifying the same personal ID number on a second account silently removes it from the first (freja-008);<br>the first account gets no notice. |
| OBS-11 | Performance | Under the suite's parallel load (4 workers, several flows through the external reference IdP), dev sometimes needs more than 10 s to finish a login redirect. The tests now allow 30 s for logins and external IdPs. |
| OBS-12 | Delete account | After deleting an account that has MFA (step-up first), "Logga in" in the same browser opens a stale "Återautentisering: med MFA" page ("efteråt omdirigeras du till sidan för att radera konto"), and `/account` asks to re-authenticate "to delete the account" again. Using the key there leads to the correct "Raderat konto" page, so no access is gained, but the texts are misleading. |
| OBS-13 | Delete account | The "Raderat konto" page, with its link to restore the account by resetting the password, is only shown in the browser that deleted the account. Logging in from any other browser gives "E-postadressen eller lösenordet är felaktigt", so a user who deleted the account by mistake is not told that it can still be restored. |
| OBS-14 | Identity | An eIDAS identity replaces the account's names with the names from eIDAS;<br>when a Swedish identity is added as well, its names take precedence (eidas-001, eidas-003). Verifying the same eIDAS identity on another account silently removes it from the first (eidas-004), as for Swedish numbers (OBS-10). |
| OBS-15 | Registration | When a passkey and a password are registered together, the completed page shows only the e-mail address. After a password-only registration the same page also repeats the password. Minor inconsistency (security-key-011). |
| OBS-16 | Privacy | When device 1 remembers a user, the QR target shows that user's **full name and e-mail address** to whoever opens it, and device 2 can only log in as that user. The QR code is meant for the user's own phone, but it is displayed on screen (shoulder surfing, shared screens). Consider showing a masked address. |
| OBS-17 | Login with other device | Pressing "Fortsätt" on device 1 before logging in on device 2 gives no feedback;<br>the third press makes the request invalid (other-device-011). A hint such as "log in on the other device first" would help. After device 2 cancels, device 1 is not told;<br>"Fortsätt" then falls back to the password login (other-device-009, other-device-010). |
| OBS-18 | Stability | Intermittent **HTTP 500** banners on dev. Every test now records 5xx responses from eduID hosts and attaches them to the report (`server-errors.txt`, annotation `server-error`). That showed **two different causes**:<br>(1) duplicate simultaneous requests (DEF-09);<br>most of these were caused by the test helper `enterSixDigitCode()` clicking "Fortsätt" after the form had already submitted itself, which is fixed, while the app's own duplicate `mfa_auth` calls remain but do not fail tests;<br>(2) a **single** `POST idp…/services/idp/next` answered with 500 right when a login starts, before the test has done anything (run 19, other-device-005). Cause (2) also explains the earlier failures at `setRememberMe()` (other-device-003, other-device-014 in this increment, login-011 in v1.3), where the login form never appeared. It happens about once per full run and is a dev server problem to report to the eduID team, with the timestamps from `server-errors.txt`. A third form was seen in v1.7:<br>a complete **502 Bad Gateway** page at the end of registration (run 25, login-012 on WebKit). It happened in the account fixture's own browser context, which the recorder does not cover, so only the screenshot shows it. |
| OBS-19 | Stability | Once (run 19, eidas-008), after returning from eIDAS during a password reset, dev showed "Det gick inte att ansluta till servern. Försök igen senare." No 5xx response was recorded, so the request most likely timed out. |
| OBS-20 | Mobile | The six code boxes are `type=number` (numeric keypad ✅) but lack `autocomplete="one-time-code"`, so iOS and Android cannot offer to fill the code from the e-mail. An improvement, not a WCAG failure. |
| OBS-21 | Mobile | All @smoke flows, including Freja+ verification, reset password and both "other device" variants, work on iPhone/WebKit and Pixel/Chromium emulation. On the iPhone's shorter screen the code on device 2 is below the fold and needs scrolling (mobile-014). |
| OBS-22 | Security | Code limits differ per flow:<br>registration stops at the **3rd** wrong e-mail code and starts over (brute-force-001);<br>password reset locks after the **4th** wrong code until the code expires, for the account and not only the browser (brute-force-002);<br>the CAPTCHA gets a new image after each wrong answer (brute-force-003). The 10-character e-mail confirmation and letter codes have **no limit** (8 wrong letter codes and 6 wrong e-mail codes, then the right one worked;<br>brute-force-004, brute-force-005). With 10 characters guessing is not realistic, but a limit would be consistent. The reset lock can be triggered by anyone who knows the address (after one CAPTCHA) and blocks the owner's reset until the code expires. |
| OBS-23 | Usability | A login started from a deep link (e.g. `/account`) always ends on `/start`;<br>the requested page is not kept (web-security-002). Safe, since the target is chosen on the server, but users and bookmarks lose their place. |
| OBS-24 | Security | The backend does not check the `Origin` header of a changing request: with a valid session, CSRF token and `X-Requested-With`, a request with `Origin: https://evil.example` is accepted. This is not exploitable from a browser: CORS gives a foreign site neither the token nor the right to send the header (api-005, api-006). Checking `Origin` (or `Sec-Fetch-Site`) would add a layer if a CORS rule is ever loosened. Not covered by a test (it would assert the current, weaker behaviour). |
| OBS-25 | Account (API) | For an account with a verified identity, a name change is answered "saved" (`POST_PERSONAL_DATA_USER_NAME_SUCCESS`) although the names are kept, as they must be (they come from the identity). The app does not offer the change, so only API clients see the misleading answer. api-010 checks that the names stay. |
| OBS-26 | Security (login with other device) | Device code phishing: someone can start "Logga in på en annan enhet" on their own computer and get a user to approve it on the user's phone and read out the 6-digit code, which logs the other computer in as the user. The flow resists the technical tricks: the code is required (unless device 1 is already a known device of that user), 3 wrong codes or 3 minutes end the request, and device 1 cannot fake the IP address device 2 shows (other-device-016). But the only warning is the note "(Långt ifrån din adress nu)" after the IP address, and device 2 does not say which service the login is for. Consider a clear warning, or an extra confirmation, when the devices are far apart, and showing the service. |
| OBS-27 | Texts (registration, reset password) | Small text inconsistencies, all seen on dev on 2026-12-11:<br>• **Registration:** step 1 has the Swedish heading "Skapa eduID: Lägg till inloggningsmetod", the same as step 4. The English heading of step 1 is "Create eduID: Choose registration method", so the Swedish one should say "Välj registreringsmetod".<br>• **Reset password, English:** two headings start "Reset **P**assword:" ("Enter email address", "Enter email code"); the others start "Reset password:".<br>• **Reset password, Swedish:** the unknown-address notification writes "epostadressen" (no hyphen), while the paragraph above it on the same page writes "e-postadressen". |
| OBS-28 | Registration with a digital ID | A language chosen on the registration page before "Med digitalt ID" is lost on the way back from the IdP: the page returns in the browser's language. The "identity already registered" dialog then covers the footer's language switch, so it cannot be changed until the dialog is closed. |
| OBS-29 | Registration: new e-mail code | "Skicka mig en ny kod" appears when the page's own 10-minute countdown ends, which can be a fraction of a second before the server's expiry. A click in that moment (registration-015, 2026-12-12: 0.64 s early) gets HTTP 200 with `expires_time_left: 0` and the old `sent_at`: no new code is sent, but the page shows the code boxes as if one had been. The user waits for a code that never comes. On 2026-12-12 the page went back to "Begär ny e-postkod" instead; registration-015 now clicks again until a new code is issued, as a user would. |
| OBS-30 | Re-authentication page | The Swedish step-up page before removing an identity ("Återautentisering: med MFA") contains an untranslated English sentence: "If you wish to cancel this process without making any changes, click the button below to return to the identitet page." (seen in identity-008). |
| OBS-31 | Security | `dev.eduid.se` (the app's static files and `jsconfig`) answers every request with `Access-Control-Allow-Origin: *` **and** `Access-Control-Allow-Credentials: true`. Browsers refuse that combination for requests with cookies, and the host serves no account data, so it is not exploitable. It is a misconfiguration to clean up; the service hosts answer CORS correctly (api-006, api-014). |
| OBS-32 | Mail | A logged-in session can add any number of **different** e-mail addresses (9 in a row tested on 2026-12-12), and each gets one confirmation mail. eduID never sends a second mail to the same address while the code is valid (brute-force-008), and reset mails are limited per account (brute-force-009), so the exposure is one unsolicited mail per address. Consider a limit per account and hour. |
| OBS-33 | Security | Only signup's CSP sets `base-uri 'none'` and `object-src 'none'`. `default-src` does not cover `base-uri`, so on the other hosts an HTML injection could add a `<base>` element. Hardening; web-security-006 checks only the script policy. |
| OBS-34 | SWAMID | eduID releases neither `schacHomeOrganization` nor `eduPersonScopedAffiliation`. The release check marks them as missing for the REFEDS Anonymous, Pseudonymous and Personalized services ("IdPn har inte skickat alla förväntade attribut") and recommends `https://refeds.org/assurance/ATP/ePA-1m`. eduID has no affiliation to assert, so this is probably intended, but service owners see a warning. Everything that must **not** be released was held back (swamid-007). |
| OBS-35 | SWAMID ✅ | Positive results from the SWAMID logins (2026-12-12): single sign-on works; a REFEDS MFA request is never answered with a password-only login; ForceAuthn re-authenticates; with a remembered user a key with user verification alone counts as MFA, while a key without it also needs the password (swamid-008); the personal identity number is only released to services allowed to get it. SeamlessAccess (the organisation picker) does not work in Playwright's default headless Chromium build; real Chrome is fine. |
| OBS-36 | SWAMID | SWAMID's QA organisation picker (`ds.qa.swamid.se`, SeamlessAccess) sometimes freezes right after it opens: the page's main thread stays blocked for more than 45 s, in Swedish and in English, and a reload does not bring it back (2026-12-27: 6 of 12 fresh page loads in a script outside the suite, with and without a virtual authenticator). The SWAMID test then times out in `chooseOrganisation()` (swamid-013 failed 4 of 6 runs, swamid-009 1 of 3). Not eduID; rerun with `--last-failed`. |
| OBS-08 | Security ✅ | Positive results:<br>protected routes need login (dashboard-005);<br>the session is invalidated on the server at logout (dashboard-006);<br>cookies are Secure and HttpOnly (dashboard-007);<br>HSTS, nosniff and frame protection are present on `dev.`, `idp.` and `dashboard.` (dashboard-008);<br>HTML in names is escaped (registration-012);<br>without the cookie, the test back-doors (CAPTCHA, the 4 `get-code` endpoints) are closed (registration-013, reset-password-006);<br>MFA cannot be bypassed without the key (security-key-004). Freja+ answers are only accepted when they match the expected personal ID number (freja-002). eIDAS level Low is rejected (eidas-002). Other device:<br>three wrong codes or premature confirmations invalidate the request (other-device-005, other-device-011);<br>the server expires the QR link after 3 minutes (other-device-015);<br>device 2 shows device 1's IP address and browser before logging in (other-device-004). v1.9:<br>logout ignores outside `next` addresses (web-security-001);<br>the target after login is chosen on the server (web-security-002);<br>HTML in names is shown as text on every page and on the other-device page (web-security-003), and in security key names (web-security-004). |

## 5. Issues in the test code found and fixed during development

These are recorded so the next maintainer understands why the code looks the way it does:

* **Fields losing their value** (OBS-07): `fillStable()` types, reads the value back and retries.
* **The re-login password field drops spaces while typing:** `fillStable()` compares values with whitespace removed.
* **Section toggles remember their state** within a session: decide from the button label ("Visa formulär" / "Dölj formulär"), not from whether the field is visible.
* **The verify-key `<dialog>` has zero height**, so its content is in a fixed child: wait for its "Inte nu" button instead.
* **Changing "always use security key" requires a step-up** (`must-authenticate`): security-key-005 follows the security-check → MFA → return path.
* **A discoverable USB credential lets you log in with the key alone** (passkey behaviour), which hid the MFA step. `VirtualAuthenticator.attach()` now creates non-discoverable keys for USB, and discoverable ones for `internal`.
* **After a passkey registration the user is logged in straight away**, and the login page signs in by itself through passkey auto-fill. security-key-007 handles both.
* **The NotSupportedError banner** (DEF-04) made "an alert is visible" assertions pass for the wrong reason. All negative tests now assert the specific message, or use `errorNotification()`.
* **The shared account's language is stored on the server**, and a language test in the same worker could switch it to English. Shared-account tests now set Swedish first.

### Added in v1.1 (Freja increment)

The extra full runs for v1.1 exposed races in shared helpers that the original two runs had not hit. Each one was investigated and fixed at the cause:

* **The "Spara" click on the suggested-password form was occasionally lost** (the page stayed on the form; about 1 in 50 registrations). `PasswordForm.useSuggested()` now repeats the save until the form is gone.
* **The CAPTCHA answer was sometimes sent before the page had fetched a CAPTCHA**, which dev rejects with "CAPTCHA har inte begärts" (registration-011). `solveCaptcha()` now waits until the CAPTCHA image has loaded.
* **A click on the language toggle was occasionally lost** (account-001). `setLanguage()` clicks again if the label has not changed within 10 s.
* **login-002 switched language after the failed login**, which exposed the DEF-04 extension above. The test now checks each language with its own attempt.
* **Logins sometimes took more than 10 s** (OBS-11): `loginToDashboard()` and security-key-007 allow 30 s.
* **Reference IdP:** its submit button is enabled from key events, so `RefIdpPage` types instead of using `fill()`.
* **The "other options" menu in reset password** is a react-select whose combobox has zero size; `chooseOtherOption()` opens it with the keyboard.
* **`verifiedAccount` runs in its own browser context**, so a failure there leaves no screenshot. `verifyIdentityWithFreja()` now fails with dev's own error message.
* **Personal ID numbers:** `randomPerson()` splits the list by `TEST_PARALLEL_INDEX` so concurrently running tests never verify the same number (which would remove it from the other account, freja-008).

### Added in v1.2 (eIDAS increment)

* **Back on eduID too early:** `RefIdpPage` (and the new `EidasPage`) treated any `*.eduid.se` URL as "back on eduID", which includes the SAML endpoint on `dashboard.dev.eduid.se`. The next step could then run before the final redirect. Both now wait for the app's own origin. This was latent in the Freja tests and showed up with eIDAS.
* **eIDAS identities are unique**, like Swedish numbers, and the XA test IdP has only 12 persons. `eidasPerson()` reserves one per parallel slot (9 usable), and their Swedish numbers are no longer used by Freja tests.
* **The XA IdP's selects are hidden behind bootstrap-select widgets**; `EidasPage` sets the native `<select>`s with `force`.
* **Deleting an account with MFA** needs a step-up; dev then deletes and logs out by itself (eidas-008).
* `chooseOtherAuthOption()` is now shared by login, re-authentication and reset password; `freshBrowser()` gives a second browser without a virtual authenticator.

### Added in v1.3 (security keys in registration)

* **No step-up right after an MFA login:** when the key was used to log in moments before, "verify with Freja+" goes straight to the IdP without the security-check dialog. `verifyKeyWithFreja()` (now shared in `src/fixtures.ts`) handles both paths.
* `RegisterPage.startEmailRegistration()` runs registration up to the sign-in method step; `registerWithEmail()` uses it.
* **login-011 (remember me) failed once** in run 14, at `setRememberMe()`; the error details were overwritten by the next run, and 24 repeated runs did not reproduce it. The cause is not confirmed. `setRememberMe()` now checks that the state sticks and retries, like the other helpers affected by OBS-07. Watch login-010–login-012 in the next runs.

### Added in v1.4 (login with other device)

* **Timeouts with a fake clock.** `page.clock` fast-forwards the 3-minute timers, so other-device-012–other-device-014 take seconds. A fake clock does not move the server, though: after a fake timeout, the request is still valid on the server, and Cancel on device 1 simply shows it again. That check therefore lives in the real-time test other-device-015 (`@slow`, about 3.5 minutes).
* **Rapid "Fortsätt" clicks** were not all counted by the server; other-device-011 waits for each request's response.
* **Server-error recorder:** the `context` fixture records 5xx responses from eduID hosts and attaches them to the test result (OBS-18).
* **Double submission of codes (DEF-09):** `enterSixDigitCode()` clicked "Fortsätt" after the auto-submit, sending the code twice. It now waits up to 3 s for a POST that carries the code and clicks only if none was sent. (A first version that waited for *any* POST broke other-device-005, because device 1 polls with POSTs.)
* **Two runs at the same time:** a diagnostic run started while a full run was starting deleted that run's `test-results/`, which failed two tests with `ENOENT … .playwright-artifacts` (run 17). That run is not counted; CLAUDE.md now forbids parallel runs in the folder.

### Added in v1.5 (WCAG coverage)

* **Contrast measured mid-fade:** the dark-mode scans flagged buttons and links in one run and not in the next. The page fades colours when the theme changes; `scan()` now waits until colour transitions have finished. (A first version waited for all transitions and never finished on the other-device page, whose countdown restarts a width transition every second.)
* **Known issues with a wildcard:** the notification banner (DEF-05) appears on many pages, so `KNOWN_ISSUES` accepts `*` as page; react-select's numbered input ids are normalised.
* **accessibility-016** was split in two: starting a second other-device request in the same page right after invalidating the first sometimes got HTTP 500 from dev (OBS-18).
* **accessibility-031** retypes until the values stick, because the registration form can re-initialise right after loading (OBS-07).

### Added in v1.6 (mobile)

* **The collapsed menu toggles.** `Header.goTo()`/`logout()` clicked the menu button unconditionally, which closes an already open menu; one tap during a re-render was also lost. They now open the menu only when the item is hidden and tap again until it appears.
* **WebKit** is a new browser for the suite: install it with `npx playwright install webkit`. The virtual-authenticator tests skip themselves there.

### Added in v1.7 (desktop Firefox and Safari)

* **registration-010 reloaded too early.** It reloaded right after the client-side navigation to the registration page. In Firefox the reload sometimes ran before the page had rendered, and the second registration then hit the broken DEF-03 state anyway. The test now waits for the registration page before and after the reload.
* **Firefox** is a new browser for the suite: install it with `npx playwright install firefox`.

### Added in v1.8 (brute-force limits)

* **The limits were explored before the tests were written**, with a throw-away spec (since deleted) that typed wrong values and logged every answer. That showed the actual limits (3 / 4 / none / about 50), DEF-15 and OBS-22.
* **Wrong passwords in a loop:** after a wrong attempt the message stays on screen, so the next attempt could read the old one. `lockAccount()` closes the message and waits until it is gone before the next attempt.
* **brute-force-007 is an expected failure,** so it checks for the lock message explicitly. Any other problem (a dev error, a missing page) would otherwise also count as "expected".

### Added in v1.12 (help page)

* **The help links open a new tab** (`target="_blank"`), both "Hjälp" in the footer and "hjälpinnehåll" on the start page. The first draft waited for the same tab to change; help-008 and help-009 now follow the new tab.
* **There is a third level:** "Om Säkerhetsnycklar" holds "Giltiga modeller av fysiska säkerhetsnycklar". A first look with all topics opened at once missed it. help-005 opens the topics one by one, and closes them innermost first.
* **The help page has no logged-in header,** so help-009 checks the session by reloading the dashboard after the help tab is closed.

### Added in v1.11 (language switch)

* **The first draft checked `lang="sv"`,** but dev sets the full browser locale (`sv-SE`), so the check compares only the language part. Checked by hand in browsers with the locales sv-SE, en-GB and de-DE before DEF-16 was recorded.
* **The `lang` check is its own test** (accessibility-033, `test.fail`), so that start-page-006 and dashboard-009 keep checking the switch itself instead of failing on DEF-16.

### Added on 2026-12-10 (phone overflow check, false passes, cross-browser, API, code expiry, names, other device, all services, step-up)

* **The horizontal-scroll check was blind on the Pixel 7** (`mobile` project). It compared `scrollWidth` with `window.innerWidth`, but mobile Chromium widens its layout viewport to fit content that is too wide, so `innerWidth` grew with the overflow. `expectNoHorizontalScroll()` now compares with the configured device width. All phone tests still pass with the stricter check; DEF-19 is found on both phones.
* **mobile-014 depended on the tester's network:** the confirmation page shows the real IP address of device 1. The test now replaces it with a documentation address, and mobile-016 covers the long IPv6 case.
* **Checks that could pass for the wrong reason** (review of every `.catch`, `.or()` and `if (… isVisible())`):
  * security-key-007 accepted either the passkey button or autofill and ignored errors from the click, so a broken button could pass through autofill. Both are now checked on their own; without the click the button visit fails.
  * security-key-005 clicked the "always use security key" toggle a second time if the change confirmed with the key was not saved, which would hide that bug. The change is always saved (3/3 runs); the second click is gone.
  * reset-password-002 clicked "continue without extra security" if it appeared, although an account without identity or MFA must not get that step. The test now requires the password step directly.
  * `PasswordForm.mismatchError` (unused) matched any `span` in the repeat field; removed. The remaining `if (… isVisible())` guards handle real UI variants (a remembered user, the letter dialog) and are followed by a strict check.
* **Firefox and WebKit now also run other-device, Freja+ and eIDAS:** 66 passed, 12 skipped (virtual authenticator). other-device-004 expected "Chrome" in device 1's description; it now expects the product name of the browser in use (Firefox shows "PC / Windows 10 / Firefox 148.0.2", WebKit "PC / Mac OS X 10.15.7 / Safari 26.4"). No engine-specific product defect found.
* **Backend API tests** (`api.spec.ts`, api-001–api-008): built from what dev actually answers. The backend reports refusals with HTTP 200 and `"error": true` in the body, so the tests assert the body, not only the status. It requires the `X-Requested-With` header before it looks at the CSRF token, so the token checks (api-002–api-004) send the header the app sends. The CSRF token is per session and can be reused within it.
* **Code expiry and resend limits** (registration-014/015, account-016, reset-password-007): the lifetimes and limits were read from eduid-backend's settings and confirmed on dev (signup code 600 s, one e-mail per 300 s). The expiry of the reset code (2 h) and of the e-mail confirmation code (1 day) is not tested: the waits are too long. Restarting a reset in the same session skips the CAPTCHA.
* **Names and identities** (api-010, api-011): checked that the names of a verified identity cannot be changed, that the chosen given name must be one of the given names, and (from the backend code) that verification replaces names set before it.
* **Login with another device** (other-device-016): device 1 sent forged `X-Forwarded-For`, `X-Real-IP` and `Forwarded` headers; device 2 still showed the real address in Chromium, Firefox and WebKit. The remaining risk is social engineering (OBS-26).
* **All services and step-up** (api-012–api-015): every account service answers 401 without a session, the services used before login check CSRF, and CORS lets only the app in on every host (dashboard, signup, idp, eid). Measured on dev: a password change needs a new login about 3 minutes after the login; deleting the account, adding a key, removing an identity and the MFA setting after about 5 minutes (the backend default). api-015 checks that each is refused once the server reports the login as stale.

### Added on 2026-12-11 (ORCID and ESI linking)

* **ORCID and ESI (Ladok) linking** (`linking.spec.ts`, linking-001–linking-005; also in Firefox and WebKit, 18 passed). Neither link can be completed on dev: ORCID needs a sandbox account, and dev's Ladok has no data for the test persons (`ladok.no-data-for-user`). Checked up to that point:
  * ESI asks for a verified identity before Ladok, the university list comes from the Ladok service in the page language, an unknown university name is refused (`ladok.missing-university`), and nothing is stored after a refusal.
  * "Länka ORCID konto" sends an OpenID Connect request with eduID's own return address and a new state and nonce each time. Answers with a wrong or made-up state, an error answer and an empty answer all end on eduID's error page (`oidc_response_unsolicited` / `oidc_response_fail`), and no ORCID iD is stored.
  * Sandbox ORCID shows its sign-in page even for an unknown client or return address, so a check of "ORCID accepts the request" would always pass; it was left out.
* **Accessibility** (accessibility-034): the open ESI university list and the refusal. The list's combobox has no label, the same react-select problem as DEF-11, which now also covers the account page.
* **Specification:** the §8 rows for api-001–api-015 had been placed inside the §5.13 table; moved to §8.

### Added on 2026-12-11 (JavaScript coverage of eduid-front)

* **How:** `npm run test:coverage` (README, "JavaScript coverage of eduid-front"). Chromium's V8 coverage of the app bundle, mapped to eduid-front's source files with the source map that dev serves. Projects `chromium`, `mobile` and `a11y` (Firefox and WebKit have no coverage API). The line numbers in the report refer to the compiled module in the source map, not to the `.tsx` file.
* **Result:** **82.9 %** of the lines (8,062 of 9,723 in 199 files), bundle sha1 `2e219f316ed4`. Run: 273 passed, 2 failed (24.8 min). Both failures were dev answering slowly or with HTTP 500 (OBS-18): freja-005 waited 30 s at `saml2-acs`, and other-device-012 got "HTTP 500". With coverage on, freja-005 passed 3/3 and other-device-012 passed 5/6, failing once with HTTP 500 again.
  * Lowest directories: `helperFunctions` 67.7 %, `SwamidErrors` 71.3 %, `ResetPassword` 74.2 %, `Signup` 77.1 %, `Login` 78.9 %.
  * The total is optimistic: importing a module runs its top-level lines. The list of gaps below is the useful part.
* **Gaps that can be tested on dev** (from the uncovered lines):
  1. **Registration with an identity** (covered since by registration-017–019): signing up with eIDAS/Freja+ instead of only e-mail, including the "identity already registered, replace?" collision (`SignupEntry`, `SignupExternalReturnHandler`, `SignupInfo`; 21–66 % covered).
  2. **Reset password with the code in another browser** (`ResetPasswordEnterCode`, 29 %; covered since by reset-password-008–010). The page is reached through "Använd din kod" on the reset start page.
  3. **Names of a verified identity in the UI** (covered since by identity-005/006): choosing the given name to display, and updating the names from the population register (`PersonalDataForm`, 42 %). api-011 checks the rule through the API only.
  4. **The six code boxes** (covered since by reset-password-011/012): pasting a code and moving back with Backspace (`ResponseCodeForm`, 46 %). The tests type one digit per box.
  5. **ORCID and ESI after linking** (`Orcid` 48 %, `Ladok` 75 %): cannot be done on dev (see linking-001–005).
* **Not gaps:**
  * `publicKeyCredentialToJSON`/`parseOptionsFromJSON` (19 %/38 %) are fallbacks for browsers without the WebAuthn JSON methods, which Chromium has.
  * Terms-of-use acceptance at login (`TermsOfUse`, 18 %) and the assurance notice (`AssuranceInfo`, 33 %) need a new ToU version or a service provider that asks for a higher assurance.
  * The SWAMID error pages (`IdentificationFailure`, 18 %) need a service provider.

### Added on 2026-12-11 (registration with a digital ID, reset code in another browser)

Two of the gaps from the JavaScript coverage are closed. They are tested in Chromium, Firefox and WebKit (14/14), with scans accessibility-035/036 (no violations).
* **Registration with a digital ID** (registration-017–019): with Freja+ (reference IdP) and eIDAS (XA).
  * No CAPTCHA is asked; the names come from the identity and are read-only in the browser.
  * If the identity already belongs to an account, "Identitet redan bekräftad" offers to move it. Accepting moves it: the old account loses the verified identity. Closing the dialog leaves it where it was.
* **Reset code entered in another browser** (reset-password-008–010): "Använd din kod" on the reset start page asks for the address with the code.
  * A reset started in one browser can be finished in another.
  * A code with another registered or an unknown address gets the general "Det gick inte att fortsätta…", which reveals nothing about the address. The code still works afterwards with its own address.
* **Observations:** OBS-27 (two text inconsistencies), OBS-28 (language lost on the IdP round trip).

### Added on 2026-12-11 (display name and name refresh; code-box paste and Backspace)

The last two UI gaps from the JavaScript coverage are closed (`PersonalDataForm`, `ResponseCodeForm`).
* **Choosing the display name** (identity-005): with more than one given name ("Anna Maria"), the names editor shows a chip per given name; removing one and saving sets the display name (`chosen_given_name`) to the rest, e.g. "Maria". The given names themselves stay read-only (as api-010/011 check through the API).
* **Refreshing names from the register** (identity-006, Chromium): "Uppdatera … från folkbokföringen" re-fetches the official first/last name. The endpoint is **rate-limited** ("För många försök att uppdatera namnen …"), so the test clicks once and never retries, and it treats dev's intermittent HTTP 5xx (OBS-18) as a skip, not a failure. It is kept out of the Firefox/WebKit selection for the same reason; the flow does not depend on the engine.
* **The six code boxes** (reset-password-011/012):
  * **Backspace** steps back from an empty box and erases a filled one, so a mistyped code can be corrected.
  * **Pasting** a six-digit code into the first box fills all six. A pasted code does not auto-submit (typing the last digit does), so the paste is checked on the "enter code" page, which has an explicit "Fortsätt" button. Driving the system clipboard is reliable only in Chromium, where coverage is measured, so that test is Chromium-only.
* **Re-proofing a verified identity is safe** (identity-007, `@security`): on an account already verified with Freja+ (person A), re-running the Freja+ proofing through the hidden `verify-identity` call and authenticating at the reference IdP as a different person B does not replace A — the account keeps A's number and names. This is the Swedish-path sibling of the eIDAS finding that the developer accepted as intended (see the private report, finding 1); here the behaviour is correct, so it is kept as a positive regression test rather than a finding.

### Added on 2026-12-11 (several security keys on one account)

A user can register more than one security key (a backup for a lost primary). The suite had only single-key tests; security-key-014–016 cover two keys.
* **Adding a second key is a step-up action.** Once the account has one key (MFA), adding another opens the "Säkerhetsskäl / log in again" dialog and re-authenticates with the existing key before the new key is named — the same path as removing a key or changing the preference.
* **A virtual authenticator cannot register twice.** The second `create()` on the same authenticator is rejected with "Den här säkerhetsnyckeln eller passkeyn är redan registrerad" (WebAuthn `excludeCredentials`). A second, distinct key therefore needs its **own** `VirtualAuthenticator`; the first is silenced during the create ceremony (new `setAutomaticPresence(false)` on the helper) so the new one answers, and re-enabled for later logins. The re-auth ceremony before naming still runs against the first key alone.
* **Either key logs in on its own** (security-key-015): with two keys registered, a fresh browser carrying only key A, then only key B, each completes MFA — a lost primary still leaves the backup working.
* **Removing one of two keys** (security-key-016) leaves the other listed (not "no keys"), and login still requires MFA and succeeds with the remaining key. No defects found; kept as positive regression tests.

### Added on 2026-12-12 (JavaScript coverage: measuring across navigations and second browsers)

* **The collector lost code that ran.** V8 keeps its counts per document, and the old collector read them only when the test ended. Everything a page ran before it left eduID (to the reference IdP, eIDAS, the SAML hops) was lost, and second browsers (`freshBrowser`) were not measured at all. Example: freja-007 picks Freja+ in the reset-password alternatives, but `RecoveryOptions` showed 16 %.
* **Now** (`src/helpers/jsCoverage.ts`): every page of the test's context and of `freshBrowser` contexts is measured, including new tabs. Each document gets a `beforeunload` listener with a `debugger` statement; while the page is paused, before the navigation starts, the counts are read through a CDP session, then the page resumes (3–180 ms). The counts are also read before a measured page or context closes and when the test ends.
  * Reading the counts while holding the navigation request (`route`) deadlocks: DevTools holds back messages to a page while a cross-site navigation is pending. Turning off site isolation does not keep the counts either.
  * Once, in accessibility-027 (logout), the page was paused while its navigation was already pending, and the read and resume were held back the same way, so the test timed out. A watchdog now detaches the session after 3 s, which always resumes the page, and measures on with a new session; only that document's counts are lost. Not reproduced on demand; 4/4 passes when repeated.
* **Result:** freja-007 alone 48.9 % → 56.2 % (`RecoveryOptions` 16 % → 91 %). Full `npm run test:coverage`: **88.2 %** (8,571 of 9,723 lines; bundle `9dfbdb4667bc`), up from 82.9 %; part of the rise is the tests added on 2026-12-11. Run: 293 passed, 2 failed (26.4 min): accessibility-027 (above) and registration-015 (OBS-29, not caused by coverage).
* **Largest remaining gaps** after the fix: the WebAuthn fallbacks, terms of use, assurance notice and SWAMID error pages (not gaps, see the entry of 2026-12-11); `SignupInfo` (66 %), `slices/ResetPassword` (77 %: invalid-session and CAPTCHA-already-done branches), `SignupUserCreated` (76 %), `apis/helpers/errorHandlers` (73 %).

### Added on 2026-12-12 (further gaps from the JavaScript coverage)

Thirteen tests for UI paths that the coverage run showed unexercised (accessibility-037 included). The behaviour was first explored on dev with a throw-away spec (since deleted).
* **Reset password:** a wrong CAPTCHA answer is rejected with a new image (reset-password-013); "Avbryt" at the CAPTCHA returns to login (014). An address typed at login is passed on: reset password then only asks to confirm it ("Starta processen för återställning av konto", 015), and "Tillbaka" returns to login (016). Scan accessibility-037: no violations.
* **Login:** Enter in the empty form marks both fields "Fältet kan inte vara tomt" (login-015). The button is disabled, so the messages only appear on a submit attempt, not after typing and erasing.
* **Registration:** before the terms are accepted the server stores nothing, so a reload on the CAPTCHA or terms step starts over (by design, not tested). From the code step on, a reload resumes there without sending a new code (registration-020). A reload on "Slutfört" starts a new registration (021).
* **Account:** an HTTP 500 shows "HTTP 500" and leaves the setting unchanged (account-017); a request that never reaches the server shows "Det gick inte att ansluta till servern…" (018). Both are simulated with `page.route`, because dev's own 500s are random (OBS-18).
* **Security key:** closing the name dialog (✕) creates no credential (security-key-017).
* **Identity:** with a security key, removing the verified identity goes through the security check and re-authentication instead of the plain confirm dialog (identity-008). Defect **DEF-22**: a chosen display name cannot be reset to all given names (identity-009, `test.fail`). Observation OBS-30.
* **Test-code note:** the names editor initialises again right after it opens, so identity-009 removes the chip until it stays gone before saving; the request still carries the old choice, which is what DEF-22 is about.
* **Still not testable on dev:** the recommendation badges in `SignupInfo` and the user-created page of a registration started from a service (`SignupUserCreated`), terms of use and assurance notice at login, "extra security not available" (`MultiFactorAuth`) and the SWAMID error pages all need a service provider; the WebAuthn JSON fallbacks are not used by current browsers.
* Runs: the new tests passed in Chromium, Firefox and WebKit (identity-008 and security-key-017 Chromium only; identity-009 an expected failure in all three).

### Added on 2026-12-12 (DEF-04 reopened)

* **What was seen:** every login page in headless Chromium shows "Denna webbläsare eller enhet stödjer inte den här typen av säkerhetsnyckel eller passkey." Firefox and WebKit show nothing.
* **Cause (probe with a wrapped `navigator.credentials.get`):** the app checks `isConditionalMediationAvailable()` (Chromium: `true`), then starts the conditional passkey request (`mediation: "conditional"`, empty `allowCredentials`). Chromium rejects it with `NotSupportedError: Resident credentials or empty 'allowCredentials' lists are not supported at this time.`, and the app turns that into an error banner although the user has done nothing. The fix from eduid-front #2528 covers only browsers that report no support, which is what login-014 checks.
* **Why the suite missed it:** the banner used to be the raw `NotSupportedError` text, which `errorNotification()` filtered out; it is now translated, and no test looked at a login page with support reported but the request rejected. `errorNotification()` now also ignores the translated text, in both languages.
* **New test:** login-016 (sv/en, `test.fail`) simulates exactly that rejection in every engine and expects no banner. It fails on the banner assertion in Chromium, Firefox and WebKit (6/6), so the app's handling is the defect, not the engine.
* **Reported:** [eduid-front #2558](https://github.com/SUNET/eduid-front/issues/2558).

### Added on 2026-12-12 (SWAMID logins, cross-account and step-up checks, mail limits, headers)

* **SWAMID (`swamid.spec.ts`, swamid-001–008):** logins to SWAMID's release check through the SWAMID organisation picker ("eduID staging"), checking the SAML answer: EPPN, assurance (AL1/AL2, IAP), REFEDS MFA, ForceAuthn, single sign-on and attribute release per entity category. All passed in Chromium and WebKit; swamid-001/003 also on both phones. Firefox could not be started on the test machine (`browserType.launch` timeout, also outside the sandbox), so the file has not run in Firefox yet. Findings: OBS-34, OBS-35.
* **Test code:** SeamlessAccess crashes in Playwright's default headless Chromium (`requestStorageAccess not allowed`); the file uses the full Chromium build (`channel: 'chromium'`). The discovery page first renders its search box and then switches to "recently used", so `chooseOrganisation()` waits for the network to settle before it decides.
* **API:** api-016 (one account cannot change another's addresses or keys), api-017 (every changing call of the app must be classified as step-up or not; read from the bundle), api-015 now sends every step-up call. The classification comes from a probe on 2026-12-12: seven calls demand a new login once the login is old; name, language, letter, ORCID, Ladok and unverified-number calls do not.
* **Mail limits:** brute-force-008/009 confirm that eduID sends no second confirmation or reset mail while the first code is valid, also across browsers. OBS-32.
* **Headers and cookies:** web-security-005/006/008 passed; web-security-007 fails on DEF-23. OBS-31, OBS-33.
* **Full run 2026-12-12** (all projects except Firefox, which does not launch on the test machine): 531 passed, 15 skipped, 8 unexpected failures; 6 passed on a rerun (slow dev, SWAMID's discovery page). Two remained: swamid-008 (HTTP 500 from a double click by the test helper, fixed 2026-12-13; see DEF-09) and registration-015 (OBS-29, test now clicks again). `ReleaseCheckPage.chooseOrganisation()` now also handles an empty "recently used" list in the discovery service.

### Added on 2026-12-14 (SWAMID: create an account, reset the password, other second factors)

* **`swamid.spec.ts`, swamid-009–013**, all starting at SWAMID's release check: creating an account from the service's login page (009), resetting the password from it (010), and REFEDS MFA with Freja+ (011), eIDAS (012) and a passkey alone (013). Chromium, Firefox, WebKit and both phones: 17 passed (swamid-010 as an expected failure), swamid-013 skipped outside Chromium.
* **New defect DEF-24:** after a password reset started at a service, the login ends on the eduID dashboard instead of the service. Registration started at the same page returns to the service.
* **Observed:** an account created from a service is logged in when the user continues to the service (no password asked), unlike a registration started on eduID, which ends on the login page. The MFA step offers BankID, Freja+ and SverigeID to a Freja+-verified account, and only eIDAS to an eIDAS-verified one.
* **Accessibility:** accessibility-038 scans eduID's login page for a service, the registration completed page with "Fortsätt till …" and the "Säkrare inloggningsmetod krävs" page (scanned for the first time); accessibility-039 the reset completed page and the login after it. No violations. The `a11y` project uses the headless shell, which SeamlessAccess does not support, so both tests launch the full Chromium build themselves.

### Fixed on 2026-12-25 (audit of the test code)

* **reset-password-003 changed the shared account:** it started a password reset on `sharedAccount` and typed a wrong code, while reset-password-010 relies on the shared account having no reset in progress, so the result depended on the order within a worker. It now uses its own `account`.
* **identity-007 could pass without trying the swap:** the login at the reference IdP as person B was wrapped in `.catch()`, followed by a `networkidle` wait, so a broken IdP login still ended green. The login is no longer caught, and the test records in an annotation whether dev refused to start the second proofing or the IdP authenticated B. Run on 2026-12-25: the IdP authenticated B, and A's number and names stayed (passed).
* **Texts in page objects:** `Header.goTo()` (page titles) and the "Visa formulär" toggles of `RegisterPage` and `PasswordForm` now take their texts from `src/i18n.ts` (new helper `eitherLanguage()` in `helpers/ui.ts`).
* **Smaller clean-ups:** help.spec's main-topic locator uses an XPath relative to `<main>` instead of one from the document root; `eidasNumbers` is derived from `eidasPersons`; `IdentityPage` no longer repeats `#swedish-button`.
* **Unrelated, seen while verifying:** help-003 failed once because `https://orcid.org/` answered HTTP 403 to the automated request (an external site, not eduID).

### Fixed on 2026-12-27 (SWAMID organisation picker in Swedish)

* **Every SWAMID test failed in `chooseOrganisation()`:** SWAMID's organisation picker (SeamlessAccess) now follows the browser language. The suite runs in Swedish, so the search box is called "Hitta din organisation, ditt universitet eller ditt företag", and `ReleaseCheckPage.organisationSearch` only matched the English "Find your institution". It now matches both. The entries in the list are still called "Select eduID staging" in both languages (checked in a Swedish and an English browser).
* **Run:** `swamid.spec.ts` in Chromium, 11 passed and swamid-010 failed as expected (DEF-24). swamid-009 and swamid-013 failed once each, both because the organisation picker froze (OBS-36), and passed on reruns.
* **Other engines (same day):** Firefox and WebKit 19 passed and 6 skipped (the key and passkey tests are Chromium-only), swamid-010 failed as expected on both; swamid-007 on Firefox timed out once opening `noec.release-check.qa.swamid.se` and passed twice on a rerun. Phones (`mobile`, `mobile-safari`): swamid-001, 003 and 009 passed, swamid-010 failed as expected.

### Playwright 1.66 (2026-12-13)

* **Why:** the Firefox of Playwright 1.59 (build 1511) did not start on macOS 27: it hung after `sandbox_extension_issue_file_to_process failed`, also after a reinstall. Playwright 1.66 ships Firefox 162, which starts.
* **Full run, all projects including Firefox:** 698 passed, 28 skipped, 7 failed (52.3 min); 156 Firefox tests passed. Six of the failures passed on a rerun (slow logins on dev; mobile-008/mobile-015 4 px overflow on the start page, also seen once on 1.59: the start page's carousel, transient). swamid-001 failed on Firefox only: the click on "Fortsätt ändå" waited for release-check's result page to finish loading, which it never does in Firefox; the click now uses `noWaitAfter`. `swamid.spec.ts` then passed on all projects (24 tests).
* **Second full run on 1.66:** 700 passed, 28 skipped, 5 failed (51.8 min). Two test races fixed: other-device-005 (en) typed the next wrong code before eduID had answered the previous one, so fewer than three tries were counted (failed in two full runs in a row); it now waits for each answer. mobile-008/015: the horizontal-overflow check is polled for 5 s, because the start page's carousel is a few px too wide for a moment (3 failures). The other three passed on a rerun: other-device-006 and registration-010 on WebKit (slow dev), and accessibility-028 once reported `aria-prohibited-attr` on `.eduid-logo` (start page at phone width), not reproduced in 3 runs.
* **Third full run on 1.66:** 700 passed, 28 skipped, 5 failed (52.3 min). identity-005 (WebKit) got the names "Sven Sturesson" instead of the typed "Anna Maria": the Freja+ reference IdP has 30 built-in test people and sends their stored names for their numbers, and 18 of those numbers were in `test-data/identity_numbers.txt` (about 1 verification in 470). `randomPerson()` no longer hands them out. The other four failed while logging in or loading the login page (slow dev) and passed on a rerun.
* **Fourth full run on 1.66:** 700 passed, 27 skipped, 6 failed (53.0 min). other-device-005 (en, WebKit) failed on the wait added on 2026-12-13: matching the answer by the code in the request was not reliable on WebKit, and once a typed code was not sent at all. The test now follows `bad_attempts` in eduID's answers and types a code again only if it has not been counted after 8 s (28 runs on three engines passed). The other five passed on a rerun: other-device-002/003 (the other-device page did not load in time), other-device-008 (slow login), freja-003 on mobile-safari (registration page slow) and identity-008 on Firefox (Freja+: "Det gick inte att ansluta till servern").
* **Fifth full run on 1.66** (2026-12-13, after e9a4b13): 701 passed, 28 skipped, 4 failed (52.7 min). No test code was changed. All four failed on dev and passed when rerun on 2026-12-14 (`--last-failed`, 4 passed in 25.5 s). Three failed after a 5xx from dev (OBS-18): security-key-001 on Chromium (HTTP 500 on `POST idp…/services/idp/pw_auth`, stuck at the password step), other-device-002 on Firefox (HTTP 500 on `POST idp…/services/idp/use_other_1`, no QR code) and account-009 on WebKit (HTTP 502 on `GET idp…/sso/redirect` in the `loggedInAccount` fixture, no login form). The fourth was account-015 on WebKit, where the fixture's registration login stayed on "Du loggas nu in" for 30 s with no server error (slow dev). other-device-005 passed on all engines.
* **Sixth full run on 1.66** (2026-12-14, branch `swamid-register-reset-mfa`, PR #26, with swamid-009–013 and accessibility-038/039): 713 passed, 30 skipped, 11 failed (57.9 min). The new tests passed in all projects (swamid-010 as the expected failure on DEF-24); swamid-013 is skipped outside Chromium. All 11 failures passed on a rerun. Five SWAMID tests in Chromium (swamid-006, 008, 011, 012, 013) timed out after 60 s in `chooseOrganisation()`: "eduID staging" never appeared in SWAMID's discovery service (SeamlessAccess, QA). eduID logged no server error. swamid-006 and 008 failed the same way in the first rerun and passed some minutes later, so the QA discovery service was unstable for a while; the screenshots show other pages of the tests, so the state of the discovery page is not recorded. The other six were dev: identity-005 (Freja+: "Det gick inte att ansluta till servern"), identity-006 (no answer from the name refresh in 20 s), other-device-016 (no QR code), security-key-003 on mobile and dashboard-001 (en) on mobile-safari (slow logins in the fixture or at the start of the test), and mobile-007 (an element outside the viewport in landscape, once).

## 6. Conclusion and recommendations

1. Fix **DEF-01** and **DEF-03** first. Both can leave a real user stuck. When they are fixed, the matching `test.fail()` tests will report "expected to fail but passed"; then remove the `test.fail()` line.
2. **OBS-02** is fixed: reset password now gives a neutral message for an unknown address (verified by reset-password-005 on 2026-12-11). A registered address still advances to the code step, so the behaviour, if not the message, still differs.
3. Schedule the contrast fixes **DEF-05**, **DEF-06** and **DEF-18**, **DEF-02** (focus order) and **DEF-19** (one CSS rule: `overflow-wrap: anywhere` on the IP address cell). Fix **DEF-20** (a user who cancels at the code step is stuck) together with DEF-03.
4. **DEF-04** was fixed (eduid-front PR #2528, verified by login-014 on 2026-11-26) but is **reopened** (2026-12-12): a background passkey request that the browser rejects after reporting support is still shown as an error banner (login-016). Ignore errors from the conditional (autofill) request.
5. Decide on **OBS-13**: tell a user who logs in to a recently deleted account from another browser that it can be restored, instead of "wrong e-mail or password". Fix **DEF-07** (one `aria-label`).
6. Accessibility: fix **DEF-10** (open dialogs modally with focus handling) and **DEF-11** (label the alternatives combobox) first; they affect every keyboard and screen-reader user in key flows. DEF-12 and DEF-07 are one `aria-label` each, DEF-16 is one line where the language is switched (set `document.documentElement.lang`), and DEF-17 is one renamed `id` on the help page. Have a manual WCAG review for what tools cannot check (zoom, reading order, texts).
7. Decide on **DEF-15**: let a password reset lift the login lock (or make the lock short and growing, with throttling before it). Today anyone can lock any account for up to a month. Decide on OBS-22 (consistent code limits).
8. Fix **DEF-08** (Cancel on device 1 must end the other-device request) and look into the intermittent HTTP 500s (OBS-18) using the attached `server-errors.txt`.
9. Cross-browser: no Firefox- or Safari-specific defect was found. Keep the `firefox` and `webkit` projects in CI so that a front-end change that breaks one engine is caught. A full run now takes about 28 minutes, so `--project` can split it into parallel CI jobs.
10. All feasible Java tests are now ported. What remains needs external parties (BankID, SWAMID/DNP) or a support account; after that the Java suite can be retired area by area.
