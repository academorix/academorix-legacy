import type { InterimRegion, ProcessorKey } from "./data-regions";

/*
 * The processor catalogue: EVERY outside service that receives, or can receive, an academy's or a member's
 * data, in one typed list. It is the single source of the Data residency page and of /trust (the landing
 * generates both from `PROCESSOR_CATALOGUE`; nobody keeps a second list: apps/academorix/docs/src/internal/policies/processor-register.md is the
 * readable copy of these rows, and processors-register.test.ts fails when it differs). Read on 19 Nov 2026 from the code
 * (docs: /work/handover/SERVICES-INVENTORY-2026-11-19.md; the evidence column of each row is the file).
 *
 * What a row says, and how the page groups it:
 *   status         live            in use now.
 *                  behind_consent  in use only after the person's own yes (the consent banner, a guardian's consent).
 *                  off             coded but off: a platform flag, an operator step or a sign-off turns it on.
 *                  when_configured nothing flows until an operator sets its key; then it is live.
 *   group          in use | behind consent | "Available, off by default" (off and when_configured).
 *   turnedOnBy     who makes it live: nobody (always), the academy, an operator (a flag or a key), a member, a consent.
 *   where          where it processes. "unconfirmed" means NOT yet traced or confirmed: the page must say so, never
 *                  invent a region. "device" = on the person's own phone or browser, "academy" = the academy's own
 *                  endpoint, "cell" = inside our own region (our cell: AWS eu-south-1, Milan, Italy, for now,
 *                  under the owner-signed interim EU hosting package of 3 Dec 2026; me-central-1, UAE,
 *                  paused due to current circumstances), "uae" / "saudi" = run
 *                  in that country by its government (UAE PASS, ZATCA), not in our cell.
 *   personalData   the kinds of data it receives; [] = none by rule; null = not traced.
 *
 * Decided by what the code does (lead, 19 Nov): Anthropic runs in the United States (`inference_geo: "us"`) and the
 * AI is OFF until the academy turns it on, available after the data protection sign-off; the status page is
 * whatever is really deployed (Gatus, self-hosted, no personal data: Better Stack is NOT listed, nothing in the
 * code sends it a subscriber's email); INTERCOM IS OUT (owner, 15 Nov: never a subprocessor), so it has no row.
 * Services that are only in a catalogue, are rejected alternatives or are not built receive nothing and have no row
 * (`NOT_PROCESSORS` lists them, so the page can say "not used").
 */

export type ProcessorStatus = "live" | "behind_consent" | "off" | "when_configured";
export type ProcessorGroup = "in_use" | "behind_consent" | "available_off";
export type ProcessorTurnedOnBy =
  | "always"
  | "academy"
  | "operator"
  | "member"
  | "visitor_consent"
  | "guardian_consent";

export type ProcessorCategory =
  | "ai"
  | "payments"
  | "messaging"
  | "identity"
  | "calendar"
  | "wallet"
  | "ocr"
  | "storage"
  | "platform"
  | "cdn"
  | "video"
  | "monitoring"
  | "analytics"
  | "ads"
  | "social"
  | "maps"
  | "email-assets"
  | "website"
  | "support"
  | "accounting"
  | "integrations"
  | "wearables"
  | "ci"
  | "secrets";

/** Where a processor works, as a closed word the page can translate. */
export type ProcessorWhere =
  | "cell"
  | "us"
  | "eu"
  | "saudi"
  | "uae"
  | "global"
  | "device"
  | "academy"
  | "unconfirmed";

export interface ProcessorEntry {
  /** Stable key (camelCase); the first twelve are the ADR 0046 processors the per-region policy also keys. */
  readonly key: string;
  readonly name: string;
  readonly category: ProcessorCategory;
  /** What it is for, one line, for a family to read. */
  readonly purpose: string;
  readonly where: ProcessorWhere;
  /** The cloud region or place when known ("me-central-1", "eu-north-1"); null when `where` says it all. */
  readonly location: string | null;
  /** Self-hosted by Academorix (our own servers, in the cell unless `location` says otherwise). */
  readonly selfHosted: boolean;
  /** The kinds of personal data it receives; [] none by rule; null not traced. */
  readonly personalData: readonly string[] | null;
  readonly status: ProcessorStatus;
  readonly turnedOnBy: ProcessorTurnedOnBy;
  /** The one fact a reader must not miss (a switch, a sign-off, a limit). */
  readonly note: string;
  /** The file or document the row was read from. */
  readonly evidence: string;
  /** The ADR 0046 §8 per-region policy key this row is, when it is one of the twelve. */
  readonly regionKey?: ProcessorKey;
}

export const PROCESSOR_CATALOGUE_AS_OF = "2026-12-02";

const E = (e: ProcessorEntry): ProcessorEntry => e;

