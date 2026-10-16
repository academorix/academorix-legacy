# Store bootstrap: enrolling the Academorix mobile app in the platform pipeline

- Purpose: the academorix-specific, once-only steps that bring `apps/mobile` under the platform's pipeline
  (`figentra/enterprise-ci-cd`) and its Terraform store modules: what is already done, what a human must still do,
  and the order. The generic version of this runbook lives in the platform repository; this is the instance for
  this app.
- Scope: one execution, for bundle id / package `app.academorix.mobile`. Redo only the Apple and Expo parts after the
  Apple team move.
- Owner: release-operations executes; the Apple Account Holder (a third party today) and the Play Owner do the
  steps only they can.
- Secrets: none in this file. Every token goes to Infisical `/ci` or to EAS as a secret variable, typed by a human.
  The identifiers below (bundle id, ASC app id, EAS project id, Team id) are public: they ship in `app.json`, the
  AASA file and `eas.json`.
- Relationship to other files: [`mobile-release.md`](mobile-release.md) is the record of what was done, the
  per-release procedure and the as-built reconciliation (its §2 is the full one-time setup per store, §7 the corrected
  state). This file does not repeat those steps; it says what is left and links to them. The Terraform roots are in
  [`../../terraform/`](../../terraform/README.md) (ADR [0011](../adr/0011-infra-roots-in-repo.md)).

## Academorix facts

| Fact | Value | State |
| --- | --- | --- |
| Bundle id = Android package | `app.academorix.mobile` | Registered (Apple), Play app created 2026-10-04 |
| Apple Team | `X9L33G82W3`, a **temporary third-party** company team; the owner is App Manager | Move to Figentra's team pending (REMAINING-TASKS 4.9) |
| App Store Connect app | Apple ID `6818081943` (`eas.json` `submit.production.ios.ascAppId`) | Exists; whether its bundle id was corrected from `app.Academorix.com` is unconfirmed |
| Capabilities on the App ID | Push Notifications, Associated Domains, Sign in with Apple (`APPLE_ID_AUTH`, primary app) | Registered by hand 2026-10-03; ids not yet collected for Terraform |
| Services ID (web Sign in with Apple) | `app.academorix.signin` | Used by the backend, not the app |
| TestFlight internal group | `Academorix Internal` (automatic distribution off) | Existence unconfirmed (REMAINING-TASKS 0.10) |
| EAS project | `@academorix/academorix`, id `87186970-dd0a-46c3-9e24-eefae491db46`, org `academorix` (Free plan) | Exists; linked to `figentra/academorix`, base directory `apps/mobile` |
| EAS channels managed by Terraform | `production`, `staging`; the others stay CLI-managed | `production` channel and branch exist |
| Play developer account | Figentra Technologies (organisation) | App record exists, App content 7 of 10 saved |
| Play release service account | `release-manager`, GCP project `figentra`, JSON key in EAS credentials | Invited in Play 2026-10-04 |
| Firebase / GCP | Project `academorix` (OAuth client, FCM); `academorix-staging` | FCM V1 key not uploaded |
| Sentry | Org `academorix`; projects `academorix-console`, `academorix-mobile`, `academorix-backend`, made by hand | `infra-sentry` would plan a second one: adopt first (step 5.8) |

The same ids sit in `terraform/stacks/academorix/production/main.tf` (`local.bundle_id`, `local.asc_app_id`,
`local.eas_project_id`) and in `apps/mobile/{app.json,eas.json}`; one owner says one thing, and the root's
`check "store_matches_manifest"` warns when the manifest and the root disagree.

## Order

0. Prerequisites → 1. Apple → 2. Google → 3. Expo → 4. Terraform adopt (production root) → 5. Enrol the app
(the two patches) → 6. Hand-over. Each human step is a prerequisite of the adoption that follows it: Terraform
imports records that already exist and never creates an app, a certificate, a profile or a key (ADR-0008 of the
platform; every store resource carries `prevent_destroy`).

## 0. Prerequisites

- [ ] The platform's account bootstrap is applied for `academorix` **with `github_repo = "academorix"`**
      (`terraform/bootstrap/academorix.tfvars`); until then no root here can authenticate. REMAINING-TASKS 6.13.
- [ ] The Infisical project for the product exists with its `ci` folder; the GitHub repository variables and
      environments of [`platform-v2-upgrade.md`](platform-v2-upgrade.md) §5 are set.
- [ ] Brand source assets are committed (1024² icon, Android adaptive foreground/background/monochrome, splash).

## 1. Apple

Done on team `X9L33G82W3`: agreements for a free app, App ID, Services ID, App Store Connect app, EAS-managed signing,
APNs push key, en-US and ar-SA listing pushed, App Privacy published (stale), pricing and availability. Full steps and
commands: [`mobile-release.md`](mobile-release.md) §2.1 and §3. What is **left for the platform**:

