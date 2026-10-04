# App Store submission checklist: Academorix 1.0 (iOS)

The listing is config as code in `apps/mobile/store.config.json` (EAS Metadata). This page lists
every App Store Connect field and step for the first submission and marks who does it:

- **push**: set by `eas metadata:push` from `store.config.json`
- **build**: comes from the binary (`app.json`) or the EAS build/submit pipeline
- **manual**: a person does it in App Store Connect (EAS Metadata has no field for it)

App: Apple ID `6818081943`, bundle id `app.academorix.mobile`, Team `X9L33G82W3`. Release runbook:
`docs/MOBILE-RELEASE.md`. Privacy label answers: `apps/mobile/store/APP-PRIVACY.md`.

## 0. Blockers (fix before Submit for Review)

- [ ] **In-app account deletion (guideline 5.1.1(v)). Not built.** No mobile screen, no API
      (`docs/BACKLOG.md` 4.5, `docs/PENDING-TASKS.md` 9). Accounts are created by the academy, not
      in the app, but reviewers still routinely ask for a way to delete the account from inside the
      app. Build it (for example Settings → Account → Delete account, with confirmation, a
      server-side deletion or deletion request, and sign-out). Then add this line to
      `apple.review.notes` in `store.config.json`, under "WHAT TO TRY": `- Account deletion:
      Settings → Account → Delete account.` (use the real path).
- [ ] **Review contact.** In `store.config.json` → `apple.review`, fill `firstName`, `lastName`
      and `phone` (`+971 …`). They are left blank on purpose: `eas metadata:lint` / `push` fail
      until they are filled, so a placeholder can never reach Apple. `email` is set to
      `hello@academorix.com`; change it if review mail should go elsewhere.
- [ ] **Demo account.** Create a guardian account in a dedicated review academy on **production**
      (fictional children, upcoming sessions, an open invoice, a document to sign, a pickup person).
      Put the email in `apple.review.demoUsername`. **Do not commit the password.** Type it in App
      Store Connect → the version → App Review Information → Sign-In Information → Password, after
      the push. (EAS would push `demoPassword` from the file, which is why it is not in the file.)
      Keep the account working for the whole review.

## 1. Listing (per locale: en-US, ar-SA)

| Field | Who | Status |
| --- | --- | --- |
| Name (title, ≤ 30) | push | done in config |
| Subtitle (≤ 30) | push | done in config |
| Promotional text (≤ 170) | push | done in config |
| Description (≤ 4000) | push | done in config |
| Keywords (≤ 100 total) | push | done in config (en 96, ar 99 characters) |
| What's New / release notes | push | done in config. Apple ignores this for a first version; it shows from 1.0.1 on. |
| Marketing URL | push | `https://academorix.com` / `https://academorix.com/ar` (both 200) |
| Support URL | push | `https://academorix.com/contact` / `…/ar/contact` (both 200; `hello@academorix.com`). There is no `/support` page (404). |
| Privacy Policy URL | push | `https://academorix.com/legal/privacy` / `…/ar/legal/privacy` (both 200) |
| Privacy Choices URL | — | optional, not set |
| Copyright | push | `2026 Figentra Technologies FZ-LLC` (entity name from the legal pages) |
| Primary language | manual | App Information → Primary Language: **English (U.S.)**. Add **Arabic** as a localization before pushing, or the push creates it. |
| Arabic name rule | — | Title keeps "Academorix" in Latin. The Arabic name أكاديموريكس is still a Brand System [TBD] (`brand-kits/academorix/ARABIC-REVIEW.md`); it is used **only** as an ar-SA keyword. Drop it from the keywords if the brand review rejects it. |
| Screenshots | manual | see §2 |
| App Preview videos | manual | optional |

## 2. Screenshots (manual upload; EAS Metadata does not upload images)

Required sets, per locale (en-US and ar-SA; Arabic screenshots should show the app in Arabic, RTL):

| Display | Size (portrait, px) | Devices | Required? |
| --- | --- | --- | --- |
| iPhone 6.9" | 1320 × 2868 (or 1290 × 2796) | 16/17 Pro Max, 15 Pro Max | **Yes** (Apple scales it down for smaller iPhones) |
| iPhone 6.5" | 1284 × 2778 (or 1242 × 2688) | 11 Pro Max, XS Max | Only if no 6.9" set is uploaded. Upload it anyway if you want a set tuned for older phones. |
| iPad 13" | 2064 × 2752 (or 2048 × 2732) | iPad Pro M4 / 12.9" | **Yes**, because `supportsTablet: true` |

- 1 to 10 per set; 3 to 5 is enough. Suggested order: family Home (next session) → safe pickup
  code → coach register → schedule → invoices → documents / sign.