export const PROCESSOR_CATALOGUE: readonly ProcessorEntry[] = [
  // --- AI -------------------------------------------------------------------------------------------------
  // TODO(v1.0.3): align with the signed-off v1.0.3 wording: approved AI providers (AWS; Anthropic; Google when added) in the EU or the US, with consent.
  E({
    key: "anthropic",
    name: "Anthropic (Claude API)",
    category: "ai",
    purpose:
      "Academorix AI: the default provider for drafts, answers and summaries for staff and families, and the fallback for requests without athlete data when Amazon Bedrock fails. A request that carries athlete data never comes here while the operator gate is off, whatever the academy chose.",
    where: "us",
    location: "us",
    selfHosted: false,
    personalData: [
      "children's first names, ages and teams",
      "attendance, balances and invoice lines",
      "what the person typed (contact details and ids redacted)",
    ],
    status: "off",
    turnedOnBy: "academy",
    note: "Off until the academy turns it on, and available only after the data protection sign-off. Processing is pinned to the United States (inference_geo us). Zero data retention: declined by Anthropic, 30 Nov 2026; standard API retention applies. The default provider from 2 Dec 2026 (ACA-2554), in production from the AWS cutover; the second provider from 26 Nov 2026 until then (ACA-2391). It takes requests without athlete data: by default, when the academy chooses it, for web searches, and, for an academy that has not chosen a provider, once as a fallback when Amazon Bedrock cannot answer. While the operator gate `ai.provider.anthropicAthleteData` is off, a request with athlete data never comes here, whatever the academy chose, and is never retried here (ACA-2892; CTO ruling 2 Dec 2026). The gate stays off unless counsel approves in writing Anthropic's standard retention and no-training terms for athlete data.",
    evidence: "services/platform/ai/src/modules/ai/functions/inference-geo.function.ts",
    regionKey: "anthropic",
  }),
  // TODO(v1.0.3): align with the signed-off v1.0.3 wording: approved AI providers (AWS; Anthropic; Google when added) in the EU or the US, with consent.
  E({
    key: "bedrock",
    name: "Amazon Bedrock",
    category: "ai",
    purpose:
      "Academorix AI: the fallback provider for the same drafts, answers and summaries, the provider an academy may choose instead, and, while the operator gate is off, the only route for athlete data, whatever the academy chose.",
    where: "eu",
    location: "eu-north-1",
    selfHosted: false,
    personalData: ["the same as Anthropic"],
    status: "off",
    turnedOnBy: "academy",
    note: "The default AI provider from 26 Nov 2026 to the AWS cutover (ACA-2391), the fallback after it (ACA-2554); off until the academy turns AI on; the same recorded exception as Anthropic. Processing stays in eu-north-1 (Stockholm), and Amazon Bedrock does not pass inputs or outputs to the model maker. For an academy that has not chosen a provider, a Claude API call that fails on Anthropic's side (a timeout, an overload or a server error) is tried once here. The other way, a call without athlete data that Amazon Bedrock cannot answer is tried once on Anthropic, in the United States, under the AI notice and consent already accepted. A call with athlete data never leaves Amazon Bedrock while the gate is off, whatever the academy chose; if Amazon Bedrock cannot take it, it is refused (ACA-2892; CTO ruling 2 Dec 2026). The provider is always on in staging and production (owner ruling, 30 Nov 2026): no academy or user override turns it off; an operator's global off is the incident kill switch, and then a request with athlete data is refused.",
    evidence:
      "services/platform/ai/src/modules/ai/functions/bedrock-policy.function.ts, services/platform/ai/src/modules/ai/functions/fallback.function.ts, services/platform/ai/src/modules/ai/functions/bedrock-route-gate.function.ts, services/platform/ai/src/modules/provider/functions/provider-policy.function.ts",
    regionKey: "bedrock",
  }),
  E({
    key: "videoAnalysisWorker",
    name: "Video analysis worker (RF-DETR, bib reader)",
    category: "ai",
    purpose:
      "Reads match and trial video: tracks, shirt numbers, events. A CPU job reads the raw footage; a GPU job in the EU, when switched on, reads only a face-blurred copy.",
    where: "eu",
    location: "europe-west4",
    selfHosted: false,
    personalData: [
      "raw trial and match video (stored in Amazon Web Services eu-south-1 (Milan, Italy) while the Gulf locations are paused, and in a Gulf location once service resumes; one location at a time, in a private S3 bucket)",
      "a face-blurred copy of the video (the EU GPU job, the Netherlands, when switched on; nothing stored there)",
      "bib and shirt-number tracks",
    ],
    status: "off",
    turnedOnBy: "operator",
    note: "Behind the video.analysis flag. Where the CPU job reads the raw footage during the interim EU hosting is the CTO's pick (interim EU hosting package, part 4 row 5). The job built for Google Cloud in Doha (ADR 0073) is not run meanwhile. The GPU job (europe-west4, the Netherlands) reads only the copy whose faces were blurred first, and stays off (the production GPU switch is off) until that blur pass and the GPU transfer assessment are in; a declared US fallback (us-central1) runs only while video.gpu.usFallback is on. Only consented athletes are identified; no face recognition.",
    evidence:
      "apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md, infra/gcp-vision, services/vision/video-analysis/src/modules/match_analysis/services/batch-config.service.ts (VIDEO_GPU_REGION = GPU_REGIONS.eu)",
  }),
  // --- payments ---------------------------------------------------------------------------------------------
  E({
    key: "stripe",
    name: "Stripe (Billing, Connect, Checkout)",
    category: "payments",
    purpose: "Card payments, subscriptions and payouts.",
    where: "global",
    location: "global",
    selfHosted: false,
    personalData: [
      "academy name",
      "payer name and address",
      "tax id",
      "card details (in Stripe Checkout only)",
    ],
    status: "live",
    turnedOnBy: "always",
    note: "One Academorix platform account for every region; Stripe's DPA and SCCs.",
    evidence:
      "packages/academorix/domain/src/core/platform/data-regions.ts, apps/academorix/docs/src/internal/adr/0046 §8",
    regionKey: "stripe",
  }),
  // --- messaging --------------------------------------------------------------------------------------------
  E({
    key: "resend",
    name: "Resend",
    category: "messaging",
    purpose: "Email delivery.",
    where: "us",
    location: "us",
    selfHosted: false,
    personalData: ["recipient address", "subject and body (a title may name a child)"],
    status: "live",
    turnedOnBy: "always",
    note: "Safeguarding emails carry no child's name or detail.",
    evidence:
      "services/platform/notifications/src/modules/notifications/services/channels.service.ts",
    regionKey: "resend",
  }),
  E({
    key: "ses",
    name: "Amazon SES",
    category: "messaging",
    purpose: "Email delivery inside our own cell, an alternative to Resend.",
    where: "cell",
    location: "eu-south-1",
    selfHosted: false,
    personalData: ["the same as Resend"],
    status: "off",
    turnedOnBy: "operator",
    note: "Coded and off; switched by the email provider setting.",
    evidence: "services/platform/service-kit/env-config.ts",
  }),
  E({
    key: "twilio",
    name: "Twilio (SMS and Verify)",
    category: "messaging",
    purpose: "Text messages and phone verification codes.",
    where: "us",
    location: "us",
    selfHosted: false,
    personalData: ["phone number", "message text", "verification codes"],
    status: "off",
    turnedOnBy: "operator",
    note: "Off for the pilot until its DPA is in place (E-7).",
    evidence:
      "services/platform/notifications/src/modules/notifications/services/sms-config.service.ts",
    regionKey: "twilio",
  }),
  E({
    key: "unifonic",
    name: "Unifonic (managed SMS)",
    category: "messaging",
    purpose: "Text messages through Academorix's managed account.",
    where: "saudi",
    location: null,
    selfHosted: false,
    personalData: ["phone number", "message text"],
    status: "live",
    turnedOnBy: "academy",
    note: "An academy sends texts only once its SMS provider is set up and verified; a text names no child.",
    evidence:
      "services/platform/notifications/src/modules/notifications/services/sms-config.service.ts, services/sites/website/src/modules/providers/functions/provider-catalogue.function.ts",
  }),
  E({
    key: "whatsapp",
    name: "WhatsApp (Meta Cloud API)",
    category: "messaging",
    purpose: "Template messages and lead replies on WhatsApp.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["phone number", "template message", "CRM lead messages"],
    status: "off",
    turnedOnBy: "operator",
    note: "Coded and marked coming: it turns on when Academorix's WhatsApp number is configured. Region not yet confirmed.",
    evidence:
      "services/platform/notifications/src/modules/whatsapp/services/whatsapp-send.service.ts",
  }),
  E({
    key: "expoPush",
    name: "Expo push (Apple APNs, Google FCM)",
    category: "messaging",
    purpose: "Push notifications to the phone apps.",
    where: "us",
    location: null,
    selfHosted: false,
    personalData: ["device token", "notification title and text"],
    status: "live",
    turnedOnBy: "member",
    note: "A member's phone registers itself; a push names no child's detail.",
    evidence:
      "services/platform/notifications/src/modules/notifications/services/channels.service.ts",
  }),
  E({
    key: "webPush",
    name: "Web push services",
    category: "messaging",
    purpose: "Push notifications to the browser.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["push subscription", "payload"],
    status: "when_configured",
    turnedOnBy: "operator",
    note: "Live once the VAPID key is set. Region not yet confirmed.",
    evidence:
      "services/platform/notifications/src/modules/notifications/functions/web-push.function.ts",
  }),
  // --- identity ---------------------------------------------------------------------------------------------
  E({
    key: "didit",
    name: "Didit (identity checks, KYC and KYB)",
    category: "identity",
    purpose: "Verifies documents and a selfie in its own hosted flow.",
    where: "eu",
    location: "eu",
    selfHosted: false,
    personalData: ["identity document", "selfie (in its hosted flow)", "correlation id"],
    status: "off",
    turnedOnBy: "operator",
    note: "Off for the pilot until its DPA is in place (P-12).",
    evidence: "services/platform/verification/src/modules/cases/services/didit-secrets.service.ts",
    regionKey: "didit",
  }),
  E({
    key: "uaePass",
    name: "UAE PASS",
    category: "identity",
    purpose:
      "Sign in with the UAE's national digital identity, and a verified name for UAE residents.",
    where: "uae",
    location: "id.uaepass.ae",
    selfHosted: false,
    personalData: [
      "the sign-in request (language; web or app)",
      "returned to us: UAE PASS id, verification level, name in English and Arabic, email",
    ],
    status: "when_configured",
    turnedOnBy: "operator",
    note: "Run by the UAE government. On only where an operator has set the UAE PASS client keys for that environment; then a member chooses it at sign-in. Only a verified account (SOP2 or SOP3) signs in; the Emirates ID number is never read or kept.",
    evidence:
      "services/id/identity/src/modules/identity/services/uae-pass.service.ts, services/id/identity/src/modules/identity/services/secrets.service.ts, apps/academorix/docs/src/internal/adr/0011",
  }),
  E({
    key: "socialSignIn",
    name: "Google, Apple and Microsoft sign-in",
    category: "identity",
    purpose: "Sign in with an existing account.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["OAuth exchange (name, email)"],
    status: "live",
    turnedOnBy: "member",
    note: "A member chooses it at sign-in. Region not yet confirmed.",
    evidence: "services/id/identity/src/modules/identity/services/secrets.service.ts",
  }),
  E({
    key: "betterAuthDash",
    name: "Better Auth Infrastructure",
    category: "identity",
    purpose: "A dashboard over sign-in activity.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["users", "sessions", "sign-in activity"],
    status: "when_configured",
    turnedOnBy: "operator",
    note: "Only if the BetterAuthApiKey is set. Region not yet confirmed.",
    evidence: "services/id/identity/src/modules/identity/services/better-auth.service.ts",
  }),
  E({
    key: "haveIBeenPwned",
    name: "Have I Been Pwned",
    category: "identity",
    purpose: "Checks a new password against known breaches.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["the first 5 characters of a password's SHA-1 hash (never the password)"],
    status: "live",
    turnedOnBy: "always",
    note: "k-anonymity: only a 5-character hash prefix leaves.",
    evidence: "services/id/identity/src/modules/identity/actions/breach-check.action.ts",
  }),
  // --- calendar, wallet, OCR --------------------------------------------------------------------------------
  E({
    key: "googleCalendar",
    name: "Google Calendar",
    category: "calendar",
    purpose: "Pushes sessions to a staff member's calendar and reads busy times.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["sessions pushed to the calendar", "busy times read"],
    status: "live",
    turnedOnBy: "member",
    note: "A staff member connects their own calendar.",
    evidence:
      "services/academorix/calendar-sync/src/modules/calendar_sync/services/config.service.ts",
  }),
  E({
    key: "microsoftOutlook",
    name: "Microsoft Outlook calendar",
    category: "calendar",
    purpose: "Pushes sessions to a staff member's calendar and reads busy times.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["sessions pushed to the calendar", "busy times read"],
    status: "live",
    turnedOnBy: "member",
    note: "A staff member connects their own calendar.",
    evidence:
      "services/academorix/calendar-sync/src/modules/calendar_sync/services/config.service.ts",
  }),
  E({
    key: "appleWallet",
    name: "Apple Wallet",
    category: "wallet",
    purpose: "Membership passes on the phone.",
    where: "device",
    location: null,
    selfHosted: false,
    personalData: ["the member's name on the pass (kept on the device)"],
    status: "live",
    turnedOnBy: "member",
    note: "Academorix makes the pass file itself; no call to an Apple server stores the name.",
    evidence: "services/pay/wallet/src/modules/wallet/drivers/apple-wallet.driver.ts",
  }),
  E({
    key: "googleWallet",
    name: "Google Wallet",
    category: "wallet",
    purpose: "Membership passes on Android.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["the member's name, stored at Google"],
    status: "off",
    turnedOnBy: "operator",
    note: "Off for UAE academies: Google would store member names abroad (owner, 12 Nov).",
    evidence: "services/pay/wallet/src/modules/wallet/drivers/google-wallet.driver.ts",
    regionKey: "googleWallet",
  }),
  E({
    key: "textract",
    name: "Amazon Textract",
    category: "ocr",
    purpose: "Reads identity documents and receipts.",
    where: "eu",
    location: "eu-west-1",
    selfHosted: false,
    personalData: ["identity and passport images"],
    status: "off",
    turnedOnBy: "operator",
    note: "Runs in eu-west-1 only, so it stays off for UAE academies (owner, 12 Nov).",
    evidence: "services/platform/ocr/src/modules/ocr/services/ocr-providers.service.ts",
    regionKey: "textract",
  }),
  // --- storage, platform, CDN -------------------------------------------------------------------------------
  E({
    key: "fileScan",
    name: "GuardDuty malware protection",
    category: "storage",
    purpose: "Scans every uploaded file for malware.",
    where: "cell",
    location: "eu-south-1",
    selfHosted: false,
    personalData: ["uploaded file bytes"],
    status: "live",
    turnedOnBy: "always",
    note: "Runs inside the region.",
    evidence:
      "services/platform/files/src/modules/files/actions/scan.action.ts, infra/platform/src/upload-scan-stack.ts",
    regionKey: "fileScan",
  }),
  E({
    key: "aws",
    name: "Amazon Web Services (databases, files)",
    category: "storage",
    purpose: "Where the academy's data lives.",
    where: "cell",
    location: "eu-south-1",
    selfHosted: false,
    personalData: ["all of an academy's data"],
    status: "live",
    turnedOnBy: "always",
    note: "Our cell, hosted in Milan, Italy (eu-south-1), for now: the UAE, Bahrain and Saudi Arabia are paused due to current circumstances, and the data returns to the Gulf when service there resumes (owner-signed interim EU hosting package, 3 Dec 2026). One home region per academy, fixed at sign-up.",
    evidence:
      "packages/academorix/domain/src/core/platform/data-regions.ts, apps/academorix/docs/src/internal/adr/0046",
  }),
  E({
    key: "encoreCloud",
    name: "Encore Cloud",
    category: "platform",
    purpose: "Runs and deploys the backend.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["service logs and traces (no payloads on sensitive routes)"],
    status: "live",
    turnedOnBy: "always",
    note: "Where it processes is set out in our DPA with Encore; not yet confirmed here.",
    evidence: "apps/academorix/landing/src/constants/marketing/content/docs/land/trust.constant.ts",
  }),
  E({
    key: "cloudflare",
    name: "Cloudflare (CDN, firewall, Workers, custom hostnames, Tunnel, Access)",
    category: "cdn",
    purpose: "Serves the websites and apps, filters attacks, and fronts our self-hosted tools.",
    where: "global",
    location: "global",
    selfHosted: false,
    personalData: ["web traffic and form submissions", "Twenty traffic through the Tunnel"],
    status: "live",
    turnedOnBy: "always",
    note: "Every web request passes through it.",
    evidence:
      "services/platform/tenancy/src/modules/tenancy/services/cloudflare.service.ts, apps/academorix/docs/src/internal/adr/0044 §4",
  }),
  // ACA-2952 waves f1 and f4: Cloudflare's bot check and script monitor on our own pages. DPIA addendum:
  // apps/academorix/docs/src/internal/policies/dpia-cloudflare-turnstile-page-shield-addendum-2026-12-01.md.
  E({
    key: "cloudflareTurnstile",
    name: "Cloudflare Turnstile",
    category: "cdn",
    purpose:
      "Tells people from bots on console sign-up, the web sign-in link, the public AI help chat and Help Centre Assistant, and (an opt-in exception after counsel) academy website forms.",
    where: "global",
    location: "global",
    selfHosted: false,
    personalData: [
      "the visitor's IP address and browser signals (in Cloudflare's network; no form content)",
      "the widget token sent to siteverify (never the IP address)",
    ],
    status: "off",
    turnedOnBy: "operator",
    note: "Off until both keys are placed and security.turnstile.enforce / ai.publicHelp.turnstile is on; academy forms only after counsel (sites.forms.botCheck). Our server no longer sends the visitor's IP address to siteverify (data minimisation, 1 Dec 2026).",
    evidence:
      "infra/cloudflare/turnstile.tf, services/id/identity/src/modules/identity/services/turnstile.service.ts, services/academorix/assistant/src/modules/ai_consent/functions/public-turnstile.ts",
  }),
  E({
    key: "cloudflarePageShield",
    name: "Cloudflare Page Shield (client-side security)",
    category: "cdn",
    purpose: "Lists the scripts our websites and the console run, to catch a script nobody added.",
    where: "global",
    location: "global",
    selfHosted: false,
    personalData: [
      "the visitor's IP address and browser (in transit, the browser's report)",
      "kept: script URLs, the host, and the page URL (with its path) where a script was first and last seen",
    ],
    status: "off",
    turnedOnBy: "operator",
    note: "Off on academorix.com, which carries production (CTO, 1 Dec 2026; nothing had been collected). Monitor mode on academorix.online only, the staging and internal-tools zone with fake data; connection URL path off; alerts off.",
    evidence:
      "infra/cloudflare/page-shield/page-shield.json, infra/cloudflare/page-shield/page-shield.mjs",
  }),
  E({
    key: "cloudflareStream",
    name: "Cloudflare Stream",
    category: "video",
    purpose: "Clips and live streams in the academy community.",
    where: "global",
    location: "global",
    selfHosted: false,
    personalData: ["children's video", "live streams", "replays"],
    status: "off",
    turnedOnBy: "operator",
    note: "Behind community.video.available (off) and a guardian's community video yes. Cloudflare, our video provider, handles the video and may process and serve it from its network around the world (the owner-signed Cloudflare Stream addition and community_video consent, 3 Dec 2026). Everything else in the community stays in the Academorix backend, which is hosted on AWS in Milan, Italy, for now. A child appears only with a video yes from a guardian.",
    evidence:
      "services/community/community/src/modules/live/services/registry.service.ts, apps/academorix/docs/src/internal/adr/0034",
    regionKey: "cloudflareStream",
  }),
  // --- monitoring -------------------------------------------------------------------------------------------
  E({
    key: "sentry",
    name: "Sentry",
    category: "monitoring",
    purpose: "Crash and error reports.",
    where: "eu",
    location: "eu",
    selfHosted: false,
    personalData: [],
    status: "live",
    turnedOnBy: "always",
    note: "No user, IP, screenshot or replay (ADR 0008).",
    evidence:
      "packages/academorix/domain/src/core/platform/data-regions.ts, apps/academorix/docs/src/internal/adr/0008",
    regionKey: "sentry",
  }),
  E({
    key: "glitchtip",
    name: "GlitchTip (self-hosted)",
    category: "monitoring",
    purpose: "Crash and error reports on our own servers.",
    where: "cell",
    location: "me-central-1",
    selfHosted: true,
    personalData: [],
    status: "when_configured",
    turnedOnBy: "operator",
    note: "Becomes the crash-report server once the owner swaps the DSNs; no personal data by rule.",
    evidence:
      "infra/platform/src/ops-apps-stack.ts, apps/academorix/docs/src/internal/runbooks/glitchtip-errors.md",
  }),
  E({
    key: "gatus",
    name: "Gatus status page (self-hosted)",
    category: "monitoring",
    purpose: "The public status page.",
    where: "eu",
    location: "eu-west-1",
    selfHosted: true,
    personalData: [],
    status: "live",
    turnedOnBy: "always",
    note: "What is really deployed. It holds no personal data and has no subscriber list; Better Stack is not used.",
    evidence: "infra/platform/src/status-stack.ts",
  }),
  E({
    key: "slackOps",
    name: "Slack ops webhook",
    category: "monitoring",
    purpose: "Alerts to the Academorix operators.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: [],
    status: "when_configured",
    turnedOnBy: "operator",
    note: "Ids only; live when its secret is set.",
    evidence: "services/platform/support/src/modules/ops_monitoring/services/ops-slack.service.ts",
  }),
  // --- analytics and ads (consent) --------------------------------------------------------------------------
  E({
    key: "posthog",
    name: "PostHog",
    category: "analytics",
    purpose: "Product analytics.",
    where: "eu",
    location: "eu",
    selfHosted: false,
    personalData: [],
    status: "off",
    turnedOnBy: "visitor_consent",
    note: "Off for the pilot (E-6); when on, only after a yes in the consent banner, with catalogued properties and opaque ids; athletes are never identified.",
    evidence: "packages/figentra/analytics",
    regionKey: "posthog",
  }),
  E({
    key: "ga4",
    name: "Google Analytics 4 (tag and Measurement Protocol)",
    category: "analytics",
    purpose: "Website usage and sign-up conversions.",
    where: "us",
    location: "us",
    selfHosted: false,
    personalData: ["usage", "client id"],
    status: "behind_consent",
    turnedOnBy: "visitor_consent",
    note: "Only after the visitor's Analytics / Advertising yes.",
    evidence:
      "adapters/ga4.ts, services/academorix/marketing/src/modules/conversions/listeners/ad-conversions.listener.ts",
  }),
  E({
    key: "metaPixel",
    name: "Meta Pixel and Conversions API",
    category: "ads",
    purpose: "Measures advertising sign-ups.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["SHA-256 of the founder's email", "_fbp and _fbc cookies", "user agent"],
    status: "behind_consent",
    turnedOnBy: "visitor_consent",
    note: "Only after the visitor's Advertising yes; self-serve academy sign-ups only; no plain email, name or IP leaves.",
    evidence: "adapters/meta-pixel.ts",
  }),
  E({
    key: "googleAds",
    name: "Google Ads (offline conversions)",
    category: "ads",
    purpose: "Measures advertising sign-ups.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["click id (gclid)", "hashed email"],
    status: "behind_consent",
    turnedOnBy: "visitor_consent",
    note: "Only after the visitor's Advertising yes.",
    evidence: "adapters/google-ads.ts",
  }),
  // --- social, brand, maps, fonts, website -----------------------------------------------------------------
  E({
    key: "buffer",
    name: "Buffer (to Instagram and Facebook)",
    category: "social",
    purpose: "Shares an academy's text-only posts to its own social channels.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["the shared post's text (no photo, clip or tag list)"],
    status: "off",
    turnedOnBy: "academy",
    note: "Off by default (community.externalPublishing); the academy connects its own Buffer key; every tagged athlete needs photo and marketing consent. Community is off in production.",
    evidence:
      "services/community/community/src/modules/external_publishing/services/registry.service.ts",
  }),
  E({
    key: "contextDev",
    name: "context.dev (brand import)",
    category: "website",
    purpose: "Proposes an academy's logo and colours from its public website.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: [],
    status: "off",
    turnedOnBy: "operator",
    note: "Flag off everywhere; it receives only the academy's public website domain.",
    evidence: "services/platform/tenancy/src/modules/brand/services/brand-provider.service.ts",
  }),
  E({
    key: "carto",
    name: "CARTO basemaps",
    category: "maps",
    purpose: "The map tiles behind the console venue map.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["the viewer's IP address (tile requests)"],
    status: "live",
    turnedOnBy: "always",
    note: "Only the person looking at the map.",
    evidence: "apps/academorix/console/src/components/dashboard/map/map-style.ts",
  }),
  E({
    key: "googleFonts",
    name: "Google Fonts (in emails)",
    category: "email-assets",
    purpose: "Loads a font in some emails.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: ["the reader's IP address when the font loads"],
    status: "live",
    turnedOnBy: "always",
    note: "Loaded by the email client, not sent by us.",
    evidence: "packages/academorix/emails/src/core/components/layout.tsx",
  }),
  E({
    key: "sanity",
    name: "Sanity (website content)",
    category: "website",
    purpose: "Edits the public website's text.",
    where: "eu",
    location: "eu",
    selfHosted: false,
    personalData: [],
    status: "live",
    turnedOnBy: "always",
    note: "No academy data.",
    evidence: "services/sites/website/src/modules/content/services/content-sanity.service.ts",
  }),
  // --- support and CRM (self-hosted) -----------------------------------------------------------------------
  E({
    key: "twentyCrm",
    name: "Twenty CRM (self-hosted)",
    category: "support",
    purpose: "Academorix's own sales pipeline.",
    where: "cell",
    location: "me-central-1",
    selfHosted: true,
    personalData: ["demo and DPA requests: name, email, phone, organisation (never the message)"],
    status: "off",
    turnedOnBy: "operator",
    note: "Flag marketing.crm.twenty, off by default; website visitors only, never an academy's members.",
    evidence:
      "services/academorix/marketing/src/modules/website_leads/actions/crm-twenty.action.ts",
  }),
  // --- accounting, integrations, wearables, CI, secrets ----------------------------------------------------
  E({
    key: "outgoingWebhooks",
    name: "Zapier and outgoing webhooks",
    category: "integrations",
    purpose: "Sends an academy's chosen events to its own tools.",
    where: "academy",
    location: null,
    selfHosted: false,
    personalData: ["the event payloads the academy subscribes to"],
    status: "live",
    turnedOnBy: "academy",
    note: "The academy chooses the endpoint and the events.",
    evidence: "packages/academorix/domain/src/core/integrations.ts",
  }),
  E({
    key: "footbar",
    name: "Footbar (wearables)",
    category: "wearables",
    purpose: "Match and training data from a player's wearable.",
    where: "eu",
    location: "eu",
    selfHosted: false,
    personalData: ["Footbar user id", "session data (raw streams are never stored)"],
    status: "behind_consent",
    turnedOnBy: "guardian_consent",
    note: "A guardian's recorded consent connects it; football athletes only.",
    evidence: "services/academorix/wearables",
  }),
  E({
    key: "zatca",
    name: "ZATCA e-invoicing",
    category: "accounting",
    purpose: "Saudi tax e-invoices.",
    where: "saudi",
    location: null,
    selfHosted: false,
    personalData: ["e-invoices"],
    status: "off",
    turnedOnBy: "operator",
    note: "Built; it opens with the Saudi cell.",
    evidence: "services/pay/commerce/zatca",
  }),
  E({
    key: "turboCache",
    name: "Turborepo remote cache (self-hosted)",
    category: "ci",
    purpose: "Speeds up our own builds.",
    where: "cell",
    location: "me-central-1",
    selfHosted: true,
    personalData: [],
    status: "live",
    turnedOnBy: "always",
    note: "Build artifacts only.",
    evidence: "apps/academorix/docs/src/internal/adr/0044",
  }),
  E({
    key: "infisical",
    name: "Infisical",
    category: "secrets",
    purpose: "Holds our own secrets and keys.",
    where: "eu",
    location: "eu.infisical.com",
    selfHosted: false,
    personalData: [],
    status: "live",
    turnedOnBy: "always",
    note: "Secrets only, no personal data.",
    evidence: "apps/academorix/docs/src/internal/runbooks/ops-integrations-uae.md",
  }),
  E({
    key: "widgetPlugins",
    name: "Shopify and WordPress widget plugins",
    category: "integrations",
    purpose: "Embed Academorix widgets in an academy's own shop or site.",
    where: "unconfirmed",
    location: null,
    selfHosted: false,
    personalData: null,
    status: "off",
    turnedOnBy: "academy",
    note: "Exist under integrations/; what they send and where was not traced yet.",
    evidence: "integrations/",
  }),
];

