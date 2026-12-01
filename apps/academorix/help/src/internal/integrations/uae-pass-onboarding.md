# UAE PASS onboarding — submission pack (Initiation phase)

Reply to the UAE PASS Onboarding Team (Digital Dubai Authority). Two channels → two sets:
**Channel A — Academorix Console (website)** and **Channel B — Academorix (mobile app, iOS + Android)**.
Feature requested: **Authentication only** (no Digital Signature, no eSeal, no Data Sharing in this phase).

Before sending: download the official **Authentication questionnaire** and **Authentication mockup template**
from docs.uaepass.ae → Onboarding → Initiation phase → step 4 → Authentication folder, and fill them from
the answers below (one copy per channel). File names:

- `Authentication Questionnaire (Website - Academorix Console).docx`
- `Authentication Questionnaire (Mobile App - Academorix).docx`
- `Authentication Mockups (Website - Academorix Console).<ext>`
- `Authentication Mockups (Mobile App - Academorix).<ext>`

---

## 1. Technology used (paste into the email)

| | Channel A — Website | Channel B — Mobile app |
|---|---|---|
| Name / URL | Academorix Console — https://console.academorix.com | Academorix — App Store / Google Play (`app.academorix.mobile`) |
| Users | Academy owners, administrators, coaches and front-desk staff | Parents/guardians, adult athletes and coaches |
| Front end | React 19 single-page app (TypeScript, Vite, React Router 7), served from Cloudflare | React Native (Expo, TypeScript) — native iOS and Android builds |
| Back end (shared) | TypeScript / Node.js on Encore (managed cloud), PostgreSQL | same back end |
| Authentication server | Our own OpenID Connect / OAuth 2.0 client in the back end (Better Auth), server-side code exchange — the client secret never reaches a browser or device | same; the app opens UAE PASS (app-to-app when the UAE PASS app is installed, otherwise the UAE PASS web login) and returns to `academorix://` |
| Existing sign-in methods | Email + password, passkeys, Google, Apple, Microsoft; two-step verification | same |

## 2. Questionnaire answers (fill the template fields with these)

**Organisation:** Figentra / Academorix (private entity) — trade licence: _attach_ · technical contact: _name, email, mobile_ · business contact: _name, email, mobile_.

**Service description:** Academorix is a management platform for sports academies in the UAE: athlete
registration, schedules and attendance, safe child pickup, invoices and payments, documents and consents, and
communication between academies and families. UAE PASS lets academy staff and parents sign in with a verified
identity, so academies know the adult responsible for a child is who they say they are.

**Why UAE PASS:** verified identity for adults who handle children's data (safeguarding), fewer passwords,
correct legal names in English and Arabic on registrations, invoices and consents.

**Feature:** Authentication (login), **web** channel uses `acr_values=urn:safelayer:tws:policies:authentication:level:low`;
**mobile** channel uses `urn:digitalid:authentication:flow:mobileondevice` when the UAE PASS app is installed, the web flow otherwise.

**Scope:** `urn:uae:digitalid:profile:general`.

**User types accepted:** SOP2 and SOP3 (Emirates ID verified) for full access. SOP1 users are asked to upgrade
their UAE PASS account (we show the official message; no partial access).

**Attributes requested and why:**

| Attribute | Why |
|---|---|
| `uuid` / `sub` | stable link between the UAE PASS account and the Academorix account |
| `fullnameEN`, `fullnameAR`, `firstnameEN`, `lastnameEN`, `firstnameAR`, `lastnameAR` | verified legal name on registrations, consents and invoices (not editable by the user) |
| `email`, `mobile` | account contact and matching an existing account (after the user confirms) |
| `idn` | prevent duplicate accounts for the same person; stored encrypted, never shown in full |
| `nationalityEN` / `nationalityAR`, `gender` | academy registration forms (pre-filled, not editable) |
| `userType` | apply the SOP rule above |

**Data handling:** stored in our identity service only; Emirates ID number encrypted at rest and kept as a salted
hash for duplicate checks, never logged, never sent to the app or browser (masked to the last 4 digits when shown);
used only for the purposes above; deleted when the account is deleted; data hosted on our managed cloud.
Children never sign in with UAE PASS — only adults.