- [ ] **ASC API access (the one blocker for unattended iOS).** Only the Account Holder (a third party today) can request
      it (App Store Connect, Users and Access, Integrations) and create a Team key named `academorix-eas` with role
      **App Manager**. The owner's own role cannot (403 on 2026-10-04). Then upload the `.p8`, Key ID and Issuer ID to EAS
      (`eas credentials -p ios`, production, App Store Connect API Key) **and** to Infisical `/ci` as
      `APPLE_APP_STORE_CONNECT_PRIVATE_KEY`, `APPLE_APP_STORE_CONNECT_API_KEY` (the Key ID) and
      `APPLE_APP_STORE_CONNECT_ISSUER_ID`: the names the Terraform provider reads. A human types each value, then deletes the local file.
- [ ] **Collect the capability ids** for `store.apple_capability_ids` (Apple's ids are not public): the portal's network
      response or the `apple_bundle_id_capabilities` data source, one per capability above. A capability without an id is
      planned as a create.
- [ ] **TestFlight group.** Confirm `Academorix Internal` exists (ASC, TestFlight, Internal Testing); if not, create it and
      add testers. Terraform's `apple_beta_group` adopts it only after a human has seen it (import id
      `<ascAppId>/<group name>`).
- [ ] **Decide the Apple team** before spending effort on keys: every Apple artifact is redone at the team move
      (App ID, keys, certificate, profiles, AASA appID, ASC key), so bootstrap `infra-apple` on the final team where possible.
- [ ] Rotate the exposed `.p8` first, in the order of [`mobile-release.md`](mobile-release.md) §7.3.

## 2. Google

Done: Play app created, SA `release-manager` invited with production and testing-track release rights, its key in EAS.
Steps and commands: [`mobile-release.md`](mobile-release.md) §2.2. **Left:**