/**
 * Services that were looked at and are NOT processors: catalogue entries only, rejected alternatives,
 * services not built, or bundled open source. They receive nothing, so they have no row above.
 * Intercom is absent from both lists on purpose (owner, 15 Nov: never a subprocessor).
 */
export const NOT_PROCESSORS: readonly { readonly name: string; readonly why: string }[] = [
  { name: "Nafath", why: "not built" },
  { name: "TikTok, Snapchat and YouTube ads", why: "catalogue entry only" },
  { name: "Zendesk, Freshdesk and Tawk.to", why: "catalogue entry only" },
  { name: "QuickBooks, Xero, Odoo and Zoho", why: "catalogue entry only" },
  { name: "AWS IVS and Mux", why: "rejected alternatives (ADR 0034)" },
  { name: "MapLibre", why: "open source bundled in the app; no data leaves" },
];

/** How the Data residency page and /trust group the rows. */
export function processorGroup(p: Pick<ProcessorEntry, "status">): ProcessorGroup {
  return p.status === "live"
    ? "in_use"
    : p.status === "behind_consent"
      ? "behind_consent"
      : "available_off";
}

/** The catalogue split into the page's three groups (order kept); "Available, off by default" is `availableOff`. */
export function processorGroups(catalogue: readonly ProcessorEntry[] = PROCESSOR_CATALOGUE): {
  readonly inUse: readonly ProcessorEntry[];
  readonly behindConsent: readonly ProcessorEntry[];
  readonly availableOff: readonly ProcessorEntry[];
} {
  return {
    inUse: catalogue.filter((p) => processorGroup(p) === "in_use"),
    behindConsent: catalogue.filter((p) => processorGroup(p) === "behind_consent"),
    availableOff: catalogue.filter((p) => processorGroup(p) === "available_off"),
  };
}

