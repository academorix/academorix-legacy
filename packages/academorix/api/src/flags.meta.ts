// Who owns each feature flag and when to look at it again (platform foundations, F8).
// One row per key of flags.ts, in its order. An owner is a lane or a role, never a person.
// Each row has exactly one of `expires` (YYYY-MM-DD, a rollout) or `permanent: true` (a module
// switch, kill switch or configuration value kept for good, with a `reason`).
// `removal` names the task row or document that removes the flag. `pnpm flags:expiry` reports.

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
    removal: "docs/policies/dpia-academy-community.md",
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
    expires: "2027-03-31",
    reason:
      "off for the pilot: an operator switches the workforce service and its console pages on per academy",
    removal: "services/academy/workforce/README.md",
  },
  mediaday: {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "off in staging and production until the Media day privacy assessment is signed and a real provider is approved (development may switch it on)",
    removal: "services/coaching/mediaday/README.md",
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
  "identity.emailStepUpForEnrolled": {
    owner: "platform",
    expires: "2027-01-31",
    removal: "ACA-2901",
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
  "facilities.hireIncome": {
    owner: "billing",
    expires: "2027-03-31",
    reason:
      "wave 6: off until the owner launches Hire, Sponsors and Rent (money and a hirer's contact details)",
    removal: "docs/plans/venue-income-backend-2026-11-17.md",
  },
  "facilities.cameraPlan": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "LV13: off until the Venue app's camera screens ship (apps/venue after ACA-2653; boards VenueCameraPlace, VenueCameraPitch)",
    removal: "Linear ACA-1499",
  },
  "facilities.venueTour": {
    owner: "build-lane",
    expires: "2027-03-31",
    reason:
      "LV9: off until the website's tour block ships (design first: no tour board yet; the open-day link waits for ACA-2673)",
    removal: "Linear ACA-1496",
  },
  "facilities.spaceMoney": {
    owner: "billing",
    expires: "2027-03-31",
    reason:
      "ACA-1495: off until the owner launches use and money by space and the off-peak price suggestions (money)",
    removal: "docs/security/threat-model-space-money-aca-1495.md",
  },
  "facilities.eventPackages": {
    owner: "billing",
    expires: "2027-03-31",
    reason:
      "ACA-1498: off until the owner launches events and parties packages (money, a hirer's contact details, a guest pay link)",
    removal: "docs/security/threat-model-event-packages-aca-1498.md",
  },
  "facilities.hireDeposits": {
    owner: "billing",
    permanent: true,
    reason: "operator kill switch, on from launch (owner decision 2026-11-14)",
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
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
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
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.threads": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.helpDocs": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.workflows.coachBrief": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "on in staging; production held off by the CTO on 2026-11-25 pending the owner (AI addendum)",
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.workflows.familyWeekly": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "on in staging; production held off by the CTO on 2026-11-25 pending the owner (AI addendum)",
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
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
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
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
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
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
  "ai.workflows.termReports": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "on in staging; production held off by the CTO on 2026-11-25 pending the owner (AI addendum)",
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.operator.assist": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "on in staging; production held off by the CTO on 2026-11-25 pending the owner (AI addendum)",
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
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
  "billing.catalogue.fromRecord": {
    owner: "billing",
    expires: "2026-12-31",
    reason:
      "on in staging and production since ACA-1543: billing's readers use the approved catalogue versions, with the code as seed and fallback; inert until an operator imports a version",
    removal: "services/platform/website/README.md, section Before the flag",
  },
  "ai.uiTools": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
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
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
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
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.studio.sessionDraft": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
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
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.match.reports": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
  },
  "stories.auto": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging; production waits for the owner's signature on the AI addendum",
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
  },
  "ai.stories.captions": {
    owner: "owner",
    expires: "2026-12-31",
    reason: "on in staging and production from day 1 (owner decision 2026-11-25)",
    removal: "docs/policies/dpia-ai-agent-addendum.md section 7",
  },
  "video.analysis": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "docs/policies/dpia-video-analysis.md",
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
    removal: "docs/policies/dpia-video-analysis.md",
  },
  "video.privacy.gpuTransferAssessed": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for the owner's and counsel's sign-off on EU / US GPU processing",
    removal: "docs/policies/dpia-video-analysis.md",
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
    removal: "docs/policies/dpia-video-analysis.md",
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
    removal: "docs/policies/dpia-video-analysis.md",
  },
  "video.analysis.playerStats": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "docs/policies/dpia-video-analysis.md",
  },
  "video.studioMoment": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "docs/policies/dpia-video-analysis.md",
  },
  "ai.video.ask": {
    owner: "ai",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "docs/policies/dpia-video-analysis.md",
  },
  "video.highlights": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "docs/policies/dpia-video-analysis.md",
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
      "F2: shift handover at clock-out, off until an operator turns it on per academy (needs the workforce module)",
    removal: "Linear ACA-1507",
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
  "video.trialDay": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "docs/policies/dpia-video-analysis.md",
  },
  "video.skillsChallenges": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "waits for a real video runner (only the local fake exists)",
    removal: "docs/policies/dpia-video-analysis.md",
  },
  "video.passMap": {
    owner: "coaching",
    expires: "2027-03-31",
    reason: "ACA-1430: off until its screens exist (they wait for a board) and a real video runner",
    removal: "docs/policies/dpia-video-analysis.md",
  },
  "video.matchNote": {
    owner: "coaching",
    expires: "2027-03-31",
    reason:
      "ACA-1430: off until its screens exist (they wait for a board); a coach's voice may name a child",
    removal: "docs/policies/dpia-video-analysis.md",
  },
  "branding.import.contextDev": {
    owner: "owner",
    expires: "2026-12-31",
    reason:
      "off until the owner signs the DPIA in the ACA-1419 pack and sets the context.dev key (ACA-1439)",
    removal: "docs/policies/dpia-brand-import-context-dev.md",
  },
  "ai.provider.bedrock": {
    owner: "ai",
    permanent: true,
    reason:
      "always on in staging and production (owner, 30 Nov 2026, ACA-2892); a global off is the incident kill switch only",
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
  "documents.ocr.textract": {
    owner: "owner",
    expires: "2027-03-31",
    reason: "waits for the owner's decision on a UAE-resident OCR provider or an exception",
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
  "workforce.staffStatus": {
    owner: "platform",
    expires: "2027-03-31",
    reason:
      "server only (ACA-1837): off everywhere until the screens exist and a Platform Operator turns it on for an academy",
    removal: "services/academy/workforce/README.md",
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
};
