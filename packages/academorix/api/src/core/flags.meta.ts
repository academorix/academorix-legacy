// Who owns each feature flag and when to look at it again (platform foundations, F8).
// One row per key of flags.ts, in its order. An owner is a lane or a role, never a person.
// Each row has exactly one of `expires` (YYYY-MM-DD, a rollout) or `permanent: true` (a module
// switch, kill switch or configuration value kept for good, with a `reason`).
// `removal` names the task row or document that removes the flag. `pnpm academorix check flags` reports.

export type FlagOwner =
  | "build-lane"
  | "design-lane"
  | "platform"
  | "ai"
  | "billing"
  | "safety"
  | "comms"
  | "coaching"
  | "operator"
  | "owner";

export interface FlagMeta {
  owner: FlagOwner;
  /** ISO date `YYYY-MM-DD`. Exactly one of `expires` or `permanent`. */
  expires?: string;
  /** Kept for good; then `reason` is required. */
  permanent?: true;
  reason?: string;
  /** The task row or document that removes the flag. */
  removal?: string;
}

export const FLAG_META: Readonly<Record<string, FlagMeta>> = {
  structure: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  regions: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  seasons: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  sports: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  facilities: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  bookings: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  athletes: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  families: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  staff: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  coaches: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  globalIds: {
    owner: "platform",
    expires: "2027-03-31",
    reason: "waits for the person registry (PERSON_REGISTRY_ENABLED is false)",
  },
  documents: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  identityDocuments: {
    owner: "safety",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  teams: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  rosters: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  trials: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  enrollment: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  schedule: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  privateSessions: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  attendance: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  attendanceAnalytics: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  goals: {
    owner: "coaching",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  performance: {
    owner: "coaching",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  pathways: {
    owner: "coaching",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  awards: {
    owner: "coaching",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  wearables: {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a Footbar account and the FootbarClientSecret",
  },
  studio: {
    owner: "coaching",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  competition: {
    owner: "coaching",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  medical: {
    owner: "safety",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  medicalRecords: {
    owner: "safety",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  incidents: {
    owner: "safety",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  pickup: {
    owner: "safety",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  safeguarding: {
    owner: "safety",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  raiseConcern: {
    owner: "safety",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  credentials: {
    owner: "safety",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  consents: {
    owner: "safety",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  accessLog: {
    owner: "safety",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  emergency: {
    owner: "safety",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  invoices: {
    owner: "billing",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  payments: {
    owner: "billing",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  memberships: {
    owner: "billing",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  expenses: {
    owner: "billing",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  payroll: {
    owner: "billing",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  financeOps: {
    owner: "billing",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  announcements: {
    owner: "comms",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  messages: {
    owner: "comms",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  community: {
    owner: "owner",
    expires: "2026-12-31",
    reason: "waits for the owner's signature on the community privacy assessment",
    removal: "apps/academorix/docs/src/internal/policies/dpia-academy-community.md",
  },
  marketing: {
    owner: "comms",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  reports: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  frontDesk: {
    owner: "platform",
    permanent: true,
    reason: "module switch, kept so an operator can pull or enable it per academy",
  },
  workforce: {
    owner: "platform",
    permanent: true,
    reason:
      "module switch, on in production since the CTO ruling of 2 Dec 2026 (FIG-88, all features ON for 14 Dec); kept so an operator can pull it per academy",
  },
  mediaday: {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "off in staging and production until the Media day privacy assessment is signed and a real provider is approved (development may switch it on)",
    removal: "services/showcase/mediaday/README.md",
  },
  showcase: {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "off in production until the video renderer is wired (SC-1) and the Showcase DPIA addendum is signed (SC-9); on in staging with fake media",
    removal: "services/comms/showcase/README.md",
  },
  academyBranding: {
    owner: "platform",
    permanent: true,
    reason: "plan entitlement, on every plan",
  },
  "branding.svgLogo": {
    owner: "platform",
    expires: "2027-03-31",
    reason: "off until the SVG sanitiser has an independent security review",
    removal: "services/platform/files/README.md (SVG logos)",
  },
  earlyAccess: {
    owner: "operator",
    permanent: true,
    reason: "support's preview switch for one academy or one user",
  },
  "marketing.crm.twenty": {
    owner: "comms",
    expires: "2027-03-31",
    reason: "off until the CRM secrets exist and sales wants the hand-off",
  },
  "marketing.metaAds": {
    owner: "comms",
    permanent: true,
    reason:
      "per-academy Ops switch for the Meta ad-account connector, off by default (owner decision 28 Nov late, FIG-88)",
  },
  "marketing.boost": {
    owner: "comms",
    permanent: true,
    reason: "per-academy Ops switch for Boost, off by default (owner decision 28 Nov late, FIG-88)",
  },
  "identity.operatorSignIn": {
    owner: "platform",
    permanent: true,
    reason:
      "operator kill switch for passwordless Ops sign-in, on from day 1 (owner rule 20 Nov: all features on)",
  },
  "identity.desktopBrowserSignIn": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "desktop sign-in through the browser: on in development and staging, off in production until the desktop app is signed (ACA-761) and the cutover; then a kept kill switch",
    removal: "services/id/identity/README.md (Desktop sign-in)",
  },
  "identity.academyRemoval": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "remove from academy and leave an academy: on in development and staging, off in production until the console's removal confirm and leave screens exist (design-first, ACA-2786) and identity.tokenRevocationCheck (ACA-2919) is on in production (CTO FIG-88, 30 Nov); then a kept kill switch",
    removal: "services/id/identity/README.md (Removing someone ends their access)",
  },
  "support.opsSessions": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "HIGH (ACA-2638, ACA-3951, FIG-88): starting support sessions and exporting the log from Ops ships off in production until the test track walks it",
    removal: "services/platform/support/AGENTS.md (Support sessions in Ops)",
  },
  "identity.staffFactorReset": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "owner or admin resets a staff member's second step: on in development and staging, off in production until the console drawer has its board (ACA-2786 item 2) and the staging run; then a kept kill switch",
    removal: "services/id/identity/README.md (Staff second-step reset)",
  },
  "identity.memberRecovery": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "member self-serve recovery: on in development only; off in staging and production until the cancel page its links open and the waiting page exist (ACA-2786 item 2), then staging (its Playwright run) and production; then a kept kill switch",
    removal: "services/id/identity/README.md (Member self-serve recovery)",
  },
  "identity.accountChanges": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "change email and password, and a proposed staff email: on in development and staging, off in production until the change-email boards exist (ACA-2786 item 2) and the staging run; then a kept kill switch",
    removal: "services/id/identity/README.md (Change email, password and sign-in history)",
  },
  "identity.trustedDevices": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "trusted devices by realm policy: on in development and staging, off in production until the box and the list have passed their staging run; then a kept kill switch",
    removal: "services/id/identity/README.md (Trusted devices)",
  },
  "identity.athleteOwnLogin": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "an athlete's own login (13+ by the academy's rule, a guardian's yes for a minor) and the 18th-birthday handover: on in development and staging, off in production until the handover notices and screens have their board (ACA-2786) and the staging run; then a kept kill switch",
    removal: "services/academorix/people/README.md (Own login and the 18th-birthday handover)",
  },
  "identity.guardianLoginHelp": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "a guardian helps a minor back into their own login (sessions ended, passkeys removed, a new sign-in invite to the account's own address or verified number): on in development and staging, off in production until the family app's flow has its board (ACA-2786 item 3) and the staging run; then a kept kill switch",
    removal:
      "services/academorix/people/README.md (A guardian helps a minor back into their login)",
  },
  "identity.accountMerge": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "merge duplicate accounts with proof of both (or two operators and a 72-hour wait), every service's rows moved: on in development and staging, off in production until the account and Ops screens have their board (ACA-2786) and the staging run; then a kept kill switch",
    removal: "services/id/identity/README.md (Duplicate accounts, link and merge)",
  },
  "identity.ownershipTransfer": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "ownership transfer of an academy or organization: on in development and staging, off in production until the console's offer and accept screens have their board (ACA-2786 item 2) and the staging run; then a kept kill switch",
    removal: "services/platform/iam/README.md (Ownership transfer)",
  },
  "identity.refreshRotation": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "rotating refresh tokens for the bearer apps: on in development and staging, off in production until the phone app that uses them ships and passes its staging run; then a kept kill switch",
    removal: "services/id/identity/README.md (Session tokens hardened)",
  },
  "identity.sessionRotation": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "session token rotation on step-up, academy switch and role change: on in development and staging, off in production until its staging run (with the console and app builds that keep the new token); then a kept kill switch",
    removal: "services/id/identity/README.md (Step-up everywhere)",
  },
  "identity.sessionIdleExpiry": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "members' sessions end when idle (24 h web / desktop, 14 days phone): on in development and staging, off in production until its staging run; then a kept kill switch",
    removal: "services/id/identity/README.md (Session tokens hardened)",
  },
  "identity.turnstile.passwordForms": {
    owner: "platform",
    permanent: true,
    reason:
      "ACA-2952 (HIGH, Cloudflare-first wave 2): password sign-in and password reset ask for a Cloudflare Turnstile token from a browser, fail closed; off everywhere until the CTO applies infra/cloudflare and the owner places the keys, then a kill switch kept for good",
  },
  "identity.emailStepUpForEnrolled": {
    owner: "platform",
    expires: "2027-01-31",
    reason:
      "ACA-2901 f3/f4 step-up by emailed code for enrolled members: on in development and staging; OFF in production, and turned on there only after identity.tokenRevocationCheck (ACA-2919) is on in production (CTO FIG-88, 30 Nov)",
    removal: "ACA-2901",
  },
  "identity.appLinksInFragment": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "ACA-2952 / ACA-2989 app-bound links (the app's magic link, the family invite, the operator's support link) carry the token in the fragment: on in development and staging; OFF in production until the app release that reads the fragment is live (an older build reads only the query)",
    removal: "ACA-2952",
  },
  "identity.tokenRevocationCheck": {
    owner: "platform",
    permanent: true,
    reason:
      "ACA-2919 revoked-before check, a kept kill switch: on in development and staging; OFF in production until the test track's adversarial verify of ACA-2919 passes, then ON. Once on it goes off only through the Ops incident pause (60 minutes, then on again by itself). identity.emailStepUpForEnrolled (ACA-2901 f3/f4) and identity.academyRemoval (ACA-2773) go on in production only after this one is on (CTO FIG-88, 30 Nov)",
  },
  "identity.socketRevocationCheck": {
    owner: "platform",
    permanent: true,
    reason:
      "ACA-2769 sync sockets re-check their credential before each write batch (at most every 60 s) and close with signed_out once it ends, a kept kill switch: on in development and staging; OFF in production until the test track's adversarial verify of ACA-2769 passes, then ON",
  },
  "security.stepUpPolicy": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "ACA-3565 Confirm it's you policy (always-asked acts and the academy's own rows), an access gate (CTO 3 Dec, ACA-4005): guarded by default in every environment, production included; a missing row or an unreadable store is guarded, a stored off row is the only kill switch; the flag is removed once the policy has run in production",
    removal: "ACA-3565",
  },
  "iam.ownerRank": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "owner rank guards (ACA-2894): on in development and staging, off in production until the staging run; then on everywhere and the flag removed",
    removal: "services/platform/iam/AGENTS.md (Owner rank)",
  },
  "reports.exportGuard": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "ACA-3228 report export reason step, passkey and 10,000-row stop, an access gate (ACA-4005): guarded by default in every environment, production included; a stored global OFF is the only kill switch; removed once the reason step has run in production without one",
    removal: "ACA-3228",
  },
  "iam.dslRefusalReplay": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "a retried safeguarding lead refusal does not notify the owners again (ACA-2911): on in development and staging, off in production until the staging run; then on everywhere and the flag removed",
    removal: "services/platform/iam/AGENTS.md (Owner rank)",
  },
  "files.careFiles.requireScanner": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "refuses every care-files write where no malware scanner runs (ACA-3142): on in production (ACA-4070, Hetzner self-host), off elsewhere by default; a self-host behaves as if it were on whatever it says (staging only with its .env override) until the self-host scan path exists; then removed",
    removal: "services/platform/files/AGENTS.md (Care-files writes refused without a scanner)",
  },
  "care.safeguardingTypeMinimum": {
    owner: "safety",
    expires: "2027-03-31",
    reason:
      "the safeguarding minimum of document types and incident kinds, and the server refusing a switched-off type (ACA-2708): on in development and staging, off in production until its staging run; then on for good and removed",
    removal: "services/care/safety/README.md (Incident kinds and the safeguarding minimum)",
  },
  "care.consentDataMinimum": {
    owner: "safety",
    expires: "2027-03-31",
    reason:
      "safety checks people's birth date before a guardian's consent decision stands, and a guest visit keeps no guardian photo or medical answer once handed to the Consent Centre (ACA-3017): on in development and staging, off in production until its staging run; then on for good and removed",
    removal: "services/care/safety/README.md (Consent owner at 18)",
  },
  "care.medicalReadReason": {
    owner: "safety",
    expires: "2027-03-31",
    reason:
      "a medical staff read of someone else's child names a listed reason before the profile opens (ACA-3500): an access gate, guarded by default in every environment (ACA-4005), a stored global OFF the only kill switch; the phone and the console (ACA-3465) ask for the reason; then on for good and removed",
    removal: "services/care/medical/README.md (Read reasons)",
  },
  "wearables.footbarConsentFromEighteen": {
    owner: "coaching",
    expires: "2027-03-31",
    reason:
      "the from-18 rule for the Footbar data-sharing consent (ACA-2674): on in development and staging, off in production until its staging run; then on for good and removed",
    removal: "services/academorix/wearables/README.md (Who gives the Footbar consent)",
  },
  "wearables.webhookAuthV2": {
    owner: "coaching",
    expires: "2027-03-31",
    reason:
      "the Footbar webhook's token rotation, replay window and rate limits (ACA-2952, HIGH): on in development and staging, off in production until verified there; then on for good and removed",
    removal: "services/academorix/wearables/README.md (Webhook authentication)",
  },
  "people.guardianAttestation": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "guardian 18+ and authority attestation (ACA-2550): off until the apps show the step, then on in staging and production; then on everywhere and the flag removed",
    removal: "services/academorix/people/AGENTS.md (Guardian attestation)",
  },
  "collaboration.liveBoards": {
    owner: "coaching",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "studio.props": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for an image-to-3D provider (only the fake exists)",
    removal: "backlog row 12.25",
  },
  "frontDesk.receptionScreen": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason: "L-C1: reception screen read, off until its board ships and an operator turns it on",
    removal: "Linear ACA-1452",
  },
  "frontDesk.mobilePayments": {
    owner: "billing",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "peripherals.barcodeScanner": {
    owner: "build-lane",
    permanent: true,
    reason: "the Ops switch per academy for one desk hardware device (ACA-2792)",
  },
  "peripherals.receiptPrinter": {
    owner: "build-lane",
    permanent: true,
    reason: "the Ops switch per academy for one desk hardware device (ACA-2792)",
  },
  "peripherals.cashDrawer": {
    owner: "build-lane",
    permanent: true,
    reason: "the Ops switch per academy for one desk hardware device (ACA-2792)",
  },
  "peripherals.labelPrinter": {
    owner: "build-lane",
    permanent: true,
    reason: "the Ops switch per academy for one desk hardware device (ACA-2792)",
  },
  "peripherals.cardTerminal": {
    owner: "build-lane",
    permanent: true,
    reason: "the Ops switch per academy for one desk hardware device (ACA-2792)",
  },
  "facilities.hireIncome": {
    owner: "billing",
    expires: "2027-03-31",
    reason:
      "wave 6: off until the owner launches Hire, Sponsors and Rent (money and a hirer's contact details)",
    removal: "cbc6fc6270:docs/plans/venue-income-backend-2026-11-17.md",
  },
  "facilities.venueTour": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "LV9: off until the website's tour block ships (design first: no tour board yet; the open-day link waits for ACA-2673)",
    removal: "Linear ACA-1496",
  },
  "facilities.cameraPlan": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "LV13: off until the Venue app's camera screens ship (apps/venue after ACA-2653; boards VenueCameraPlace, VenueCameraPitch)",
    removal: "Linear ACA-1499",
  },
  "facilities.hireDeposits": {
    owner: "billing",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "facilities.spaceMoney": {
    owner: "billing",
    expires: "2027-03-31",
    reason:
      "ACA-1495: off until the owner launches use and money by space and the off-peak price suggestions (money)",
    removal: "apps/academorix/docs/src/internal/security/threat-model-space-money-aca-1495.md",
  },
  "facilities.eventPackages": {
    owner: "billing",
    expires: "2027-03-31",
    reason:
      "ACA-1498: off until the owner launches events and parties packages (money, a hirer's contact details, a guest pay link)",
    removal: "apps/academorix/docs/src/internal/security/threat-model-event-packages-aca-1498.md",
  },
  walkthroughs: {
    owner: "design-lane",
    expires: "2026-12-31",
    reason: "waits for the en / ar / ru copy review",
    removal: "spec 053 (O8)",
  },
  "ai.engine": {
    owner: "ai",
    permanent: true,
    reason: "platform-wide AI kill switch; the switch stays when production turns on",
  },
  "ai.model.deep": {
    owner: "ai",
    permanent: true,
    reason: "configuration value (the deep tier's Bedrock model), not a rollout",
  },
  "ai.model.main": {
    owner: "ai",
    permanent: true,
    reason: "configuration value (the main tier's Bedrock model), not a rollout",
  },
  "ai.model.fast": {
    owner: "ai",
    permanent: true,
    reason: "configuration value (the fast tier's Bedrock model), not a rollout",
  },
  "ai.model.vision": {
    owner: "ai",
    permanent: true,
    reason:
      "configuration value (the vision tier's Bedrock model, calls with an image), not a rollout",
  },
  "ai.bedrock.region": {
    owner: "ai",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "ai.provider.default": {
    owner: "ai",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "ai.provider.byCapability": {
    owner: "ai",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "ai.provider.anthropicAthleteData": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "ACA-2554: master gate for athlete data on the Claude API (academy's own choice only); off in production until the CTO switches it on (counsel approves Anthropic standard retention + no-training for athlete data)",
    removal: "apps/academorix/docs/src/internal/policies/ai-route-lineage.md section 1",
  },
  "ai.anthropic.inferenceGeo": {
    owner: "ai",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "ai.anthropic.globalAssessed": {
    owner: "ai",
    permanent: true,
    reason: "records that the assessment was revised for global inference; a standing gate",
  },
  "ai.anthropic.model": {
    owner: "ai",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "ai.agent": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.agent.turnTokenCap": {
    owner: "ai",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "ai.agent.writeTools": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "on in staging; production held off by the CTO on 2026-11-25 pending the owner (AI addendum)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.threads": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.helpDocs": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.workflows.coachBrief": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "on in staging; production held off by the CTO on 2026-11-25 pending the owner (AI addendum)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.workflows.familyWeekly": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "on in staging; production held off by the CTO on 2026-11-25 pending the owner (AI addendum)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.routing.smallModel": {
    owner: "ai",
    permanent: true,
    reason: "kill switch for the deep and fast model tiers (off = the main model for everything)",
  },
  "ai.fallback.crossProvider": {
    owner: "ai",
    permanent: true,
    reason: "kill switch for the provider fallback between Amazon Bedrock and the Claude API",
  },
  "ai.anthropic.smallModel": {
    owner: "ai",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "ai.promptCaching": { owner: "ai", permanent: true, reason: "kill switch for prompt caching" },
  "ai.webSearch": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging with the seeded domains; production off (CTO ruling 27 Nov)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.webSearch.allowedDomains": {
    owner: "ai",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "ai.studio.agent": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.credits.tokenPriced": {
    owner: "billing",
    expires: "2026-12-31",
    reason:
      "on in staging and production from launch (owner approval 27 Nov, FIG-88); the legacy count is the off path",
    removal: "ADR 0038",
  },
  "ai.budget.monthlyCapMicros": {
    owner: "ai",
    permanent: true,
    reason: "platform-wide monthly AI spend ceiling (US$200 in production), a configuration value",
  },
  "ai.capabilities.off": {
    owner: "ai",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "ai.sidekick.settings": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.preferences": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.hints": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.dictation": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.permissions": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.connectors.consent": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.oauth": {
    owner: "ai",
    permanent: true,
    reason:
      "kill switch for outside assistants' OAuth grants (threat model R-6); off in production until the AI day-1 switch-on gates (ACA-2714)",
  },
  "ai.mcp.server": {
    owner: "ai",
    permanent: true,
    reason:
      "kill switch for the MCP server outside assistants call (ACA-2725); off in production until the AI day-1 switch-on gates",
  },
  "ai.mcp.apps": {
    owner: "ai",
    permanent: true,
    reason:
      "kill switch for the MCP Apps cards outside assistants draw (ACA-2727); off in production until the AI day-1 switch-on gates",
  },
  "ai.policies": {
    owner: "ai",
    permanent: true,
    reason:
      "the academy admin's AI policies, AI activity view and data-flow view; off in production until the AI day-1 switch-on gates (ACA-2744, ACA-2745, ACA-2747)",
  },
  "ai.channels.whatsapp": {
    owner: "ai",
    permanent: true,
    reason:
      "off in production until the AI day-1 switch-on gates; the academy's ceiling for a member's channel switch (ACA-2755, ACA-2735)",
  },
  "ai.channels.telegram": {
    owner: "ai",
    permanent: true,
    reason:
      "off in production until the AI day-1 switch-on gates; the academy's ceiling for a member's channel switch (ACA-2755, ACA-2737)",
  },
  "ai.channels.email": {
    owner: "ai",
    permanent: true,
    reason:
      "off in production until the AI day-1 switch-on gates; the academy's ceiling for a member's channel switch (ACA-2755, ACA-2738)",
  },
  "ai.channels.apple": {
    owner: "ai",
    permanent: true,
    reason:
      "off in production until the AI day-1 switch-on gates; the academy's ceiling for a member's channel switch (ACA-2755, ACA-2739)",
  },
  "ai.morningBrief": {
    owner: "ai",
    permanent: true,
    reason:
      "off in production until the AI day-1 switch-on gates; the academy's ceiling for a member's channel switch (ACA-2755, ACA-2736)",
  },
  "ai.connectors.staff": {
    owner: "ai",
    permanent: true,
    reason:
      "kill switch for staff connector grants (threat model R-6); off in production until the AI day-1 switch-on gates (ACA-2716)",
  },
  "ai.approvals.outside": {
    owner: "ai",
    permanent: true,
    reason:
      "kill switch for approvals of outside assistants' writes (threat SA); off in production until the AI day-1 switch-on gates (ACA-2723)",
  },
  "ai.tools.generated": {
    owner: "ai",
    permanent: true,
    reason:
      "kill switch for the generated AI tools (threat model R-6); off in production until the AI day-1 switch-on gates and the privacy review (ACA-2721)",
  },
  "ai.personas.coach": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.personas.family": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.personas.athlete": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.personas.owner": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.personas.finance": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.personas.frontdesk": {
    owner: "ai",
    permanent: true,
    reason:
      "kill switch for the front desk persona (threat model R-6); off in production until the AI day-1 switch-on gates and the privacy review (ACA-2722)",
  },
  "ai.tools.roleSet": {
    owner: "ai",
    permanent: true,
    reason:
      "kill switch for the hand-written role tool set (threat model R-6); off in production until the AI day-1 switch-on gates and the privacy review (ACA-2722)",
  },
  "ai.workflows.termReports": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "on in staging; production held off by the CTO on 2026-11-25 pending the owner (AI addendum)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.operator.assist": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "on in staging; production held off by the CTO on 2026-11-25 pending the owner (AI addendum)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "support.ai.redaction": {
    owner: "ai",
    expires: "2027-01-31",
    reason:
      "ACA-2896 (HIGH): on in development and staging; off in production until the test track verifies the redaction",
    removal: "ACA-2896",
  },
  "ai.publicHelp": {
    owner: "ai",
    expires: "2027-03-31",
    reason:
      "on in staging and production under the 200 credits a day cap (owner decision 28 Nov 2026, all on, FIG-88); review once the chat has a month of use",
  },
  "ai.publicHelp.dailyCapCredits": {
    owner: "ai",
    permanent: true,
    reason:
      "platform-wide daily cost cap for the unauthenticated help chat (200 credits, owner decision 28 Nov 2026, FIG-88), a configuration value",
  },
  "ai.publicHelp.docs": {
    owner: "ai",
    permanent: true,
    reason:
      "off in production until the AI day-1 switch-on gates; the Help Centre Assistant's own switch beside ai.publicHelp (ACA-2732)",
  },
  "ai.publicHelp.turnstile": {
    owner: "ai",
    permanent: true,
    reason:
      "ACA-2952 (HIGH, Cloudflare-first wave 1): the public AI asks for a Cloudflare Turnstile token, fail closed; off everywhere until the CTO applies infra/cloudflare and the owner places the keys, then a kill switch kept for good",
  },
  "billing.catalogue.fromRecord": {
    owner: "billing",
    expires: "2026-12-31",
    reason:
      "on in staging and production since ACA-1543: billing's readers use the approved catalogue versions, with the code as seed and fallback; inert until an operator imports a version",
    removal: "services/sites/website/README.md, section Before the flag",
  },
  "ai.uiTools": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.guides": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.attachments": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "on in staging; production waits for the owner's go (files from people reach the model)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "studio.layout.v2": {
    owner: "design-lane",
    expires: "2027-03-31",
    reason:
      "on in staging (ACA-1439): the AI Live Board participant renders only in v2; production after the v1/v2 board-parity check",
    removal: "the v1/v2 board-parity check (ACA-1439), then onFromLaunch",
  },
  "ai.studio.liveParticipant": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "on in staging; renders only in the v2 shell, so production follows studio.layout.v2 (ACA-1439)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.studio.sessionDraft": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "match.eventLog": {
    owner: "coaching",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "match.live": {
    owner: "coaching",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "match.goalPush": {
    owner: "coaching",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "match.scoreboardLink": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason: "L-C1: public live scoreboard link, off until an operator turns it on per academy",
    removal: "Linear ACA-1452",
  },
  "match.realtimeProfiles": {
    owner: "coaching",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "match.fairMinutes": {
    owner: "coaching",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "ai.match.halfTime": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.match.reports": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "stories.auto": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging; production waits for the owner's signature on the AI addendum",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.stories.captions": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md section 7",
  },
  "video.analysis": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "video.analysis.runner": {
    owner: "coaching",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "video.highlights.runner": {
    owner: "coaching",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "video.skills.runner": {
    owner: "coaching",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "video.trialDay.runner": {
    owner: "coaching",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "video.storage.provider": {
    owner: "coaching",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "video.privacy.assessmentSigned": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for the owner's signature on the video privacy assessment",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "video.privacy.gpuTransferAssessed": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for the owner's and counsel's sign-off on EU / US GPU processing",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "video.gpu.usFallback": {
    owner: "coaching",
    permanent: true,
    reason: "configuration value, not a rollout",
  },
  "ai.video.summaries": {
    owner: "ai",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "ai.video.allowance": {
    owner: "ai",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "billing.packs.sidekick": {
    owner: "billing",
    expires: "2027-03-31",
    reason:
      "on in staging and production from day 1 (owner decision 2026-11-25) at the catalogue prices",
  },
  "billing.packs.video": {
    owner: "billing",
    expires: "2027-03-31",
    reason: "credit packs stay off until pack sales are decided",
  },
  "carve.video_allowance.enabled": {
    owner: "billing",
    expires: "2027-03-31",
    reason:
      "carve switch (ACA-2796): off until the per-academy copy is checked on staging; removed with tenancy's old tables. Fails closed (ACA-3161): no copy-back, so it can't be turned on and, once on, refuses OFF; the guard lifts when its copy-back lands",
  },
  "carve.payroll.enabled": {
    owner: "billing",
    expires: "2027-03-31",
    reason:
      "carve switch (ACA-2800, HIGH): off until the per-academy copy is checked on staging; removed with finance's old pay tables. Fails closed (ACA-3161): no copy-back, so it can't be turned on and, once on, refuses OFF; the guard lifts when its copy-back lands",
  },
  "carve.ai_video_usage.enabled": {
    owner: "billing",
    expires: "2027-03-31",
    reason:
      "carve switch (ACA-2797): off until the per-academy usage copy is checked on staging; removed with ai's old ai_video_usage table. Fails closed (ACA-3161): no copy-back, so it can't be turned on and, once on, refuses OFF; the guard lifts when its copy-back lands",
  },
  "ai.credits.contractAllowance": {
    owner: "billing",
    permanent: true,
    reason: "per-academy contract figure, not a rollout",
  },
  "ai.video.contractAllowance": {
    owner: "billing",
    permanent: true,
    reason: "per-academy contract figure, not a rollout",
  },
  "video.analysis.calibration": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "video.analysis.playerStats": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "video.analysis.matchData": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "video.analysis.dataPlatform": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner and the ADR 0080 acceptance",
    removal: "apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md",
  },
  "video.studioMoment": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "ai.video.ask": {
    owner: "ai",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "video.highlights": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "video.seasonReel": {
    owner: "coaching",
    expires: "2027-03-31",
    reason:
      "L-C1: season in review reel for families, off until an operator turns it on per academy",
    removal: "Linear ACA-1452",
  },
  "workforce.handover": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "F2: shift handover at clock-out, on in every environment since the CTO ruling of 2 Dec 2026 (FIG-88, all features ON for 14 Dec); an operator can turn it off per academy (needs the workforce module)",
    removal: "Linear ACA-1507",
  },
  "safety.staffStanding": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "ACA-1372: recording staff under 18 and volunteers (safeguarding); off in production until the staging run, then on",
    removal: "Linear ACA-1372",
  },
  "safety.suspendedRegisterReads": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "ACA-3482: a suspended academy's register reads (session, session list in the register window, team, roster, coach's teams); off in production until the staging run, then on",
    removal: "Linear ACA-3482",
  },
  "safety.trainingHours": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "F2: training hours against credentials, server only; off until its screens ship (design first)",
    removal: "Linear ACA-1507",
  },
  "finance.mileageClaims": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "F2: mileage claims (money), server only; off until its screens ship (design first) and the owner launches it",
    removal: "Linear ACA-1507",
  },
  "commerce.einvoicing.uae": {
    owner: "billing",
    expires: "2027-06-30",
    reason:
      "UAE e-invoicing (money, tax filing): fake ASP only; off until the owner registers the UAE TRN, picks an ASP and the provider adapter ships",
    removal: "Linear ACA-28",
  },
  "video.trialDay": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "video.skillsChallenges": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "video.passMap": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "ACA-1430: off until its screens exist (they wait for a board) and a real video runner",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "video.matchNote": {
    owner: "coaching",
    expires: "2027-03-31",
    reason:
      "ACA-1430: off until its screens exist (they wait for a board); a coach's voice may name a child",
    removal: "apps/academorix/docs/src/internal/policies/dpia-video-analysis.md",
  },
  "branding.import.contextDev": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "off until the owner signs the DPIA in the ACA-1419 pack and sets the context.dev key (ACA-1439)",
    removal: "apps/academorix/docs/src/internal/policies/dpia-brand-import-context-dev.md",
  },
  "ai.provider.bedrock": {
    owner: "ai",
    permanent: true,
    reason:
      "on in staging (owner, 30 Nov 2026, ACA-2892); off in production since 9 Dec 2026 (owner, ACA-4070: Academorix AI runs on the Claude API; the Bedrock key is rejected); a global override switches it",
  },
  "tenancy.signup.regionPicker": {
    owner: "platform",
    expires: "2027-03-31",
    reason: "regional cells phase 0: off until the picker is wanted",
    removal: "ADR 0046",
  },
  "verification.provider.didit": {
    owner: "platform",
    permanent: true,
    reason: "per-provider kill switch (one key per provider)",
  },
  "pay.requireBusinessVerification": {
    owner: "billing",
    expires: "2026-12-31",
    reason: "off in production until the business-check launch gate passes",
    removal: "backlog 17.7",
  },
  "sites.builder": {
    owner: "comms",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "sites.renderer": {
    owner: "comms",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "sites.coedit": {
    owner: "comms",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
  },
  "sites.widgets": {
    owner: "comms",
    permanent: true,
    reason: "operator kill switch, on everywhere from day 1 (owner decision 2026-11-15)",
  },
  "documents.ocr.textract": {
    owner: "owner",
    expires: "2027-03-31",
    reason: "waits for the owner's decision on a UAE-resident OCR provider or an exception",
  },
  "documents.openWithReason": {
    owner: "safety",
    expires: "2027-03-31",
    reason:
      "staff open a child's document only from its record, reason first; the generic signed download refuses them a document file (ACA-3225): on in development and staging, off in production until its staging run; then on for good and removed",
    removal: "services/care/documents/AGENTS.md (Opening a child's document)",
  },
  "community.externalPublishing.available": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "stays off until a lawyer has read the consent wording (CD-22)",
  },
  "community.video.available": {
    owner: "comms",
    expires: "2027-03-31",
    reason: "waits for a video provider that fits data residency",
  },
  "venue.cameras": {
    owner: "operator",
    permanent: true,
    reason:
      "the academy's Ops switch for venue cameras and recorders (ACA-2830, ACA-2832), kept so an operator can pull cameras per academy",
  },
  "venue.cameras.liveView": {
    owner: "operator",
    permanent: true,
    reason:
      "the academy's switch for the coach live view (ACA-2833), kept so an operator can pull live viewing per academy without stopping recording",
  },
  "venue.cameras.available": {
    owner: "operator",
    permanent: true,
    reason:
      "the platform kill switch for venue cameras and recorders (ACA-2830, ACA-2832): stops every camera at once",
  },
  "workforce.staffStatus": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "server only (ACA-1837): off everywhere until the screens exist and a Platform Operator turns it on for an academy",
    removal: "services/workforce/workforce/README.md",
  },
  "staffPhoto.hideUnacknowledgedPublished": {
    owner: "safety",
    expires: "2027-01-31",
    reason:
      "HIGH-risk rollout (ACA-683 promotions #8c and #8d), per academy, default off: on for a pilot academy first once the adversarial verify passes, then on everywhere and the flag removed",
    removal: "ACA-2964",
  },
  "staffPhoto.viewerStaffByGrantDates": {
    owner: "safety",
    expires: "2027-01-31",
    reason:
      "safeguarding-adjacent rollout (ACA-2956), platform-wide, default off: on in staging first, then production, then the flag and the built-in-role shortcut are removed",
    removal: "ACA-2956",
  },
  "console.shell.v2": {
    owner: "build-lane",
    expires: "2026-12-04",
    reason:
      "the new console shell, on everywhere; the console lead removes the flag with the old shell",
  },
  "console.layoutOverview": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason: "the layout overview page (G5), off until an operator turns it on per academy",
    removal: "ACA-1249",
  },
  "console.content.sanity": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "the Studio-backed sign-in slides and What's new notes, off in production until seen working in staging",
    removal: "ACA-757",
  },
  "ai.assistant.qualityModes": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason: "Assistant quality modes (AI-L7), off until an operator turns them on per academy",
    removal: "ACA-1515",
  },
  "comms.quickReactions": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason: "academy quick reactions (L3), off until an operator turns them on per academy",
    removal: "ACA-1839",
  },
  "comms.crestReaction": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason: "academy crest as a reaction (L4), off until an operator turns it on per academy",
    removal: "ACA-1840",
  },
  "tenancy.namingRules": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason: "naming rules for teams, groups and channels (L5), off until an operator turns them on",
    removal: "ACA-1841",
  },
  "palette.actions": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "on in staging (K1, ACA-703); production per academy until an operator turns it on (unheld ideas, 28 Nov)",
    removal: "ACA-703, then onFromLaunch",
  },
  "desktop.launcher": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "on in staging (K2, ACA-1201); production per academy until an operator turns it on (unheld ideas, 28 Nov)",
    removal: "ACA-1201, then onFromLaunch with the Electron cutover",
  },
  "apps.payments.live": {
    owner: "owner",
    expires: "2027-03-31",
    reason: "Apps store pilot switch: off in production until the owner turns Payments live",
    removal: "ACA-2603",
  },
  "apps.adsConnector.live": {
    owner: "owner",
    expires: "2027-03-31",
    reason:
      "Apps store pilot switch: off in production until the owner turns the Ads connector live",
    removal: "ACA-2603",
  },
  "apps.liveStreaming.live": {
    owner: "owner",
    expires: "2027-03-31",
    reason: "Apps store pilot switch: off in production until the owner turns Live streaming live",
    removal: "ACA-2603",
  },
  "apps.payrollWps.live": {
    owner: "owner",
    expires: "2027-03-31",
    reason:
      "Apps store pilot switch: Payroll and WPS live in production since the CTO ruling of 2 Dec 2026 (FIG-88, all features ON for 14 Dec); kept as the kill switch until ACA-2603 retires the store switches",
    removal: "ACA-2603",
  },
  "apps.brandedStoreApp.live": {
    owner: "owner",
    expires: "2027-03-31",
    reason:
      "Apps store pilot switch: off in production until the owner turns the Branded store app live",
    removal: "ACA-2603",
  },
  "config.visibleContributions": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "ADR 0084 wave 0: the visible contribution ids in GET /me/config; off in production until wave 0 is verified, then on for good and the flag removed",
    removal: "ACA-2961",
  },
  "contributions.platform": {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "ADR 0084 HIGH wave switch for platform: serves the moved items from the module once on; removed by the wave's deletion commit",
    removal: "ACA-2961",
  },
  "contributions.id": {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "ADR 0084 HIGH wave switch for id: serves the moved items from the module once on; removed by the wave's deletion commit",
    removal: "ACA-2961",
  },
  "contributions.academorix": {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "ADR 0084 HIGH wave switch for academorix: serves the moved items from the module once on; removed by the wave's deletion commit",
    removal: "ACA-2961",
  },
  "contributions.pay": {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "ADR 0084 HIGH wave switch for pay: serves the moved items from the module once on; removed by the wave's deletion commit",
    removal: "ACA-2961",
  },
  "contributions.care": {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "ADR 0084 HIGH wave switch for care: serves the moved items from the module once on; removed by the wave's deletion commit",
    removal: "ACA-2961",
  },
  "contributions.vision": {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "ADR 0084 HIGH wave switch for vision: serves the moved items from the module once on; removed by the wave's deletion commit",
    removal: "ACA-2961",
  },
  "contributions.studio": {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "ADR 0084 HIGH wave switch for studio: serves the moved items from the module once on; removed by the wave's deletion commit",
    removal: "ACA-2961",
  },
  "contributions.competitions": {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "ADR 0084 HIGH wave switch for competitions: serves the moved items from the module once on; removed by the wave's deletion commit",
    removal: "ACA-2961",
  },
  "contributions.desk": {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "ADR 0084 HIGH wave switch for desk: serves the moved items from the module once on; removed by the wave's deletion commit",
    removal: "ACA-2961",
  },
  "contributions.showcase": {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "ADR 0084 HIGH wave switch for showcase: serves the moved items from the module once on; removed by the wave's deletion commit",
    removal: "ACA-2961",
  },
  "contributions.community": {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "ADR 0084 HIGH wave switch for community: serves the moved items from the module once on; removed by the wave's deletion commit",
    removal: "ACA-2961",
  },
  "contributions.workforce": {
    owner: "platform",
    expires: "2027-06-30",
    reason:
      "ADR 0084 HIGH wave switch for workforce: serves the moved items from the module once on; removed by the wave's deletion commit",
    removal: "ACA-2961",
  },
};