/** The register's words for where a processor works (apps/academorix/docs/src/internal/policies/processor-register.md). */
const REGISTER_WHERE: Readonly<Record<ProcessorWhere, string>> = {
  cell: "Our own cell",
  us: "United States",
  eu: "EU",
  saudi: "Saudi Arabia",
  uae: "UAE",
  global: "Global",
  device: "On the person's device",
  academy: "The academy's own endpoint",
  unconfirmed: "Not yet confirmed",
};

/** The register's words for a row's status. */
const REGISTER_STATUS: Readonly<Record<ProcessorStatus, string>> = {
  live: "In use",
  behind_consent: "Behind consent",
  off: "Off by default",
  when_configured: "Off until configured",
};

/**
 * One row of the readable register (apps/academorix/docs/src/internal/policies/processor-register.md) as its cells: name, purpose, where (with the
 * place when it says more), personal data, status. processors-register.test.ts compares the file with these.
 */
export function processorRegisterCells(p: ProcessorEntry): readonly string[] {
  const where =
    p.location && p.location !== p.where
      ? `${REGISTER_WHERE[p.where]} (${p.location})`
      : REGISTER_WHERE[p.where];
  const data =
    p.personalData === null
      ? "Not traced yet"
      : p.personalData.length === 0
        ? "None"
        : p.personalData.join("; ");
  return [p.name, p.purpose, where, data, REGISTER_STATUS[p.status]];
}