- Screenshots must show **only** features that are on in production. Do **not** use the existing
  `apps/mobile/screenshots/*ai*` images (AI brief and summary are "coming soon"), Studio, Footbar,
  messaging or medical profile screens.
- Use the fictional demo world only. No real child's name or face.

## 3. App information (manual, once)

| Field | Who | Value |
| --- | --- | --- |
| Category | push | Primary **Sports**, secondary **Education**. Why Education over Business: the people who download the app are families, coaches and athletes following a training programme, which matches Education ("learning on specific skills"); Business would suit the owners' web console, not this app. |
| Content rights | manual | "Does your app contain, show, or access third-party content?" → **No**. All content is the academy's own or the user's. |
| Age rating | push + manual | `advisory` in config: everything NONE except **Medical/Treatment Information: Infrequent/Mild** (injury reports, availability status). Expected result: 4+ (or 9+ under Apple's 2025 ratings). Apple's newer questions are not in the EAS schema; answer them in App Store Connect: **Messaging and chat: No** (messaging is off in production), **User-generated content: No** (documents and photos go only to the academy, nothing is shared publicly), **Advertising: No**, **Parental controls: No**, **Age assurance: No**. Change Messaging to Yes when messaging ships. |
| Kids category | push | Not in the Kids category (`kidsAgeBand: null`). |
| App Privacy | manual | Enter the answers in `APP-PRIVACY.md`, then **Publish**. |
| Privacy policy | push | URL above. |
| License agreement | manual | Apple's standard EULA (default). |

## 4. Pricing and availability (manual)

- [ ] Price: **Free** (Tier 0). No in-app purchases: academy fees are payments for real-world
      coaching, outside guideline 3.1.1 (3.1.3(e)); card payment is off in 1.0 anyway.
- [ ] Availability: start with **United Arab Emirates**, then Saudi Arabia, Qatar, Kuwait, Bahrain,
      Oman. Add others only when academies there are onboarded (Bahrain: confirm Stripe support
      first).
- [ ] Pre-orders: off.
- [ ] Distribution: public App Store (not unlisted, not Apple Business Manager).

## 5. Build and version (build + manual)

- [ ] `version` in `apps/mobile/app.json` is `1.0.0`, matching `apple.version` in `store.config.json`.
- [ ] Build: from `apps/mobile`, `eas workflow:run .eas/workflows/production.yml` (production
      profile, `EXPO_PUBLIC_APP_ENV=production`, so only pilot modules show).
- [ ] Wait for TestFlight processing, smoke-test it, then App Store Connect → the 1.0 version →
      **Build** → pick it (manual).
- [ ] App icon: from the build (`./assets/brand/icon.png`). Nothing to upload.
- [ ] Export compliance: answered by the binary. `app.json` has `ios.config.usesNonExemptEncryption:
      false` (the app uses only HTTPS / iOS system encryption), so App Store Connect asks nothing.
- [ ] Sign in with Apple: the bundle id has the capability (`usesAppleSignIn: true`), but the app
      offers **no** third-party login (email and password only), so guideline 4.8 does not require
      it. If Google sign-in ships on mobile, Sign in with Apple must ship with it.
- [ ] Release: `automaticRelease: false` in config, so release by hand after approval (or switch
      to phased release in App Store Connect).

## 6. App Review information (push + manual)

| Field | Who | Status |
| --- | --- | --- |
| Contact first / last name, phone | push | **blank, owner fills** (see §0) |
| Contact email | push | `hello@academorix.com` |
| Sign-in required | push | `demoRequired: true` |
| Demo user name | push | **blank, owner fills** |
| Demo password | **manual only** | type it in App Store Connect; never in the repo |
| Notes | push | done: who the app is for, why sign-in needs an academy account, how to sign in, what to try, privacy. Add the account-deletion line when §0 is done. |
| Attachment | manual | optional: a short screen recording of sign-in → family home → pickup code helps. |

## 7. Push the listing

From `apps/mobile`, with the owner's Apple ID (an App Store Connect Admin or App Manager):

```bash
cd apps/mobile
npx eas-cli@latest metadata:lint      # must print "Store configuration is valid."
npx eas-cli@latest metadata:push      # prompts for the Apple ID login and 2FA
```

`metadata:push` writes the listing, categories, age rating, copyright, release setting and review
information to the newest editable version. To pull edits made in the dashboard back into the file:
`npx eas-cli@latest metadata:pull` (then remove any `demoPassword` it writes before committing).

## 8. Submit

- [ ] §0 blockers closed.
- [ ] Screenshots uploaded for en-US and ar-SA (iPhone 6.9" + iPad 13").
- [ ] App Privacy published.
- [ ] Build selected, demo password entered.
- [ ] **Add for Review → Submit for Review.**