- [ ] **First upload is manual** (Google's rule for a new app): build the `.aab` on EAS cloud (the local NDK is broken),
      upload it at Testing, Internal testing, accept Google-generated Play App Signing. Never done.
- [ ] Finish App content: App access (type the review login by hand), **Target audience: 13+ only** (owner decision 2026-10-16, §7.1 of
      `mobile-release.md`; children do not sign in, minors' data only through guardians), Data safety (messaging, health and
      fitness now included, and minors' data collected via guardians, see `apps/mobile/store/PLAY-CONSOLE.md` §6). Families SDK
      self-certifications only if children ever use the app directly.
- [ ] Read the Play app-signing SHA-256 (Setup, App signing) and the EAS upload SHA-256, set `ANDROID_CERT_SHA256` on the web
      deploy so `assetlinks.json` answers.
- [ ] Upload the **FCM V1** service-account key (`eas credentials -p android`) once Firebase access is regained.
- [ ] `store.play_release_member` is the SA's email as invited in Play Console. The SA is app-scoped, so Terraform manages
      only its per-app grant (`googleplay/app-iam`), never a `googleplay_user` for it. At the next rotation recreate the SA in GCP `academorix`.

## 3. Expo

Done: org `academorix`, project, GitHub link, channels, EAS environments with their plain variables, file variables
(`GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICE_INFO_PLIST`), secret tokens. Steps: [`mobile-release.md`](mobile-release.md) §2.3. **Left:**

- [ ] Plan: Starter at minimum (credits ran out 2026-10-04, reset 2026-11-01); Production for code-signed updates.
- [ ] **Robot user** `ci-academorix` (role Developer) and its token as `EXPO_TOKEN` in Infisical `/ci`, never a personal token.
- [ ] Confirm `HEROUI_AUTH_TOKEN` is the CI/CD licence type; rotate `UNIWIND_AUTH_TOKEN`.
- [ ] Set the missing variables by name: `SENTRY_AUTH_TOKEN` (secret), `SENTRY_ORG`, `SENTRY_PROJECT`, `GOOGLE_IOS_URL_SCHEME`,
      `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`. Values typed by a human, never from a file.
- [ ] The EAS project, the `production` and `staging` channels and PUBLIC variables are adopted by Terraform (section 4); the
      remaining channels (`development`, `development-device`, `preview`, `base`) stay CLI-managed.

## 4. Terraform adopt (the production root)

The store modules are called from `terraform/stacks/academorix/production/main.tf` only, because store records are
product-wide. They plan nothing until `var.store` is set, so the root is plannable before sections 1 to 3 are finished.

| Module | Adopts | Import id | Fed by |
| --- | --- | --- | --- |
| `apple/bundle-id` | the App ID and its capabilities | the bundle id; each capability `<bundle id resource id>/<capability id>` | `store.apple_capability_ids` |
| `apple/beta-group` | the TestFlight group and testers | `<ascAppId>/<group name>`, only once seen in ASC | `store.testflight_testers` (personal data) |
| `googleplay/app-iam` | the release SA's grant on the app | none (the provider cannot import a grant) | `store.play_release_member` |
| `googleplay/user` | an account-wide human release manager | the email | `store.play_release_managers` (none today) |
| `expo/app`, `expo/update-channel` | the EAS project; `production` and `staging` with their branches | `<projectId>` / `<projectId>/<name>` | the root's locals |
| `expo/app-variable` | one plaintext `EXPO_PUBLIC_*` variable | none | `store.expo_public_variables` |

Never here: certificates, profiles, `expo_*_credentials` (EAS signs) and any sensitive or secret EAS variable.

1. [ ] **Credentials for the job** come from Infisical `/ci` inside the platform's `infisical run`: the three
       `APPLE_APP_STORE_CONNECT_*` names (section 1), `EXPO_TOKEN`; Play uses a workload-identity file, not a key.
2. [ ] **Set `TF_VAR_store`** as a GitHub environment variable on `production`: `google_play_developer_id` (the 19-digit
       account id), `play_release_member`, `apple_capability_ids`, optionally `testflight_testers`, `play_release_managers`,
       `expo_public_variables`. Nothing in it is a credential; testers and managers are personal data, so never in a committed file.
3. [ ] **Plan** (a pull request through `terraform.yml`). Expected: imports for the App ID, its capabilities, the EAS project, the
       `production` channel and branch; creates only for `googleplay_app_iam`, a missing TestFlight group or channel, and testers.
       **A create of a certificate or profile is a bug: stop.**
4. [ ] **Apply** from the protected `production` environment. Once a plan shows no changes, delete `imports.tf` in a follow-up.

Recovery: losing a provider costs a re-adopt, not an outage; each resource has a CLI or console equivalent
(`eas channel:*`, `eas env:*`, the portal, Play Console, Users and permissions).

## 5. Enrol the app: the two patches (a human applies them)

Two patches are stored in [`patches/`](patches/) for the owner to apply by hand, on a branch, never on `main` and never by
an agent. Neither is applied by this change. Details of the second, and the order, are in
[`platform-v2-upgrade.md`](platform-v2-upgrade.md) §1.

`patches/academorix-mobile.patch` (generated by the platform for this repository) does, in one pull request: add the root
`.easignore` (the 76 GB upload of 2026-10-04) and anchor `ios/` in `.gitignore` (which also lets `modules/subject-lift` be
tracked); pin eas-cli in `apps/mobile/eas.json`; add `apps/mobile/figentra.yaml` and enrol it in the root `figentra.yaml`; delete
`release.yml`'s `mobile-build` job and `.eas/workflows/production.yml` (one pipeline); fix the push-token path in `apps/mobile/lib/push.ts`.

1. [ ] `git apply --check docs/runbooks/patches/academorix-mobile.patch` must print nothing (it did against `86605a61`, 2026-10-16). If it
       does not apply, this repository moved: ask the platform to regenerate it; do not edit hunks by hand.
2. [ ] `git switch -c chore/enrol-mobile && git apply docs/runbooks/patches/academorix-mobile.patch`.
3. [ ] `figentra validate`. The platform's Wave 4 providers (`kind-mobile-app`, `build-eas`, `deploy-eas`, `store-eas`, `cap-*`) validate
       against stubs until they ship; findings about those stubs are expected.
4. [ ] `figentra doctor --vendor apple,google,expo` inside `infisical run --path /ci --` exits 0: the patch supplies `.easignore`, the
       eas-cli pin and `appVersionSource`; sections 1 to 3 supply the rest.
5. [ ] Create the EAS secret variable `INFISICAL_MOBILE_BUILD_CREDENTIAL` (`eas env:create --visibility secret`); a human types the value.
       The Infisical machine identity behind it reads only `/mobile-build`.
6. [ ] Open the pull request; the gate validates, plans and records. Merge needs the normal review.
7. [ ] First merge to `main` builds on EAS cloud and submits to TestFlight internal and Play internal; production stays behind
       `promote.yml` and its two-person environment.
8. [ ] **Sentry.** The `academorix-mobile` project was made by hand; adopt it (`terraform import` of the `sentry/project` input) before
       adding `infra-sentry` to the member, or Terraform plans a second project.

## 6. Hand-over

- [ ] Every box above is ticked; `figentra doctor --vendor apple,google,expo` exits 0 and lists no `?` line you cannot explain.
- [ ] `terraform plan` for the production root shows adopt and import only.
- [ ] First gate run on a pull request yields an internal-distribution build; first merge yields TestFlight internal and Play internal behind the production gate.
- [ ] Record the completion date and who executed sections 1 to 5 in `apps/mobile/AGENTS.md` (or the root `AGENTS.md` until it exists).

## 7. Rotation and recovery

- ASC key compromised: revoke in ASC, Integrations; redo section 1 (key) and the EAS credential step.
- Play SA key compromised: delete the key in GCP; generate once by a human; re-upload to EAS (`eas credentials -p android`); Play permissions are unchanged.
- Robot token compromised: revoke on expo.dev; new token to Infisical `/ci`; nothing else changes.
- Lost upload keystore: Play App Signing, Request upload key reset (a human; about 48 hours).
- Apple `.p8` exposed: the order in [`mobile-release.md`](mobile-release.md) §7.3.