/** Where a row's data stays inside the UAE: our own cell, the person's device, or a UAE government service. */
const STAYS_IN_THE_UAE: ReadonlySet<ProcessorWhere> = new Set<ProcessorWhere>([
  "cell",
  "device",
  "uae",
]);

/**
 * The Data residency page's "What leaves the UAE" list, as facts (never copy): one row per processor that works
 * outside the UAE (not in our own cell, not on the person's device, not a UAE government service), projected from
 * the catalogue so the page can never name a processor the registry does not hold, or leave one out. A row whose
 * `where` is "unconfirmed" has `placeConfirmed: false` and the place "Location being confirmed": the page must say
 * so, never a country. The prose (title, body) stays with the content team; this is the data each row is drawn from.
 */
export interface ResidencyRow {
  readonly key: string;
  readonly name: string;
  readonly category: ProcessorCategory;
  readonly purpose: string;
  readonly where: Exclude<ProcessorWhere, "cell" | "device" | "uae">;
  /** "United States", "European Union (eu-north-1)", "Location being confirmed", ... */
  readonly place: string;
  /** The region is a confirmed fact (false: "being confirmed", the page names no country). */
  readonly placeConfirmed: boolean;
  /** What it receives; [] = no personal data by rule; null = not traced yet. */
  readonly personalData: readonly string[] | null;
  readonly group: ProcessorGroup;
  readonly status: ProcessorStatus;
  readonly turnedOnBy: ProcessorTurnedOnBy;
  readonly note: string;
}