**Logout:** signing out of Academorix also redirects to the UAE PASS logout endpoint.

**Redirect URIs (staging / production — final values confirmed during development):**
- Website: `https://staging.api.academorix.com/…/callback/uaepass` · `https://api.academorix.com/…/callback/uaepass` (Better Auth 1.7 serves generic-OAuth providers on the core `callback/:id` route)
- Logout return (16.4): the console's `/sign-in` page on each environment's console host — the console sends the browser to `/idshub/logout?redirect_uri=<console>/sign-in` after a UAE PASS session ends.
- Mobile app: the same back-end callback, which then returns to the app via `academorix://auth/callback` (iOS `LSApplicationQueriesSchemes`: `uaepass`, `uaepassstg`; Android package queries: `ae.uaepass.mainapp`, `ae.uaepass.mainapp.stg`).

**Expected volume:** _estimate_ (e.g. 2,000 users in year 1). **Target go-live:** _date_.

## 3. Workflow (Appendix B) — journeys we use

From the use-case guidelines we use **Login with UAE PASS**, **Link an existing account**, and **Register with UAE PASS**:

```mermaid
flowchart TD
  A[Sign-in screen: Sign in with UAE PASS] --> B[UAE PASS login\napp-to-app or web]
  B -->|cancel / error| A
  B --> C{SOP level}
  C -->|SOP1| U[Message: upgrade your UAE PASS account\nto a verified account] --> A
  C -->|SOP2 / SOP3| D{Academorix account linked\nto this UAE PASS uuid?}
  D -->|yes| H[Signed in: dashboard]
  D -->|no| E{Existing verified Academorix account\nwith the same email or mobile?}
  E -->|yes| F[Confirm: link this UAE PASS account\nto your Academorix account\nafter signing in once with existing method] --> H
  E -->|no| G{Invited by an academy?}
  G -->|yes| R[Registration form pre-filled from UAE PASS\nname, EID, email, mobile — not editable;\nuser completes the remaining fields] --> H
  G -->|no| N[Message: ask your academy for an invitation\nAcademorix accounts are created by academies] --> A
  H --> L[Sign out → Academorix sign-out\n+ UAE PASS logout endpoint]
```

Rules we follow: UAE PASS data is not editable in registration or profile; an unverified (SOP1) UAE PASS account is
never linked to a verified local account; new UAE PASS users are not asked to create a password.

## 4. Mockups (official template only) — screens to include, per channel

1. Sign-in screen with the official **Sign in with UAE PASS** button (EN and AR, light and dark).
2. UAE PASS redirect / app-to-app hand-off (mobile) and the web login page.
3. SOP1 "upgrade your account" message.
4. Link existing account confirmation.
5. Registration form pre-filled from UAE PASS (locked fields marked).
6. "Ask your academy for an invitation" message.
7. Profile / Settings → Security showing "Verified with UAE PASS" and Unlink.
8. Sign-out.

## 5. Assessment and go-live (row 16.8)

UAE PASS runs two assessments: **staging** (our build against `stg-id.uaepass.ae` with the staging credentials) and
**production** (after go-live, against `id.uaepass.ae`). Download the official **assessment checklist** and the
**Go-Live form** from docs.uaepass.ae → Onboarding → Assessment / Go-live; the checklist is authoritative, the
table below maps each scenario we expect to it to the code and the recording to make.

### 5.1 Pre-assessment gate — code that must be in staging first