/** The page's words for where a row that leaves the UAE works. */
const RESIDENCY_PLACE: Readonly<Record<ResidencyRow["where"], string>> = {
  us: "United States",
  eu: "European Union",
  saudi: "Saudi Arabia",
  global: "Wherever the service runs (a global network)",
  academy: "Wherever the academy points it",
  unconfirmed: "Location being confirmed",
};

const RESIDENCY_GROUP_ORDER: Readonly<Record<ProcessorGroup, number>> = {
  in_use: 0,
  behind_consent: 1,
  available_off: 2,
};

/**
 * Where the cell runs while it is on interim hosting (ACA-3137): the interim entry's facts
 * (`INTERIM_REGION_REGISTRY` in ./data-regions.ts), never a sentence. Present on the list only for
 * a build that names an interim entry.
 */
export interface ResidencyHostedIn {
  readonly key: InterimRegion["key"];
  readonly interim: true;
  /** "EU (Italy)". */
  readonly label: string;
  readonly cloud: InterimRegion["cloud"];
  /** "eu-south-1". */
  readonly cloudRegion: string;
  /** ISO 3166-1 alpha-2 of the hosting country ("IT"). */
  readonly country: string;
  /** "Milan, Italy". */
  readonly place: string;
  /** The data region whose academies the cell serves meanwhile ("uae"). */
  readonly serves: InterimRegion["serves"];
}

/** The Data residency list: what leaves the UAE (in use, behind consent, available but off; then category, name). */
export function residencyList(
  catalogue: readonly ProcessorEntry[] = PROCESSOR_CATALOGUE,
  opts: { readonly interim?: InterimRegion | null } = {},
): {
  readonly asOf: string;
  readonly leaves: readonly ResidencyRow[];
  /** Names that stay in the UAE (our own cell, the device, a UAE government service): "everything else stays". */
  readonly stays: readonly string[];
  /** Where the cell runs while on interim hosting (only with `opts.interim`; absent by default). */
  readonly hostedIn?: ResidencyHostedIn;
} {
  const leaves: ResidencyRow[] = [];
  const stays: string[] = [];
  for (const p of catalogue) {
    if (STAYS_IN_THE_UAE.has(p.where)) {
      stays.push(p.name);
      continue;
    }
    const where = p.where as ResidencyRow["where"];
    const named = where === "us" || where === "eu" || where === "saudi";
    leaves.push({
      key: p.key,
      name: p.name,
      category: p.category,
      purpose: p.purpose,
      where,
      place:
        named && p.location && p.location !== p.where
          ? `${RESIDENCY_PLACE[where]} (${p.location})`
          : RESIDENCY_PLACE[where],
      placeConfirmed: where !== "unconfirmed",
      personalData: p.personalData,
      group: processorGroup(p),
      status: p.status,
      turnedOnBy: p.turnedOnBy,
      note: p.note,
    });
  }
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  leaves.sort(
    (a, b) =>
      RESIDENCY_GROUP_ORDER[a.group] - RESIDENCY_GROUP_ORDER[b.group] ||
      cmp(a.category, b.category) ||
      cmp(a.name, b.name),
  );
  const base = { asOf: PROCESSOR_CATALOGUE_AS_OF, leaves, stays: stays.sort(cmp) };
  const i = opts.interim;
  if (!i) return base;
  return {
    ...base,
    hostedIn: {
      key: i.key,
      interim: true,
      label: i.label.en,
      cloud: i.cloud,
      cloudRegion: i.cloudRegion,
      country: i.hosting.country,
      place: i.hosting.name.en,
      serves: i.serves,
    },
  };
}