| Must be true | Where | Status (2026-11-10) |
| --- | --- | --- |
| Provider on only when both `UaePassClientId` and `UaePassClientSecret` are set; staging and local use `stg-id`, the `production` environment uses `id.uaepass.ae` | `services/platform/identity/accounts/src/modules/identity/services/uae-pass.service.ts` (`uaePassOAuth`, `uaePassHost`) | done (16.3) |
| `idn` (Emirates ID) never copied out of userinfo | `mapUaePassProfile` | done (16.3) |
| Mobile app-to-app hand-off (`uaepass` / `uaepassstg` schemes, Android packages) | `apps/academorix/mobile/app.config.ts` (`withUaePass`), `apps/academorix/mobile/src/functions/uae-pass.function.ts` | done (16.5) |
| Official **Sign in with UAE PASS** button (EN/AR, light/dark), link/unlink in Settings → Security, sign-out also calls the UAE PASS logout endpoint | console (`apps/academorix/landing` is the marketing site, no sign-in) | done (16.4) except the official button artwork: the fingerprint glyph in `apps/academorix/console/src/components/auth/uae-pass-button.tsx` stands in until the owner downloads the asset from docs.uaepass.ae |
| SOP1 (unverified) account shows the "upgrade your UAE PASS account" message and is never linked or signed in | `gateUaePassProfile` in `services/platform/identity/accounts/src/modules/identity/services/uae-pass.service.ts` (callback answers `error=uaepass_sop1`); console sign-in and Settings → Security show the `identity.uaePass.sop1.*` message; mobile helper `uaePassRefusalNotice` | done (16.4) |
| `ui_locales` follows the user's language (EN/AR) | surfaces send `uaePassAuthorizationParams(locale)`; `uaePassRequestPlugin` keeps `ui_locales` (en / ar) and `acr_values` only | done (16.4) |

Do not book the staging assessment until every row above is done and deployed to staging.

### 5.2 Scenarios to record (staging, one video each, both channels)

Record on staging (`https://staging.console.academorix.com` and a staging build of the app) with a **test**
UAE PASS staging account — never a real person's account; blur nothing that shows a real Emirates ID because none
should appear. One screen recording per scenario, file name `<channel>-<nn>-<scenario>.mp4`.

| # | Scenario | Channel A (console) | Channel B (app) |
| --- | --- | --- | --- |
| 1 | Sign in with UAE PASS, linked account → dashboard | ✓ | ✓ (app-to-app with the UAE PASS staging app installed) |
| 2 | Same, UAE PASS app not installed → web login fallback | — | ✓ |
| 3 | User cancels on UAE PASS → back on our sign-in screen, no error page | ✓ | ✓ |
| 4 | SOP1 account → "upgrade your account" message, not signed in | ✓ | ✓ |
| 5 | Link UAE PASS to an existing account (signed in first with the existing method) | ✓ | ✓ |
| 6 | Unknown UAE PASS user, no invitation → "ask your academy for an invitation" | ✓ | ✓ |
| 7 | Invited user registers with UAE PASS; UAE PASS fields shown read-only | ✓ | ✓ |
| 8 | Settings → Security shows "Verified with UAE PASS"; unlink | ✓ | ✓ |
| 9 | Sign out → signed out of Academorix and UAE PASS (next sign-in asks for UAE PASS again) | ✓ | ✓ |
| 10 | Arabic UI: button, messages and the UAE PASS page in Arabic | ✓ | ✓ |

### 5.3 Go-live steps (owner)

1. Pass the staging assessment; submit the **Go-Live form** (redirect URIs below, both channels).
2. Receive production credentials; set them — names only, values never in a file or chat:
   `encore secret set --type production UaePassClientId` and `… UaePassClientSecret` (see
   `apps/academorix/help/src/internal/runbooks/integrations-and-secrets.md`). Deploy prod.
3. Production assessment: repeat scenarios 1, 3, 9 on `https://console.academorix.com` and the store build.
4. Record the UAE PASS **service-desk contact** (team name, email, portal link — no personal phone numbers) in
   the owner-actions rows of `cbc6fc6270:docs/history/REMAINING-TASKS.md` section 18.

Redirect URIs to register: `https://staging.api.academorix.com/auth/oauth2/callback/uaepass` (staging) and
`https://api.academorix.com/auth/oauth2/callback/uaepass` (production) — Better Auth generic-OAuth callback,
provider id `uaepass`.

Backlog: `cbc6fc6270:docs/history/REMAINING-TASKS.md` section 16 (16.1 onboarding, 16.2 ADR, 16.3–16.5 build, 16.8 assessment).