/** One row by key; undefined for a key the catalogue does not hold. */
export const processorEntry = (key: string): ProcessorEntry | undefined =>
  PROCESSOR_CATALOGUE.find((p) => p.key === key);

/** What is wrong with a catalogue ([] = nothing): unique keys, every field filled, no Intercom or Better Stack row. */
export function processorCatalogueProblems(catalogue: readonly ProcessorEntry[]): string[] {
  const out: string[] = [];
  const keys = new Set<string>();
  for (const p of catalogue) {
    if (keys.has(p.key)) out.push(`duplicate key ${p.key}`);
    keys.add(p.key);
    if (!/^[a-z][A-Za-z0-9]*$/.test(p.key)) out.push(`key ${p.key} must be camelCase`);
    for (const f of ["name", "purpose", "note", "evidence"] as const)
      if (!p[f].trim()) out.push(`${p.key} has an empty ${f}`);
    if (/intercom|better\s?stack/i.test(`${p.key} ${p.name}`))
      out.push(`${p.key}: Intercom and Better Stack are not processors of ours`);
    if (p.selfHosted && p.where !== "cell" && p.key !== "gatus")
      out.push(`${p.key} is self-hosted but not in the cell`);
    if (p.where === "unconfirmed" && p.location !== null)
      out.push(`${p.key}: an unconfirmed region has no location`);
  }
  return out;
}
