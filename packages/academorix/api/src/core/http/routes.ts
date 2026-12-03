/**
 * @file routes.ts
 * @description Purpose: The HTTP adapter's method table: each contract method mapped to its Encore endpoint, plus the per-area tables it spreads.
 * Boundary: no tenant or scope is ever sent (the session decides them); mapping only, no product logic.
 * Runtime: the HTTP adapter (browser, React Native, node).
 * Governing contract: ADR 0018 (contract and adapters); AGENTS.md rule 1.
 */
import { attendanceAtRisk, coachWorkload, type Me } from "@academorix/domain";

import type { AcademorixClient, AdminAthleteQuery, AthleteDetail, EventDetail } from "../client";
import { ApiError } from "../errors";
import type Client from "../generated/encore-client";
import { newIdempotencyKey } from "../idempotency";
import type { ShareSnapshot } from "../platform/shares";
import { signInContextFromWire, signInDiscoveryFromWire } from "../platform/sign-in-realm";
import type { SignupOutboxEntry } from "../platform/signup";
import type { TenancySnapshot } from "../platform/tenancy";
import { clampLimit, collectAll, MAX_PAGE_SIZE } from "./pagination";
import { ACTIVITY_ROUTES } from "./routes-activity";
import { ASSISTANT_ROUTES } from "./routes-assistant";
import { ONBOARDING_ROUTES } from "./routes-onboarding";
import { CALENDAR_ROUTES } from "./routes-calendar";
import { CARE_ROUTES } from "./routes-care";
import { CONFIG_ROUTES } from "./routes-config";
import { DEVELOPMENT_ROUTES } from "./routes-development";
import { COMMUNITY_ROUTES } from "./routes-community";
import { ENGAGE_ROUTES } from "./routes-engage";
import { FINANCE_ROUTES } from "./routes-finance";
import { COMPETITION_ROUTES } from "./routes-competition";
import { MATCH_ROUTES } from "./routes-match";
import { STORIES_ROUTES } from "./routes-stories";
import { MONEY_ROUTES } from "./routes-money";
import { OAUTH_ROUTES } from "./routes-oauth";
import { ASSISTANT_APPROVALS_ROUTES } from "./routes-assistant-approvals";
import { ASSISTANT_BRIEF_ROUTES } from "./routes-assistant-brief";
import { SESSION_UNITS_ROUTES } from "./routes-session-units";
import { SHOP_ROUTES } from "./routes-shop";
import { FAMILY_INVITE_ROUTES } from "./routes-family-invites";
import { HISTORY_IMPORT_ROUTES } from "./routes-history-import";
import { FILES_ROUTES } from "./routes-files";
import { SHOWCASE_ROUTES } from "./routes-showcase";
import { SEARCH_ROUTES } from "./routes-search";
import { OPS_ROUTES } from "./routes-ops";
import { GO_LIVE_REQUIREMENTS_ROUTES } from "./routes-go-live-requirements";
import { SAFEGUARDING_LEAD_ROUTES } from "./routes-safeguarding-lead";
import { HELD_INVITES_ROUTES } from "./routes-held-invites";
import { OPS2_ROUTES } from "./routes-ops2";
import { PERSON_REGISTRY_ROUTES } from "./routes-person-registry";
import { SETTINGS_ROUTES } from "./routes-settings";
import { STRUCTURE_ROUTES } from "./routes-structure";
import { STUDIO_ROUTES } from "./routes-studio";
import { SUPPORT_ROUTES } from "./routes-support";
import { WEBSITE_ROUTES } from "./routes-website";
import { WEBSITE_CONTENT_ROUTES } from "./routes-website-content";
import { MARKETING_ROUTES } from "./routes-marketing";
import { SITE_REVAMP_ROUTES } from "./routes-site-revamp";
import { OPS_WEBSITE_ROUTES } from "./routes-ops-website";
import { SITE_OFFERS_ROUTES } from "./routes-site-offers";
import { MEDIADAY_ROUTES } from "./routes-mediaday";
import { SITE_TEAMS_ROUTES } from "./routes-site-teams";
import { APP_INSTALL_ROUTES } from "./routes-app-install";
import { WEBSITE_ASKS_ROUTES } from "./routes-website-asks";
import { WEBSITE_WORDS_ROUTES } from "./routes-website-words";
import { INVITES_ROUTES } from "./routes-invites";
import { TRIALS_ROUTES } from "./routes-trials";
import { WEARABLES_ROUTES } from "./routes-wearables";
import { VIDEO_ROUTES } from "./routes-video";
import { HIGHLIGHT_ROUTES } from "./routes-highlights";
import { TRIAL_VIDEO_ROUTES } from "./routes-trial-video";
import { SKILLS_ROUTES } from "./routes-skills";
import { VERIFICATION_ROUTES } from "./routes-verification";
import { WORKFLOW_ROUTES } from "./routes-workflows";
import { OCR_ROUTES } from "./routes-ocr";
import { WALLET_ROUTES } from "./routes-wallet";
import { WORKFORCE_BOARD_ROUTES } from "./routes-workforce-board";
import { WORKFORCE_ROUTES } from "./routes-workforce";
import { INSPECTION_HANDSHAKE_ROUTES } from "./routes-inspection-handshake";
import { WORKFORCE_HANDOVER_ROUTES } from "./routes-workforce-handover";
import { STAFF_CLAIMS_ROUTES } from "./routes-staff-claims";
import { STAFF_STATUS_ROUTES } from "./routes-staff-status";
import { WEBHOOKS_ROUTES } from "./routes-webhooks";
import { FORMS_ROUTES } from "./routes-forms";
import { HIRE_ROUTES } from "./routes-hire";
import { CAMERAS_ROUTES } from "./routes-cameras";

/*
 * The method map: which contract methods are served by an Encore endpoint. A method listed
 * here is `http` once its service is switched on (`DEFAULT_HTTP_SERVICES`, or the app's
 * `…_API_SERVICES` env); every other method of `AcademorixClient` rejects with
 * `NotAvailableError` (`coverage.ts` derives the report from this table — keep it the only
 * source).
 *
 * Why per service and not per method: a screen reads and writes the same records, so a
 * service is switched on (or off, like the person registry) as a whole.
 *
 * Adding one when a backend agent lands an endpoint:
 *   1. `pnpm --filter @academorix/backend gen:client` (the generated client gains the method);
 *   2. the service's wire type is checked against the contract in `services/platform/service-kit/__tests__/contracts.test.ts`;
 *   3. one entry below, then `pnpm academorix api coverage`.
 *
 * Wire types widen branded ids and literal unions to `string`; the contract check (2) is what
 * makes the `wire()` cast below honest.
 */

export interface RouteContext {
  /**
   * The generated Encore client, already wired with auth, scope header, retries. Each service's
   * code loads on its first call (`service-client.ts`): call methods on it in place.
   */
  readonly enc: Client;
  /** The current time in ms. Wall clock in the apps; the contract test pins it to the recording. */
  now(): number;
  /** Remember the latest tenancy snapshot (drives a bearer JWT's invalidation on a tenant switch). */
  tenancyChanged(snapshot: TenancySnapshot): void;
  /** The active scope sent with every call (the header switcher), if any. */
  scopePath?(): string | null | undefined;
  /**
   * Register `forget` for state a route holds per person or academy: it runs on sign-out and when
   * the active tenant changes.
   */
  onSessionReset?(forget: () => void): void;
}

export interface HttpRoute<K extends keyof AcademorixClient> {
  /** The Encore service that serves it — the unit `areas` switches on (see `client.ts`). */
  service: string;
  /** `METHOD /path` — shown in the coverage report. */
  endpoint: string;
  impl: (ctx: RouteContext) => AcademorixClient[K];
}

export type HttpRoutes = { [K in keyof AcademorixClient]?: HttpRoute<K> };

/** Wire → contract. See the header: the contract check lives in the backend. */
const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
/** Contract inputs use readonly arrays; the generated params are mutable — same fields. */
const w = <T>(v: T) => v as Writable<T>;
type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer U)[]
    ? Writable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Writable<T[K]> }
      : T;
const orUndefined = <T>(v: T | null | undefined): T | undefined => v ?? undefined;

/**
 * Services switched on by default. A mapped service missing here is `off` in the coverage
 * report: its methods reject with `NotAvailableError` (the person registry, until the owner's
 * data-residency decision). Pass `services: "all"` (or a list) to switch one on.
 */
export const DEFAULT_HTTP_SERVICES: readonly string[] = [
  "tenancy",
  "identity",
  "audit",
  // Settings framework (spec 049): every SettingsFrameworkApi method is mapped (routes-settings.ts).
  "settings",
  "people",
  "scheduling",
  "attendance",
  // Goals (2026-09-29), then tests, norms, PB suggestions, pathways, scouting, awards and the
  // player card's extras (DEVELOP, 2026-10-03, routes-development.ts).
  "development",
  // Grants (Settings → Users & access): list / give / change / revoke are all mapped.
  "iam",
  // Operations (BE-2, 2026-09-30): inbox, preferences, push devices, academy defaults,
  // announcements (feed, audience, send / schedule) and the delivery log — every method mapped.
  "notifications",
  // Safety core: pickup people + codes, gate verify / release, the pickup log, incidents +
  // sign-off + RTP, ratio / pickup / autonomy policies, consents + access log, emergency
  // broadcast + roll call; safeguarding cases (DSL rota) and staff credentials (routes-care.ts).
  "safety",
  // Medical: status counts, the card, the profile, clearances and injuries (routes-care.ts).
  "medical",
  // Documents: the review queue (reject), file slots over signed URLs (files), templates,
  // e-signature. Add / edit / verify stay people's (already on).
  "documents",
  // Uploads (private bucket, signed URLs): routes-files.ts. Every FileDropzone goes through it.
  "files",
  // Facilities (BE-2 afternoon): list + settings + subdivide + bookings / day / utilisation,
  // and the app's availability, bookings and my bookings — every method mapped.
  "facilities",
  // Money (BE-1, 2026-09-30): invoices (list, issue, void, remind, transfer / cash payments),
  // memberships (board + desk changes, payer actions), the family home's billing half, wallet
  // and saved cards (Stripe SetupIntent), orders, refunds, returns, discounts. Disputes, cases,
  // payment plans and the ZATCA preview are on with "commerce" too (screens hidden in the pilot).
  "commerce",
  // Coach Studio (DEVELOP, 2026-10-03): every StudioApi method is mapped (boards, drills, plans,
  // lineups, archive, session attach, my-role cards) — routes-studio.ts.
  "studio",
  // Competitions: list / detail / create, fixtures, results, reschedule (not in the pilot).
  "competition",
  // Wearables (DEVELOP, 2026-10-03): every Footbar method is mapped — status, connect / confirm /
  // disconnect, sessions, EPTS quote / fetch / timeline, the integration overview (routes-wearables
  // .ts) plus the coach's `teamLoad` / `eventLoad` (routes-competition.ts).
  "wearables",
  // Video analysis (phase 5a): every VideoAnalysisApi method is mapped (routes-video.ts); the
  // server answers not_found while `video.analysis` is off, and the screens sit behind that flag.
  "video-analysis",
  // Engagement (ENGAGE, 2026-10-03): every messaging, reports + dashboard analytics and front-desk
  // method is mapped (routes-engage.ts). Approvals stay people's (already on).
  "messaging",
  "reports",
  "frontdesk",
  // Academy community (spec 055): feed, stories, comments, reactions, moderation, live. The
  // module flag hides it and the service refuses every call while the flag is off.
  "community",
  // Calendar sync: state, prefs, connect (OAuth redirect) / disconnect (calendar-sync).
  "calendar-sync",
  // Assistant capabilities + saved prompts (services/academorix/assistant) over the AI engine's settings
  // (services/platform/ai, apps/academorix/docs/src/internal/adr/0007-ai-engine.md).
  "assistant",
  "ai",
  // Onboarding (045): journey runs, drafts, summary, sample data.
  "onboarding",
  // Support access + help (spec 046): grants, the session marker, operator console, tickets.
  "support",
  // Share links (card / award / goal): the records they name are http now.
  "shares",
  // Finance (DEVELOP, 2026-10-03): expenses (setup, list, submit, decide, pay, vendors,
  // categories, recurring) and payroll (profiles, preview, runs, adjustments, approve, bank / WPS
  // export, paid) — routes-finance.ts; the P&L view (`financeOverview`) is in routes-ops2.ts.
  "finance",
  // Remote config (spec 042): the bootstrap and member payloads. Always on in practice —
  // createHttpClient never switches it off (an app needs it before anything else).
  "config",
  // Marketing (spec 048 Phase 1): campaigns, audiences, templates, reports, settings, consent
  // (routes-marketing.ts). The console shows the area behind the `marketing` module flag.
  "marketing",
  // Record identity + Activity (spec 056 §14, §16): display ids, QR tokens, comments
  // (routes-activity.ts).
  "activity",
  // Verified badges (16.6 / 17.6) + an admin's verification request (routes-verification.ts).
  "verification",
  // Document scans (row 12.13): submit, review, confirm / discard / retry (routes-ocr.ts).
  "ocr",
  // Wallet passes (row 2.21): list / issue / revoke (routes-wallet.ts).
  "wallet",
  // Workforce (ACA-937): duty tasks, task templates, checklists, shifts, insight, hours to pay
  // (routes-workforce.ts). The console shows the area behind the `workforce` module flag.
  "workforce",
  // The inspection handshake's academy side (ACA-859, ACA-1975): the confirm step, with the person's
  // presence proof (routes-inspection-handshake.ts). The server checks `inspections.confirm`.
  "handshake",
  // Outbound webhooks (20.29 + 2.35): endpoints, catalog, delivery log, replay (routes-webhooks.ts).
  "webhooks",
  // Custom fields (row 2.52b): list / create / update / archive (routes-structure.ts).
  "structure",
  // Academy-authored forms (row 12.37): list, drafts, publish, the published renderer (routes-forms.ts).
  "forms",
  // Media day portraits (ACA-867): list, one, request, cancel (routes-mediaday.ts). The module flag
  // `mediaday` is off everywhere until its privacy assessment is signed; the server refuses while off.
  "mediaday",
];

export const HTTP_ROUTES: HttpRoutes = {
  // --- tenancy (services/platform/tenancy) + identity.switchTenant --------------------------------
  tenancy: {
    service: "tenancy",
    endpoint: "GET /tenancy/context",
    impl: (c) => async () => {
      const s = await wire<TenancySnapshot>(c.enc.tenancy.context());
      c.tenancyChanged(s);
      return s;
    },
  },
  switchTenant: {
    service: "identity",
    endpoint: "POST /identity/switch-tenant",
    impl: (c) => async (input) => {
      const s = await wire<TenancySnapshot>(
        c.enc.identity.switchTenant({
          idempotencyKey: input.idempotencyKey,
          tenantId: input.tenantId,
        }),
      );
      c.tenancyChanged(s);
      return s;
    },
  },
  requestAccountDeletion: {
    service: "identity",
    endpoint: "POST /identity/me/deletion",
    impl: (c) => (input) =>
      c.enc.identity.requestDeletion({
        idempotencyKey: input.idempotencyKey,
      }),
  },
  dataExportStatus: {
    service: "identity",
    endpoint: "GET /identity/me/data-export",
    impl: (c) => () => wire(c.enc.identity.dataExportStatus()),
  },
  requestDataExport: {
    service: "identity",
    endpoint: "POST /identity/me/data-export",
    impl: (c) => (input) =>
      wire(c.enc.identity.requestDataExport({ idempotencyKey: input.idempotencyKey })),
  },
  confirmSecondFactor: {
    service: "identity",
    endpoint: "POST /identity/me/step-up",
    impl: (c) => (input) => wire(c.enc.identity.stepUp({ ...input })),
  },
  requestSecondFactorCode: {
    service: "identity",
    endpoint: "POST /identity/me/step-up/code",
    impl: (c) => (input) =>
      wire(c.enc.identity.sendStepUpCode({ idempotencyKey: input.idempotencyKey })),
  },
  // ACA-2901 f4: the email-unlock notice's "This wasn't me" link.
  endEverySessionFromNotice: {
    service: "identity",
    endpoint: "POST /identity/me/wasnt-me",
    impl: (c) => (input) =>
      wire(c.enc.identity.wasntMe({ idempotencyKey: input.idempotencyKey, token: input.token })),
  },
  lockOperatorSession: {
    service: "identity",
    endpoint: "POST /identity/me/operator-session/lock",
    impl: (c) => (input) =>
      wire(
        c.enc.identity.lockOperatorAuthority({
          idempotencyKey: input.idempotencyKey,
          ...(input.reason ? { reason: input.reason } : {}),
        }),
      ),
  },
  // The session lock and the passkey step-up on the existing session (CTO 27 Nov 2026).
  sessionLock: {
    service: "identity",
    endpoint: "GET /identity/me/session-lock",
    impl: (c) => () => wire(c.enc.identity.mySessionLock()),
  },
  lockSession: {
    service: "identity",
    endpoint: "POST /identity/me/session-lock",
    impl: (c) => (input) =>
      wire(
        c.enc.identity.lockMySession({
          idempotencyKey: input.idempotencyKey,
          ...(input.reason ? { reason: input.reason } : {}),
        }),
      ),
  },
  passkeyStepUpOptions: {
    service: "identity",
    endpoint: "POST /identity/me/step-up/passkey/options",
    impl: (c) => () => wire(c.enc.identity.passkeyStepUpOptions()),
  },
  confirmSecondFactorWithPasskey: {
    service: "identity",
    endpoint: "POST /identity/me/step-up/passkey/verify",
    impl: (c) => (input) =>
      wire(
        c.enc.identity.passkeyStepUpVerify({
          idempotencyKey: input.idempotencyKey,
          response: input.response,
        }),
      ),
  },
  reportPasskeyFailure: {
    service: "identity",
    endpoint: "POST /identity/passkey/client-failed",
    // ACA-2765: the three value-free facts only; never a credential id, an email or a message.
    impl: (c) => (input) =>
      wire(
        c.enc.identity.reportPasskeyClientFailure({
          ceremony: input.ceremony,
          name: input.name,
          app: input.app,
        }),
      ),
  },
  // Operator recovery (ACA-2707): the requester's own side; the Ops side is in routes-support.ts.
  myOperatorRecovery: {
    service: "identity",
    endpoint: "GET /identity/me/operator-recovery",
    impl: (c) => () => wire(c.enc.identity.myOperatorRecovery()),
  },
  requestOperatorRecovery: {
    service: "identity",
    endpoint: "POST /identity/me/operator-recovery",
    impl: (c) => (input) =>
      wire(c.enc.identity.requestOperatorRecovery({ idempotencyKey: input.idempotencyKey })),
  },
  cancelMyOperatorRecovery: {
    service: "identity",
    endpoint: "POST /identity/me/operator-recovery/cancel",
    impl: (c) => (input) =>
      wire(c.enc.identity.cancelMyOperatorRecovery({ idempotencyKey: input.idempotencyKey })),
  },
  saveMyProfile: {
    service: "identity",
    endpoint: "PATCH /identity/me/profile",
    impl: (c) => (input) => wire(c.enc.identity.saveMyProfile({ ...input })),
  },
  saveMyAvatar: {
    service: "identity",
    endpoint: "PATCH /identity/me/avatar",
    impl: (c) => (input) =>
      wire(
        c.enc.identity.saveMyAvatar({
          idempotencyKey: input.idempotencyKey,
          avatar: input.avatar as never,
        }),
      ),
  },
  // --- academy closure (apps/academorix/docs/src/internal/policies/tenant-erasure.md) — `services/platform/tenancy/src/modules/erasure/actions/erasure.action.ts`
  academyClosure: {
    service: "tenancy",
    endpoint: "GET /tenancy/close",
    impl: (c) => () => wire(c.enc.tenancy.closureStatus()),
  },
  closeAcademy: {
    service: "tenancy",
    endpoint: "POST /tenancy/close",
    impl: (c) => (input) => wire(c.enc.tenancy.closeAcademy({ ...input })),
  },
  cancelAcademyClosure: {
    service: "tenancy",
    endpoint: "POST /tenancy/close/cancel",
    impl: (c) => (input) => wire(c.enc.tenancy.cancelClosing({ ...input })),
  },
  closureCertificate: {
    service: "tenancy",
    endpoint: "GET /tenancy/close/certificate",
    impl: (c) => () => wire(c.enc.tenancy.closureCertificate()),
  },
  saveScopeNode: {
    service: "tenancy",
    endpoint: "POST /tenancy/scopes",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.saveScopeNode({
          idempotencyKey: input.idempotencyKey,
          ...(input.id ? { id: input.id } : {}),
          type: input.type,
          parentId: input.parentId,
          name: input.name,
        }),
      ),
  },
  setScopeLevels: {
    service: "tenancy",
    endpoint: "POST /tenancy/scope-levels",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.setScopeLevels({
          idempotencyKey: input.idempotencyKey,
          config: input.config as Parameters<Client["tenancy"]["setScopeLevels"]>[0]["config"],
          dryRun: input.dryRun,
        }),
      ),
  },

  // --- self-serve sign-up (identity/signup.ts, tenancy/signup.ts) + the academy's plan ------
  registerAccount: {
    service: "identity",
    endpoint: "POST /signup/account",
    impl: (c) => (input) => wire(c.enc.identity.registerAccount(input)),
  },
  signupStatus: {
    service: "identity",
    endpoint: "POST /signup/status",
    impl: (c) => (input) => wire(c.enc.identity.signupStatus(input)),
  },
  resendVerification: {
    service: "identity",
    endpoint: "POST /signup/resend",
    impl: (c) => (input) => wire(c.enc.identity.resendVerification(input)),
  },
  requestPasswordReset: {
    service: "identity",
    endpoint: "POST /identity/password/forgot",
    impl: (c) => (input) => wire(c.enc.identity.forgotPassword(input)),
  },
  resetPassword: {
    service: "identity",
    endpoint: "POST /identity/password/reset",
    impl: (c) => (input) => wire(c.enc.identity.resetPassword(input)),
  },
  // A member's self-serve recovery (ACA-2768): public, the person can't sign in.
  startMemberRecovery: {
    service: "identity",
    endpoint: "POST /identity/recovery/start",
    impl: (c) => (input) => wire(c.enc.identity.startMemberRecovery(input)),
  },
  verifyMemberRecovery: {
    service: "identity",
    endpoint: "POST /identity/recovery/verify",
    impl: (c) => (input) => wire(c.enc.identity.verifyMemberRecovery(input)),
  },
  memberRecoveryStatus: {
    service: "identity",
    endpoint: "POST /identity/recovery/status",
    impl: (c) => (input) => wire(c.enc.identity.memberRecoveryStatus(input)),
  },
  cancelMemberRecovery: {
    service: "identity",
    endpoint: "POST /identity/recovery/cancel",
    impl: (c) => (input) => wire(c.enc.identity.cancelMemberRecovery(input)),
  },
  signupOutbox: {
    service: "identity",
    endpoint: "GET /dev/signup-outbox",
    impl: (c) => async (email) =>
      (await wire<{ entry: SignupOutboxEntry | null }>(c.enc.identity.signupOutbox({ email })))
        .entry,
  },
  verifyAccount: {
    service: "identity",
    endpoint: "(Better Auth's own verify link)",
    // Over http the emailed link is Better Auth's: it verifies, signs the browser in and
    // redirects to the callbackURL. There is nothing to complete from the page.
    impl: () => async () => {
      throw new ApiError("failed_precondition", "Open the link from your email to continue");
    },
  },
  signupAvailability: {
    service: "identity",
    endpoint: "GET /signup/availability",
    impl: (c) => () => wire(c.enc.identity.signupAvailability()),
  },
  workspaceSlugAvailability: {
    service: "tenancy",
    endpoint: "GET /signup/slug-availability",
    impl: (c) => (slug) => wire(c.enc.tenancy.workspaceSlugAvailability({ slug })),
  },
  signupDataRegions: {
    service: "tenancy",
    endpoint: "GET /signup/data-regions",
    impl: (c) => () => wire(c.enc.tenancy.signupDataRegions()),
  },
  // Sign-in by realm (ADR 0056): both public, read by the auth pages before anyone signs in.
  signInContext: {
    service: "tenancy",
    endpoint: "GET /public/sign-in/context",
    impl: (c) => async (host) => signInContextFromWire(await c.enc.tenancy.signInContext({ host })),
  },
  discoverSignIn: {
    service: "identity",
    endpoint: "POST /public/sign-in/discover",
    impl: (c) => async (input) =>
      signInDiscoveryFromWire(
        await c.enc.identity.discoverSignIn({ host: input.host, email: input.email }),
      ),
  },
  createAcademy: {
    service: "tenancy",
    endpoint: "POST /signup/academy",
    impl: (c) => async (input) => {
      // ACA-2769: the answer's credential (a bearer app's new token, already handed to its token
      // store by the transport, and the Set-Cookie header) is not the screen's: it is dropped here
      // so it never sits in a query cache.
      const {
        setCookie: _cookie,
        sessionToken: _token,
        ...created
      } = await c.enc.tenancy.createAcademy({
        idempotencyKey: input.idempotencyKey,
        name: input.name,
        sports: [...input.sports],
        country: input.country,
        language: input.language,
        slug: input.slug,
        ...(input.dataRegion ? { dataRegion: input.dataRegion } : {}),
        inviteCode: input.inviteCode,
        ...(input.attribution ? { attribution: { ...input.attribution } } : {}),
        ...(input.documentLocale ? { documentLocale: input.documentLocale } : {}),
      });
      return wire(created);
    },
  },
  academyPlan: {
    service: "tenancy",
    endpoint: "GET /tenancy/plan",
    impl: (c) => () => wire(c.enc.tenancy.academyPlan()),
  },
  academySuspension: {
    service: "tenancy",
    endpoint: "GET /tenancy/suspension",
    impl: (c) => () => wire(c.enc.tenancy.academySuspension()),
  },
  readiness: {
    service: "tenancy",
    endpoint: "GET /tenancy/readiness",
    impl: (c) => () => wire(c.enc.tenancy.getReadiness()),
  },
  goLive: {
    service: "tenancy",
    endpoint: "POST /tenancy/go-live",
    impl: (c) => (input) => wire(c.enc.tenancy.goLive({ idempotencyKey: input.idempotencyKey })),
  },
  chooseAcademyPlan: {
    service: "tenancy",
    endpoint: "POST /tenancy/plan/choose",
    impl: (c) => (input) =>
      wire(c.enc.tenancy.choosePlan({ idempotencyKey: input.idempotencyKey, plan: input.plan })),
  },
  academyBilling: {
    service: "tenancy",
    endpoint: "GET /tenancy/billing",
    impl: (c) => () => wire(c.enc.tenancy.academyBilling()),
  },
  subscribeAcademyPlan: {
    service: "tenancy",
    endpoint: "POST /tenancy/billing/subscribe",
    impl: (c) => (input) => wire(c.enc.tenancy.subscribeAcademyPlan({ ...input })),
  },
  academyUsageLedger: {
    service: "tenancy",
    endpoint: "GET /tenancy/billing/usage",
    impl: (c) => () => wire(c.enc.tenancy.academyUsageLedger()),
  },
  academyAddOnStacking: {
    service: "tenancy",
    endpoint: "GET /tenancy/add-ons/stacking",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.academyAddOnStacking(
          input?.adding?.length ? { adding: [...input.adding] } : {},
        ),
      ),
  },
  billingAddOns: {
    service: "tenancy",
    endpoint: "GET /tenancy/billing/add-ons",
    impl: (c) => () => wire(c.enc.tenancy.billingAddOns()),
  },
  buyAddOn: {
    service: "tenancy",
    endpoint: "POST /tenancy/billing/add-ons/:addOn/buy",
    impl: (c) => (input) =>
      wire(c.enc.tenancy.buyAddOn(input.addOn, { idempotencyKey: input.idempotencyKey })),
  },
  cancelAddOn: {
    service: "tenancy",
    endpoint: "POST /tenancy/billing/add-ons/:addOn/cancel",
    impl: (c) => (input) =>
      wire(c.enc.tenancy.cancelAddOn(input.addOn, { idempotencyKey: input.idempotencyKey })),
  },
  academyBillingPortal: {
    service: "tenancy",
    endpoint: "POST /tenancy/billing/portal",
    impl: (c) => (input) => wire(c.enc.tenancy.billingPortal({ returnUrl: input.returnUrl })),
  },
  buyAiTopUp: {
    service: "tenancy",
    endpoint: "POST /tenancy/billing/ai-top-up",
    impl: (c) => (input) => wire(c.enc.tenancy.buyAiTopUp({ ...input })),
  },
  buyVideoTopUp: {
    service: "tenancy",
    endpoint: "POST /tenancy/billing/video-top-up",
    impl: (c) => (input) => wire(c.enc.tenancy.buyVideoTopUp({ ...input })),
  },
  // --- access grants (services/platform/iam/src/modules/grants/actions/api.action.ts) — Settings → Users & access ------------------
  accessGrants: {
    service: "iam",
    endpoint: "GET /iam/grants",
    impl:
      (c) =>
      async (q = {}) =>
        wire(
          await collectAll((cursor) =>
            c.enc.iam.listGrants({
              ...(q.subjectUserId ? { subjectUserId: q.subjectUserId } : {}),
              ...(q.includeRevoked ? { includeRevoked: true } : {}),
              cursor,
              limit: MAX_PAGE_SIZE,
            }),
          ),
        ),
  },
  giveAccessGrant: {
    service: "iam",
    endpoint: "POST /iam/grants",
    impl: (c) => (input) => wire(c.enc.iam.createGrant(w({ ...input }))),
  },
  changeAccessGrant: {
    service: "iam",
    endpoint: "PATCH /iam/grants/:id",
    impl: (c) => (input) => {
      const { id, ...rest } = input;
      return wire(c.enc.iam.updateGrant(id, w(rest)));
    },
  },
  revokeAccessGrant: {
    service: "iam",
    endpoint: "PUT /iam/grants/:id/revoke",
    impl: (c) => (id) => wire(c.enc.iam.revokeGrant(id)),
  },
  customRoles: {
    service: "iam",
    endpoint: "GET /iam/custom-roles",
    impl: (c) => async () => wire((await c.enc.iam.listCustomRoles()).items),
  },
  createCustomRole: {
    service: "iam",
    endpoint: "POST /iam/custom-roles",
    impl: (c) => (input) => wire(c.enc.iam.createCustomRole(w({ ...input }))),
  },
  updateCustomRole: {
    service: "iam",
    endpoint: "PATCH /iam/custom-roles/:id",
    impl: (c) => (input) => {
      const { id, ...rest } = input;
      return wire(c.enc.iam.updateCustomRole(id, w(rest)));
    },
  },
  deleteCustomRole: {
    service: "iam",
    endpoint: "DELETE /iam/custom-roles/:id",
    impl: (c) => (id) => wire(c.enc.iam.deleteCustomRole(id)),
  },
  // --- theming (spec 043: services/platform/tenancy/src/modules/theme/actions/theme.action.ts, services/id/identity/src/modules/identity/actions/appearance.action.ts) -----
  tenantTheme: {
    service: "tenancy",
    endpoint: "GET /tenancy/theme",
    impl: (c) => () => wire(c.enc.tenancy.tenantTheme()),
  },
  saveTenantTheme: {
    service: "tenancy",
    endpoint: "PATCH /tenancy/theme",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.saveTenantTheme({
          idempotencyKey: input.idempotencyKey,
          theme: input.theme ? { ...input.theme, logo: { ...input.theme.logo } } : null,
        }),
      ),
  },
  brandImportPreview: {
    service: "tenancy",
    endpoint: "POST /tenancy/branding/import-preview",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.brandImportPreview({
          idempotencyKey: input.idempotencyKey,
          website: input.website,
        }),
      ),
  },
  brandImportLogo: {
    service: "tenancy",
    endpoint: "POST /tenancy/branding/import-logo",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.brandImportLogo({
          idempotencyKey: input.idempotencyKey,
          website: input.website,
        }),
      ),
  },
  myAppearance: {
    service: "identity",
    endpoint: "GET /identity/me/appearance",
    impl: (c) => () => wire(c.enc.identity.myAppearance()),
  },
  saveMyAppearance: {
    service: "identity",
    endpoint: "PATCH /identity/me/appearance",
    impl: (c) => (input) => wire(c.enc.identity.saveMyAppearance({ ...input })),
  },
  mySecurity: {
    service: "identity",
    endpoint: "GET /identity/me/security",
    impl: (c) => () => wire(c.enc.identity.mySecurity()),
  },
  // --- verified badges (services/platform/verification, 16.6 / 17.6) -----------------------------
  verificationBadges: {
    service: "verification",
    endpoint: "GET /verification/badges",
    impl: (c) => (userIds) => wire(c.enc.verification.badges({ userIds: userIds.join(",") })),
  },
  mySignInHistory: {
    service: "identity",
    endpoint: "GET /identity/me/security/history",
    impl: (c) => (q) => wire(c.enc.identity.mySignInHistory({ ...q })),
  },
  academySignIns: {
    service: "identity",
    endpoint: "GET /identity/security/sign-ins",
    impl: (c) => (q) => wire(c.enc.identity.academySignIns({ ...q })),
  },
  resetStaffSecondStep: {
    service: "identity",
    endpoint: "POST /identity/staff/:userId/second-step/reset",
    impl: (c) => (i) =>
      wire(
        c.enc.identity.resetStaffSecondStep(i.userId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  // --- account changes (ACA-2771, services/id/identity/{password-change,email-change*}.ts) ---
  changeMyPassword: {
    service: "identity",
    endpoint: "POST /identity/me/password",
    impl: (c) => (i) =>
      wire(
        c.enc.identity.changeMyPassword({
          idempotencyKey: i.idempotencyKey,
          ...(i.currentPassword !== undefined ? { currentPassword: i.currentPassword } : {}),
          newPassword: i.newPassword,
          ...(i.signOutOtherDevices !== undefined
            ? { signOutOtherDevices: i.signOutOtherDevices }
            : {}),
        }),
      ),
  },
  myEmailChange: {
    service: "identity",
    endpoint: "GET /identity/me/email/change",
    impl: (c) => () => wire(c.enc.identity.myEmailChange()),
  },
  changeMyEmail: {
    service: "identity",
    endpoint: "POST /identity/me/email/change",
    impl: (c) => (i) =>
      wire(
        c.enc.identity.changeMyEmail({ idempotencyKey: i.idempotencyKey, newEmail: i.newEmail }),
      ),
  },
  confirmMyEmail: {
    service: "identity",
    endpoint: "POST /identity/me/email/confirm",
    impl: (c) => (i) =>
      wire(c.enc.identity.confirmMyEmail({ idempotencyKey: i.idempotencyKey, code: i.code })),
  },
  cancelMyEmailChange: {
    service: "identity",
    endpoint: "DELETE /identity/me/email/change",
    impl: (c) => (i) =>
      wire(c.enc.identity.cancelMyEmailChange({ idempotencyKey: i.idempotencyKey })),
  },
  undoEmailChange: {
    service: "identity",
    endpoint: "POST /identity/email/undo",
    impl: (c) => (i) =>
      wire(c.enc.identity.undoEmailChange({ idempotencyKey: i.idempotencyKey, token: i.token })),
  },
  proposeStaffEmail: {
    service: "identity",
    endpoint: "POST /identity/staff/:userId/email/propose",
    impl: (c) => (i) =>
      wire(
        c.enc.identity.proposeStaffEmail(i.userId, {
          idempotencyKey: i.idempotencyKey,
          newEmail: i.newEmail,
        }),
      ),
  },
  staffEmailProposal: {
    service: "identity",
    endpoint: "GET /identity/staff/:userId/email/proposal",
    impl: (c) => (userId) => wire(c.enc.identity.staffEmailProposal(userId)),
  },
  withdrawStaffEmailProposal: {
    service: "identity",
    endpoint: "DELETE /identity/staff/:userId/email/proposal",
    impl: (c) => (i) =>
      wire(
        c.enc.identity.withdrawStaffEmailProposal(i.userId, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  // --- trusted devices (ACA-2770, services/id/identity/src/modules/identity/actions/trusted-devices.ts) -----------------
  trustThisDevice: {
    service: "identity",
    endpoint: "POST /identity/me/trusted-devices",
    impl: (c) => (i) => wire(c.enc.identity.trustThisDevice({ idempotencyKey: i.idempotencyKey })),
  },
  myTrustedDevices: {
    service: "identity",
    endpoint: "GET /identity/me/trusted-devices",
    impl: (c) => (i) =>
      wire(
        c.enc.identity.myTrustedDevices(
          i?.deviceToken !== undefined ? { deviceToken: i.deviceToken } : {},
        ),
      ),
  },
  forgetMyTrustedDevice: {
    service: "identity",
    endpoint: "DELETE /identity/me/trusted-devices/:id",
    impl: (c) => (i) =>
      wire(c.enc.identity.forgetMyTrustedDevice(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  forgetMyTrustedDevices: {
    service: "identity",
    endpoint: "DELETE /identity/me/trusted-devices",
    impl: (c) => (i) =>
      wire(c.enc.identity.forgetMyTrustedDevices({ idempotencyKey: i.idempotencyKey })),
  },
  // --- account + business entities (services/platform/tenancy/src/modules/tenancy/actions/account.action.ts) ------------------------
  account: {
    service: "tenancy",
    endpoint: "GET /account",
    impl: (c) => () => wire(c.enc.tenancy.account()),
  },
  renameAccount: {
    service: "tenancy",
    endpoint: "PATCH /account",
    impl: (c) => (input) => wire(c.enc.tenancy.renameAccount({ ...input })),
  },
  scopeSettings: {
    service: "tenancy",
    endpoint: "GET /settings/:key",
    impl: (c) => async (key) => wire((await c.enc.tenancy.scopeSettings(key)).values),
  },
  saveScopeSettings: {
    service: "tenancy",
    endpoint: "PATCH /settings/:key",
    impl: (c) => async (input) =>
      wire(
        (
          await c.enc.tenancy.saveScopeSettings(input.key, {
            idempotencyKey: input.idempotencyKey,
            values: w(input.values) as never,
          })
        ).values,
      ),
  },
  // --- policy texts (services/platform/tenancy/src/modules/tenancy/actions/policies.action.ts) --------------------------------------
  policies: {
    service: "tenancy",
    endpoint: "GET /policies",
    impl: (c) => () => wire(c.enc.tenancy.policies()),
  },
  policyVersions: {
    service: "tenancy",
    endpoint: "GET /policies/:kind/versions",
    impl: (c) => async (kind) => wire((await c.enc.tenancy.policyVersions(kind)).versions),
  },
  savePolicyDraft: {
    service: "tenancy",
    endpoint: "PUT /policies/:kind/draft",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.savePolicyDraft(i.kind, { idempotencyKey: i.idempotencyKey, body: i.body }),
      ),
  },
  discardPolicyDraft: {
    service: "tenancy",
    endpoint: "DELETE /policies/:kind/draft",
    impl: (c) => async (i) => {
      await c.enc.tenancy.discardPolicyDraft(i.kind);
    },
  },
  startPolicyFromStarter: {
    service: "tenancy",
    endpoint: "POST /policies/:kind/starter",
    impl: (c) => (i) =>
      wire(c.enc.tenancy.startPolicyFromStarter(i.kind, { idempotencyKey: i.idempotencyKey })),
  },
  publishPolicy: {
    service: "tenancy",
    endpoint: "POST /policies/:kind/publish",
    impl: (c) => (i) =>
      wire(c.enc.tenancy.publishPolicy(i.kind, { idempotencyKey: i.idempotencyKey })),
  },
  accountAcademies: {
    service: "tenancy",
    endpoint: "GET /account/academies",
    impl: (c) => async () => wire((await c.enc.tenancy.accountAcademies()).academies),
  },
  myOrganizations: {
    service: "tenancy",
    endpoint: "GET /me/organizations",
    impl: (c) => async () => wire((await c.enc.tenancy.myOrganizations()).organizations),
  },
  organizationHome: {
    service: "tenancy",
    endpoint: "GET /organizations/:id/home",
    impl: (c) => (id) => wire(c.enc.tenancy.organizationHome(id)),
  },
  organizationBilling: {
    service: "tenancy",
    endpoint: "GET /account/billing",
    impl: (c) => () => wire(c.enc.tenancy.organizationBilling()),
  },
  organizationMap: {
    service: "tenancy",
    endpoint: "GET /account/map",
    impl: (c) => () => wire(c.enc.tenancy.organizationMap()),
  },
  organizationMembers: {
    service: "tenancy",
    endpoint: "GET /organizations/:id/members",
    impl: (c) => async (id) => wire((await c.enc.tenancy.organizationMembersList(id)).members),
  },
  endOrganizationSessions: {
    service: "tenancy",
    endpoint: "POST /organizations/:id/sessions/end",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.endOrganizationSessions(input.organizationId, {
          idempotencyKey: input.idempotencyKey,
          includeMine: input.includeMine,
        }),
      ),
  },
  myRealms: {
    service: "tenancy",
    endpoint: "GET /me/realms",
    impl: (c) => async () => wire((await c.enc.tenancy.myRealms()).realms),
  },
  businessEntities: {
    service: "tenancy",
    endpoint: "GET /account/entities",
    impl: (c) => async () => wire((await c.enc.tenancy.businessEntities()).entities),
  },
  createBusinessEntity: {
    service: "tenancy",
    endpoint: "POST /account/entities",
    impl: (c) => (input) => wire(c.enc.tenancy.createBusinessEntity({ ...input })),
  },
  updateBusinessEntity: {
    service: "tenancy",
    endpoint: "PATCH /account/entities/:id",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.updateBusinessEntity(input.id, {
          idempotencyKey: input.idempotencyKey,
          patch: input.patch as Parameters<Client["tenancy"]["updateBusinessEntity"]>[1]["patch"],
        }),
      ),
  },
  setEntityVatStatus: {
    service: "tenancy",
    endpoint: "PUT /account/entities/:id/vat-status",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.setEntityVatStatus(input.id, {
          idempotencyKey: input.idempotencyKey,
          status: input.status,
          ...(input.vatNumber !== undefined ? { vatNumber: input.vatNumber } : {}),
          ...(input.effectiveFrom !== undefined ? { effectiveFrom: input.effectiveFrom } : {}),
        }),
      ),
  },
  setBusinessEntityStatus: {
    service: "tenancy",
    endpoint: "PUT /account/entities/:id/status",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.setBusinessEntityStatus(input.id, {
          idempotencyKey: input.idempotencyKey,
          status: input.status,
        }),
      ),
  },
  entityDocumentUrl: {
    service: "tenancy",
    endpoint: "GET /account/entities/:entityId/documents/:fileId",
    impl: (c) => (input) => wire(c.enc.tenancy.entityDocumentUrl(input.entityId, input.fileId)),
  },
  requestEntityVerification: {
    service: "tenancy",
    endpoint: "PUT /account/entities/:id/verification",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.requestEntityVerification(input.id, {
          idempotencyKey: input.idempotencyKey,
        }),
      ),
  },

  // --- audit (services/platform/audit) -------------------------------------------------------------
  auditLog: {
    service: "audit",
    endpoint: "GET /audit/log",
    impl:
      (c) =>
      (filter = {}) =>
        wire(
          c.enc.audit.auditLog({
            ...filter,
            cursor: orUndefined(filter.cursor),
            limit:
              filter.limit === undefined ? undefined : Math.min(100, Math.max(1, filter.limit)),
          }),
        ),
  },
  recordHistory: {
    service: "audit",
    endpoint: "GET /audit/history/:targetType/:targetId",
    impl: (c) => (targetType, targetId) => wire(c.enc.audit.recordHistory(targetType, targetId)),
  },
  revealAuditEvent: {
    service: "audit",
    endpoint: "POST /audit/reveal",
    impl: (c) => (input) =>
      wire(
        c.enc.audit.revealAuditEvent({
          eventId: input.eventId,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
        }),
      ),
  },
  verifyAuditChain: {
    service: "audit",
    endpoint: "POST /audit/verify",
    impl: (c) => () => wire(c.enc.audit.verifyAuditChain()),
  },
  auditSummary: {
    service: "audit",
    endpoint: "GET /audit/summary",
    impl: (c) => () => wire(c.enc.audit.auditSummary()),
  },
  // The AI activity view (ACA-2745): the server checks audit.view, the flag and every filter.
  aiActivity: {
    service: "audit",
    endpoint: "GET /audit/ai-activity",
    impl:
      (c) =>
      (filter = {}) =>
        wire(
          c.enc.audit.aiActivity({
            ...filter,
            cursor: orUndefined(filter.cursor),
            limit: filter.limit === undefined ? undefined : Math.min(50, Math.max(1, filter.limit)),
          }),
        ),
  },
  myAiActivity: {
    service: "audit",
    endpoint: "GET /audit/ai-activity/mine",
    impl:
      (c) =>
      (filter = {}) =>
        wire(
          c.enc.audit.myAiActivity({
            ...filter,
            cursor: orUndefined(filter.cursor),
            limit: filter.limit === undefined ? undefined : Math.min(50, Math.max(1, filter.limit)),
          }),
        ),
  },
  exportAiActivity: {
    service: "audit",
    endpoint: "POST /audit/ai-activity/export",
    impl: (c) => (input) => wire(c.enc.audit.exportAiActivity(input)),
  },

  // --- product services (be-people / be-ops / be-money / …) -----------------------------
  // Same name on both sides, the contract's input fits the endpoint's params, and the
  // contract's result fits the wire (`routes.fit.ts` pins the last part at typecheck).
  addFacilityBlock: {
    service: "facilities",
    endpoint: "POST /facilities/blocks",
    impl: (c) => (i) => wire(c.enc.facilities.addFacilityBlock(w(i))),
  },
  bookFacility: {
    service: "facilities",
    endpoint: "POST /facilities/book",
    impl: (c) => (i) => wire(c.enc.facilities.bookFacility(w(i))),
  },
  cancelSession: {
    service: "scheduling",
    endpoint: "POST /schedule/cancel",
    impl: (c) => (i) => wire(c.enc.scheduling.cancelSession(w(i))),
  },
  createCalendarFeed: {
    service: "scheduling",
    endpoint: "POST /calendar/feeds",
    impl: (c) => (i) => wire(c.enc.scheduling.createCalendarFeed(w(i))),
  },
  createFacilityBooking: {
    service: "facilities",
    endpoint: "POST /facilities/bookings",
    impl: (c) => (i) => wire(c.enc.facilities.createFacilityBooking(w(i))),
  },
  createLead: {
    service: "people",
    endpoint: "POST /people/leads",
    impl: (c) => (i) => wire(c.enc.people.createLead(w(i))),
  },
  enrollAthlete: {
    service: "people",
    endpoint: "POST /people/enrollments",
    impl: (c) => (i) => wire(c.enc.people.enrollAthlete(w(i))),
  },
  setEnrollmentCustomAttributes: {
    service: "people",
    endpoint: "PUT /people/enrollments/:enrollmentId/custom-attributes",
    impl: (c) => (i) =>
      wire(
        c.enc.people.setEnrollmentCustomAttributes(i.enrollmentId, {
          idempotencyKey: i.idempotencyKey,
          values: { ...i.values },
        }),
      ),
  },
  venues: {
    service: "facilities",
    endpoint: "GET /facilities/venues",
    impl: (c) => () => wire(c.enc.facilities.venues()),
  },
  venueModel: {
    service: "facilities",
    endpoint: "GET /facilities/venues/:venueId/model",
    impl: (c) => (q) => wire(c.enc.facilities.venueModel(q.venueId, { draft: q.draft ?? false })),
  },
  venueVersions: {
    service: "facilities",
    endpoint: "GET /facilities/venues/:venueId/versions",
    impl: (c) => (q) => wire(c.enc.facilities.venueVersions(q.venueId)),
  },
  venueTour: {
    service: "facilities",
    endpoint: "GET /facilities/venues/:venueId/tour",
    impl: (c) => (q) => wire(c.enc.facilities.venueTour(q.venueId)),
  },
  setVenueTour: {
    service: "facilities",
    endpoint: "PUT /facilities/venues/:venueId/tour",
    impl: (c) => (i) => wire(c.enc.facilities.setVenueTour(i.venueId, w(i))),
  },
  venueCameraPlan: {
    service: "facilities",
    endpoint: "GET /facilities/venues/:venueId/camera-plan",
    impl: (c) => (q) => wire(c.enc.facilities.venueCameraPlan(q.venueId)),
  },
  addPlannedCamera: {
    service: "facilities",
    endpoint: "POST /facilities/venues/:venueId/camera-plan/cameras",
    impl: (c) => (i) => wire(c.enc.facilities.addPlannedCamera(i.venueId, w(i))),
  },
  updatePlannedCamera: {
    service: "facilities",
    endpoint: "PUT /facilities/venues/:venueId/camera-plan/cameras/:cameraId",
    impl: (c) => (i) => wire(c.enc.facilities.updatePlannedCamera(i.venueId, i.cameraId, w(i))),
  },
  removePlannedCamera: {
    service: "facilities",
    endpoint: "PUT /facilities/venues/:venueId/camera-plan/cameras/:cameraId/remove",
    impl: (c) => (i) => wire(c.enc.facilities.removePlannedCamera(i.venueId, i.cameraId, w(i))),
  },
  venueImagery: {
    service: "facilities",
    endpoint: "GET /facilities/map/imagery",
    impl: (c) => () => wire(c.enc.facilities.venueImagery({})),
  },
  venueLive: {
    service: "facilities",
    endpoint: "GET /facilities/venues/:venueId/live",
    impl: (c) => (q) => wire(c.enc.facilities.venueLive(q.venueId, { at: q.at })),
  },
  saveVenueDraft: {
    service: "facilities",
    endpoint: "PUT /facilities/venues/:venueId/draft",
    impl: (c) => (i) => wire(c.enc.facilities.saveVenueDraft(i.venueId, w(i))),
  },
  publishVenue: {
    service: "facilities",
    endpoint: "POST /facilities/venues/:venueId/publish",
    impl: (c) => (i) => wire(c.enc.facilities.publishVenue(i.venueId, w(i))),
  },
  restoreVenueVersion: {
    service: "facilities",
    endpoint: "POST /facilities/venues/:venueId/versions/:version/restore",
    impl: (c) => (i) => wire(c.enc.facilities.restoreVenueVersion(i.venueId, i.version, w(i))),
  },
  draftVenueFromText: {
    service: "facilities",
    endpoint: "POST /facilities/venues/:venueId/draft-from-text",
    impl: (c) => (i) => wire(c.enc.facilities.draftVenueFromText(i.venueId, w(i))),
  },
  facilityDay: {
    service: "facilities",
    endpoint: "GET /facilities/day",
    impl: (c) => (i) => wire(c.enc.facilities.facilityDay(w(i))),
  },
  facilityUtilisation: {
    service: "facilities",
    endpoint: "GET /facilities/utilisation",
    impl: (c) => (i) => wire(c.enc.facilities.facilityUtilisation(w(i))),
  },
  // Recurring hires and deposits (row 2.34).
  facilityHireSeries: {
    service: "facilities",
    endpoint: "GET /facilities/series",
    impl: (c) => async (q) => wire((await c.enc.facilities.facilityHireSeries({ ...q })).items),
  },
  previewFacilityHireSeries: {
    service: "facilities",
    endpoint: "POST /facilities/series/preview",
    impl: (c) => (d) => wire(c.enc.facilities.previewFacilityHireSeries(w(d) as never)),
  },
  createFacilityHireSeries: {
    service: "facilities",
    endpoint: "POST /facilities/series",
    impl: (c) => (i) => wire(c.enc.facilities.createFacilityHireSeries(w(i) as never)),
  },
  skipFacilityHireOccurrence: {
    service: "facilities",
    endpoint: "PUT /facilities/series/:seriesId/occurrences/:bookingId/skip",
    impl: (c) => (i) =>
      wire(
        c.enc.facilities.skipFacilityHireOccurrence(i.seriesId, i.bookingId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  cancelFacilityHireSeries: {
    service: "facilities",
    endpoint: "PUT /facilities/series/:seriesId/cancel",
    impl: (c) => (i) =>
      wire(
        c.enc.facilities.cancelFacilityHireSeries(i.seriesId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  settleFacilityDeposit: {
    service: "facilities",
    endpoint: "PUT /facilities/bookings/:bookingId/deposit",
    impl: (c) => (i) =>
      wire(
        c.enc.facilities.settleFacilityDeposit(i.bookingId, {
          idempotencyKey: i.idempotencyKey,
          decision: i.decision,
          reason: i.reason,
        }),
      ),
  },
  importAthletes: {
    service: "people",
    endpoint: "POST /people/athletes/import",
    impl: (c) => (i) => wire(c.enc.people.importAthletes(w(i))),
  },
  importGuardians: {
    service: "people",
    endpoint: "POST /people/guardians/import",
    impl: (c) => (i) => wire(c.enc.people.importGuardians(w(i))),
  },
  joinWaitlist: {
    service: "people",
    endpoint: "POST /people/waitlist",
    impl: (c) => (i) => wire(c.enc.people.joinWaitlist(w(i))),
  },
  previewFacilityBooking: {
    service: "facilities",
    endpoint: "POST /facilities/bookings/preview",
    impl: (c) => (i) => wire(c.enc.facilities.previewFacilityBooking(w(i))),
  },
  requestTransfer: {
    service: "people",
    endpoint: "POST /people/transfers",
    impl: (c) => (i) => wire(c.enc.people.requestTransfer(w(i))),
  },
  runWaitlist: {
    service: "people",
    endpoint: "POST /people/waitlist/run",
    impl: (c) => (i) => wire(c.enc.people.runWaitlist(w(i))),
  },
  saveVendor: {
    service: "finance",
    endpoint: "POST /finance/vendors",
    impl: (c) => (i) => wire(c.enc.finance.saveVendor(w(i))),
  },
  submitRegistration: {
    service: "people",
    endpoint: "POST /people/registrations",
    impl: (c) => (i) => wire(c.enc.people.submitRegistration(w(i))),
  },
  addDocument: {
    service: "people",
    endpoint: "POST /people/athletes/:athleteId/documents",
    impl: (c) => (i) => wire(c.enc.people.addDocument(i.athleteId, w(i))),
  },
  bookTrial: {
    service: "people",
    endpoint: "POST /people/leads/:id/trial",
    impl: (c) => (i) => wire(c.enc.people.bookTrial(i.leadId, w(i))),
  },
  bookableFacilities: {
    service: "facilities",
    endpoint: "GET /facilities/bookable",
    impl: (c) => () => wire(c.enc.facilities.bookableFacilities()),
  },
  bulkUpdateAthletes: {
    service: "people",
    endpoint: "POST /people/athletes/bulk",
    impl: (c) => (i) => wire(c.enc.people.bulkUpdateAthletes(w(i))),
  },
  calendarFeeds: {
    service: "scheduling",
    endpoint: "GET /calendar/feeds",
    impl: (c) => () => wire(c.enc.scheduling.calendarFeeds()),
  },
  cancelFacilityBooking: {
    service: "facilities",
    endpoint: "PUT /facilities/bookings/:bookingId/cancel",
    impl: (c) => (i) => wire(c.enc.facilities.cancelFacilityBooking(i.bookingId, w(i))),
  },
  cancelMyFacilityBooking: {
    service: "facilities",
    endpoint: "PUT /facilities/my-bookings/:bookingId/cancel",
    impl: (c) => (i) => wire(c.enc.facilities.cancelMyFacilityBooking(i.bookingId, w(i))),
  },
  chaseRsvps: {
    service: "scheduling",
    endpoint: "POST /events/:id/chase",
    impl: (c) => (i) => wire(c.enc.scheduling.chaseRsvps(i.eventId, w(i))),
  },
  completeTransfer: {
    service: "people",
    endpoint: "PUT /people/transfers/:transferId/complete",
    impl: (c) => (i) => wire(c.enc.people.completeTransfer(i.transferId, w(i))),
  },
  createSessions: {
    service: "scheduling",
    endpoint: "POST /schedule/sessions",
    impl: (c) => (i) => wire(c.enc.scheduling.createSessions(w(i))),
  },
  decideExpenses: {
    service: "finance",
    endpoint: "POST /finance/expenses/decide",
    impl: (c) => (i) => wire(c.enc.finance.decideExpenses({ ...w(i), ids: [...i.expenseIds] })),
  },
  decideRegistration: {
    service: "people",
    endpoint: "PUT /people/registrations/:id/decision",
    impl: (c) => (i) => wire(c.enc.people.decideRegistration(i.registrationId, w(i))),
  },
  decideTransfer: {
    service: "people",
    endpoint: "PUT /people/transfers/:transferId/decision",
    impl: (c) => (i) => wire(c.enc.people.decideTransfer(i.transferId, w(i))),
  },
  endEnrollment: {
    service: "people",
    endpoint: "PUT /people/enrollments/:enrollmentId/end",
    impl: (c) => (i) => wire(c.enc.people.endEnrollment(i.enrollmentId, w(i))),
  },
  extendOffer: {
    service: "people",
    endpoint: "PUT /people/offers/:offerId/extend",
    impl: (c) => (i) => wire(c.enc.people.extendOffer(i.offerId, w(i))),
  },
  familyEnrollment: {
    service: "people",
    endpoint: "GET /people/family/enrollment",
    impl: (c) => () => wire(c.enc.people.familyEnrollment()),
  },
  logLeadActivity: {
    service: "people",
    endpoint: "POST /people/leads/:id/activities",
    impl: (c) => (i) => wire(c.enc.people.logLeadActivity(i.leadId, w(i))),
  },
  messageLeads: {
    service: "people",
    endpoint: "POST /people/leads/message",
    impl: (c) => (i) => wire(c.enc.people.messageLeads(w(i))),
  },
  moveLead: {
    service: "people",
    endpoint: "PUT /people/leads/:id/stage",
    impl: (c) => (i) => wire(c.enc.people.moveLead(i.leadId, w(i))),
  },
  moveSession: {
    service: "scheduling",
    endpoint: "POST /schedule/move",
    impl: (c) => (i) => wire(c.enc.scheduling.moveSession(w(i))),
  },
  payExpenses: {
    service: "finance",
    endpoint: "POST /finance/expenses/pay",
    impl: (c) => (i) => wire(c.enc.finance.payExpenses({ ...w(i), ids: [...i.expenseIds] })),
  },
  previewSessionDraft: {
    service: "scheduling",
    endpoint: "POST /schedule/sessions/preview",
    impl: (c) => (i) => wire(c.enc.scheduling.previewSessionDraft(w(i))),
  },
  previewSessionMove: {
    service: "scheduling",
    endpoint: "POST /schedule/move/preview",
    impl: (c) => (i) => wire(c.enc.scheduling.previewSessionMove(w(i))),
  },
  recordTrial: {
    service: "people",
    endpoint: "PUT /people/trial-bookings/:bookingId",
    impl: (c) => (i) => wire(c.enc.people.recordTrial(i.bookingId, w(i))),
  },
  registrationOptions: {
    service: "people",
    endpoint: "GET /people/registration-options",
    impl: (c) => () => wire(c.enc.people.registrationOptions()),
  },
  removeFacilityBlock: {
    service: "facilities",
    endpoint: "PUT /facilities/blocks/:blockId/remove",
    impl: (c) => (i) => wire(c.enc.facilities.removeFacilityBlock(i.blockId, w(i))),
  },
  removeFromWaitlist: {
    service: "people",
    endpoint: "PUT /people/waitlist/:entryId/remove",
    impl: (c) => (i) => wire(c.enc.people.removeFromWaitlist(i.entryId, w(i))),
  },
  removeGuardianLink: {
    service: "people",
    endpoint: "DELETE /people/athletes/:athleteId/guardians/:userId",
    impl: (c) => (i) => wire(c.enc.people.removeGuardianLink(i.athleteId, i.userId, w(i))),
  },
  suspendGuardianLink: {
    service: "people",
    endpoint: "PUT /people/athletes/:athleteId/guardians/:userId/suspend",
    impl: (c) => (i) =>
      wire(
        c.enc.people.suspendGuardianLink(i.athleteId, i.userId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  reactivateGuardianLink: {
    service: "people",
    endpoint: "PUT /people/athletes/:athleteId/guardians/:userId/reactivate",
    impl: (c) => (i) =>
      wire(
        c.enc.people.reactivateGuardianLink(i.athleteId, i.userId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  respondOffer: {
    service: "people",
    endpoint: "PUT /people/offers/:offerId/respond",
    impl: (c) => (i) => wire(c.enc.people.respondOffer(i.offerId, w(i))),
  },
  revokeCalendarFeed: {
    service: "scheduling",
    endpoint: "PUT /calendar/feeds/:id/revoke",
    impl: (c) => (i) => wire(c.enc.scheduling.revokeCalendarFeed(i.feedId)),
  },
  sendOffer: {
    service: "people",
    endpoint: "POST /people/waitlist/:entryId/offer",
    impl: (c) => (i) => wire(c.enc.people.sendOffer(i.entryId, w(i))),
  },
  setAthleteStatus: {
    service: "people",
    endpoint: "PUT /people/athletes/:id/status",
    impl: (c) => (i) => wire(c.enc.people.setAthleteStatus(i.athleteId, w(i))),
  },
  setConsents: {
    service: "people",
    endpoint: "PUT /people/athletes/:athleteId/consents",
    impl: (c) => (i) => wire(c.enc.people.setConsents(i.athleteId, w(i))),
  },
  setGuardianPreferences: {
    service: "people",
    endpoint: "PUT /people/athletes/:athleteId/preferences",
    impl: (c) => (i) => wire(c.enc.people.setGuardianPreferences(i.athleteId, w(i))),
  },
  saveAthleteAvatar: {
    service: "people",
    endpoint: "PATCH /people/athletes/:id/avatar",
    impl: (c) => (i) =>
      wire(
        c.enc.people.saveAthleteAvatar(i.athleteId, {
          idempotencyKey: i.idempotencyKey,
          avatar: i.avatar as never,
        }),
      ),
  },
  updateAthlete: {
    service: "people",
    endpoint: "PATCH /people/athletes/:id",
    impl: (c) => (i) => wire(c.enc.people.updateAthlete(i.athleteId, w(i))),
  },
  updateDocument: {
    service: "people",
    endpoint: "PATCH /people/documents/:documentId",
    impl: (c) => (i) => wire(c.enc.people.updateDocument(i.documentId, w(i))),
  },
  updateFacility: {
    service: "facilities",
    endpoint: "PATCH /facilities/:resourceId",
    impl: (c) => (i) => wire(c.enc.facilities.updateFacility(i.resourceId, w(i))),
  },
  updateLead: {
    service: "people",
    endpoint: "PATCH /people/leads/:id",
    impl: (c) => (i) => wire(c.enc.people.updateLead(i.leadId, w(i))),
  },
  upsertGuardianLink: {
    service: "people",
    endpoint: "PUT /people/athletes/:athleteId/guardians",
    impl: (c) => (i) => wire(c.enc.people.upsertGuardianLink(i.athleteId, w(i))),
  },
  archiveDocument: {
    service: "people",
    endpoint: "PUT /people/documents/:documentId/archive",
    impl: (c) => (i) => wire(c.enc.people.archiveDocument(i.documentId, w(i))),
  },
  replaceDocument: {
    service: "people",
    endpoint: "POST /people/documents/:documentId/replace",
    impl: (c) => (i) => wire(c.enc.people.replaceDocument(i.documentId, w(i))),
  },
  deleteDocument: {
    service: "people",
    endpoint: "DELETE /people/documents/:documentId",
    impl: (c) => (i) =>
      wire(c.enc.people.deleteDocument(i.documentId, { idempotencyKey: i.idempotencyKey })),
  },
  verifyDocument: {
    service: "people",
    endpoint: "PUT /people/documents/:documentId/verify",
    impl: (c) => (i) => wire(c.enc.people.verifyDocument(i.documentId, w(i))),
  },
  withdrawOffer: {
    service: "people",
    endpoint: "PUT /people/offers/:offerId/withdraw",
    impl: (c) => (i) => wire(c.enc.people.withdrawOffer(i.offerId, w(i))),
  },

  // --- the most-used flows: session, athletes, households, schedule, attendance -------------
  // (agent-be-http, 2026-09-29). `contract.test.ts` runs each against the fixture and pins the
  // response shape; `routes.fit.ts` → `ROUTE_SERVES` pins the wire at typecheck.

  me: {
    service: "identity",
    endpoint: "GET /identity/me",
    impl: (c) => async () => {
      let m = await c.enc.identity.me();
      // A fresh session has no academy yet: enter the first membership, as the fixture's
      // sign-in does (the console / mobile switchers change it later).
      if (!m.activeTenantId && m.memberships.length) {
        const s = await wire<TenancySnapshot>(
          c.enc.identity.switchTenant({
            idempotencyKey: newIdempotencyKey(),
            tenantId: m.memberships[0]!.tenant.id,
          }),
        );
        c.tenancyChanged(s);
        m = await c.enc.identity.me();
      }
      if (!m.activeTenantId)
        throw new ApiError("permission_denied", "This account isn't a member of any academy");
      return wire<Me>(m);
    },
  },

  adminAthletePage: {
    service: "people",
    endpoint: "GET /people/athletes",
    impl:
      (c) =>
      (q = {}) =>
        wire(c.enc.people.listAthletes({ ...athleteQuery(q), limit: clampLimit(q.limit) })),
  },
  adminAthletes: {
    service: "people",
    endpoint: "GET /people/athletes (every page)",
    impl:
      (c) =>
      async (q = {}) =>
        wire(
          await collectAll((cursor) =>
            c.enc.people.listAthletes({ ...athleteQuery(q), cursor, limit: MAX_PAGE_SIZE }),
          ),
        ),
  },
  adminAthlete: {
    service: "people",
    endpoint: "GET /people/athletes/:id",
    impl: (c) => (id) => wire(c.enc.people.getAthlete(id)),
  },
  athleteTimeline: {
    service: "people",
    endpoint: "GET /people/athletes/:id/timeline",
    impl: (c) => async (id) => wire((await c.enc.people.athleteTimeline(id)).entries),
  },
  athlete: {
    service: "people",
    endpoint: "GET /people/athletes/:id/profile (+ attendance)",
    impl: (c) => async (id) => {
      const { viewer, ...profile } = await c.enc.people.athleteProfile(id);
      const staffish = viewer === "coach" || viewer === "staff";
      const [rate, recent] = await Promise.all([
        c.enc.attendance
          .athleteAttendance(id, {})
          .then((r) => r.rate)
          .catch(() => null),
        recentSessions(
          c,
          id,
          profile.enrollments.map((e) => e.teamId),
          staffish,
        ).catch(() => []),
      ]);
      return wire<AthleteDetail>({
        ...profile,
        attendanceRate: rate,
        recent,
        canEditAttributes: viewer === "coach",
      });
    },
  },
  createAthlete: {
    service: "people",
    endpoint: "POST /people/athletes",
    impl: (c) => (i) => wire(c.enc.people.createAthlete(w(i) as never)),
  },
  quickAddAthlete: {
    service: "people",
    endpoint: "POST /people/athletes/quick-add",
    impl: (c) => (i) => wire(c.enc.people.quickAddAthlete(w(i))),
  },
  adminTransfers: {
    service: "people",
    endpoint: "GET /people/transfers",
    impl:
      (c) =>
      async (q = {}) =>
        wire((await c.enc.people.listTransfers({ ...q })).transfers),
  },
  adminEligibilityPreview: {
    service: "people",
    endpoint: "POST /people/eligibility-preview",
    impl: (c) => (q) => wire(c.enc.people.eligibilityPreview(w(q))),
  },
  adminTransferPreview: {
    service: "people",
    endpoint: "GET /people/transfer-preview",
    impl: (c) => (q) => wire(c.enc.people.transferPreview({ ...q })),
  },
  // Commerce's price list, switched with people: the athlete create flow offers these plans
  // and sends the chosen id back through `createAthlete` (fixture plan ids would not resolve).
  adminPlans: {
    service: "people",
    endpoint: "GET /commerce/plans",
    impl: (c) => async () => wire((await c.enc.commerce.membershipPlans()).plans),
  },
  adminLeads: {
    service: "people",
    endpoint: "GET /people/leads",
    impl:
      (c) =>
      (q = {}) =>
        wire(c.enc.people.leadBoard({ ...q })),
  },
  adminLead: {
    service: "people",
    endpoint: "GET /people/leads/:id",
    impl: (c) => (id) => wire(c.enc.people.getLead(id)),
  },
  adminRegistrations: {
    service: "people",
    endpoint: "GET /people/registrations",
    impl:
      (c) =>
      async (q = {}) =>
        wire((await c.enc.people.listRegistrations({ ...q })).registrations),
  },
  adminRegistration: {
    service: "people",
    endpoint: "GET /people/registrations/:id",
    impl: (c) => (id) => wire(c.enc.people.getRegistration(id)),
  },
  adminWaitlist: {
    service: "people",
    endpoint: "GET /people/waitlist",
    impl:
      (c) =>
      (q = {}) =>
        wire(c.enc.people.waitlistBoard({ ...q })),
  },
  adminOffers: {
    service: "people",
    endpoint: "GET /people/offers",
    impl:
      (c) =>
      async (q = {}) =>
        wire((await c.enc.people.listOffers({ ...q })).offers),
  },
  trialSessions: {
    service: "people",
    endpoint: "GET /people/trial-sessions",
    impl: (c) => async () => wire((await c.enc.people.trialSessions()).sessions),
  },
  adminHouseholds: {
    service: "people",
    endpoint: "GET /people/households",
    impl:
      (c) =>
      (q = {}) =>
        wire(
          c.enc.people.households({
            ...q,
            owing: q.owing || undefined,
            missingConsents: q.missingConsents || undefined,
            limit: clampLimit(q.limit),
          }),
        ),
  },
  events: {
    service: "scheduling",
    endpoint: "GET /events",
    impl: (c) => async (q) =>
      wire(
        (
          await c.enc.scheduling.events({
            from: q.from,
            to: q.to,
            view: q.view,
            ...(q.teamId ? { teamId: q.teamId } : {}),
            ...(q.athleteId ? { athleteId: q.athleteId } : {}),
          })
        ).items,
      ),
  },
  adminEvents: {
    service: "scheduling",
    endpoint: "GET /events?view=coach",
    impl: (c) => async (q) =>
      wire(
        (
          await c.enc.scheduling.events({
            from: q.from,
            to: q.to,
            view: "coach",
            ...(q.teamId ? { teamId: q.teamId } : {}),
            ...(q.kind ? { kind: q.kind } : {}),
          })
        ).items,
      ),
  },
  coachToday: {
    service: "scheduling",
    endpoint: "GET /events?view=coach (+ registers)",
    impl: (c) => async () => {
      const now = new Date(c.now());
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      const end = new Date(start.getTime() + DAY_MS);
      // 4 weeks back: the workload baseline (C1) and the at-risk window (C3) need them.
      const { items } = await c.enc.scheduling.events({
        from: new Date(start.getTime() - 28 * DAY_MS).toISOString(),
        to: new Date(end.getTime() + 7 * DAY_MS).toISOString(),
        view: "coach",
      });
      const at = (s: (typeof items)[number]) => Date.parse(s.event.startsAt);
      const today = items.filter((s) => at(s) >= start.getTime() && at(s) < end.getTime());
      const upcoming = items.filter(
        (s) => at(s) >= end.getTime() && s.event.status === "scheduled",
      );
      const started = items.filter((s) => s.event.status !== "cancelled" && at(s) <= now.getTime());
      const sheets = await Promise.all(
        started.map((s) => c.enc.attendance.attendance(s.event.id).catch(() => null)),
      );
      // Started in the last 7 days and the register isn't submitted yet (attendance owns it).
      const weekAgo = now.getTime() - 7 * DAY_MS;
      const attendanceDue = started.filter((s, i) => {
        const sheet = sheets[i];
        return at(s) >= weekAgo && sheet && (sheet.state === "draft" || sheet.state === "rejected");
      });
      const pendingRsvps = [...today, ...upcoming]
        .filter((s) => s.event.status === "scheduled")
        .reduce((n, s) => n + s.rsvp.pending, 0);
      const workload = coachWorkload(
        items.map((s) => ({
          startsAt: s.event.startsAt,
          endsAt: s.event.endsAt,
          status: s.event.status,
          athletes: s.rsvp.total,
        })),
        start.getTime(),
      );
      const risks = attendanceAtRisk(
        started.flatMap((s, i) => {
          const sheet = sheets[i];
          return sheet
            ? [
                {
                  eventId: s.event.id,
                  teamId: s.team.id,
                  startsAt: s.event.startsAt,
                  state: sheet.state,
                  marks: sheet.marks,
                },
              ]
            : [];
        }),
      );
      // Names from the team roster: an athlete who has since left it drops off the list.
      const teams = new Map(started.map((s) => [s.team.id, s.team]));
      const rosters = new Map(
        await Promise.all(
          [...new Set(risks.map((r) => r.teamId))].map(
            async (id) =>
              [
                id,
                await c.enc.people
                  .teamRosterEntries(id)
                  .then((r) => r.entries)
                  .catch(() => []),
              ] as const,
          ),
        ),
      );
      const atRisk = risks.flatMap((r) => {
        const entry = rosters.get(r.teamId)?.find((e) => e.athlete.id === r.athleteId);
        const team = teams.get(r.teamId);
        if (!entry || !team) return [];
        const { id, firstName, lastName, photoUrl } = entry.athlete;
        return [
          {
            athlete: { id, firstName, lastName, photoUrl },
            team,
            missed: r.missed,
            of: r.of,
            lastAttendedAt: r.lastAttendedAt,
          },
        ];
      });
      return wire({ today, upcoming, attendanceDue, pendingRsvps, workload, atRisk });
    },
  },
  event: {
    service: "scheduling",
    endpoint: "GET /events/:id (+ attendance)",
    impl: (c) => async (id) => {
      const d = await c.enc.scheduling.event(id);
      // The register belongs to attendance; the detail shows it to those who manage the team,
      // and only once someone has saved it (the fixture's "no sheet yet" is null too).
      const sheet = d.canManage ? await c.enc.attendance.attendance(id).catch(() => null) : null;
      return wire<EventDetail>({ ...d, attendance: sheet && sheet.version > 0 ? sheet : null });
    },
  },
  respondRsvp: {
    service: "scheduling",
    endpoint: "POST /events/:id/rsvp",
    impl: (c) => (i) =>
      wire(
        c.enc.scheduling.respondRsvp(i.eventId, {
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
          status: i.status,
          ...(i.note !== undefined ? { note: i.note } : {}),
          ...(i.expectedVersion !== undefined ? { expectedVersion: i.expectedVersion } : {}),
        }),
      ),
  },
  cancelEvent: {
    service: "scheduling",
    endpoint: "POST /schedule/cancel (+ GET /events/:id)",
    impl: (c) => async (i) => {
      await c.enc.scheduling.cancelSession({
        idempotencyKey: i.idempotencyKey,
        eventId: i.eventId,
        scope: "this",
        reason: i.reason,
      });
      return wire((await c.enc.scheduling.event(i.eventId)).event);
    },
  },
  scheduleBoard: {
    service: "scheduling",
    endpoint: "GET /schedule/board",
    impl: (c) => (q) => wire(c.enc.scheduling.scheduleBoard({ ...q })),
  },

  attendance: {
    service: "attendance",
    endpoint: "GET /attendance/:eventId",
    impl: (c) => (eventId) => wire(c.enc.attendance.attendance(eventId)),
  },
  myRegistersToday: {
    service: "attendance",
    endpoint: "GET /attendance/today",
    impl: (c) => async () => wire((await c.enc.attendance.myRegistersToday()).registers),
  },
  saveAttendance: {
    service: "attendance",
    endpoint: "POST /attendance/:eventId",
    impl: (c) => (i) =>
      wire(
        c.enc.attendance.saveAttendance(i.eventId, {
          idempotencyKey: i.idempotencyKey,
          marks: w(i.marks),
          version: i.version,
          submit: i.submit,
        }),
      ),
  },
  rejectAttendance: {
    service: "attendance",
    endpoint: "PUT /attendance/:eventId/reject",
    impl: (c) => (i) =>
      wire(
        c.enc.attendance.rejectAttendance(i.eventId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  lockAttendance: {
    service: "attendance",
    endpoint: "PUT /attendance/:eventId/lock",
    impl: (c) => (i) =>
      wire(c.enc.attendance.lockAttendance(i.eventId, { idempotencyKey: i.idempotencyKey })),
  },
  correctAttendanceMark: {
    service: "attendance",
    endpoint: "POST /attendance/:eventId/marks/:athleteId/correct",
    impl: (c) => (i) =>
      wire(
        c.enc.attendance.correctMark(i.eventId, i.athleteId, {
          idempotencyKey: i.idempotencyKey,
          status: i.status,
          minutesLate: i.minutesLate ?? null,
          reason: i.reason,
        }),
      ),
  },
  markAttendance: {
    service: "attendance",
    endpoint: "POST /attendance/:eventId/marks",
    impl: (c) => (i) =>
      wire(
        c.enc.attendance.markAthlete(i.eventId, {
          idempotencyKey: i.idempotencyKey,
          athleteId: i.mark.athleteId,
          status: i.mark.status,
          method: i.mark.method,
          note: i.mark.note,
          ...(i.observedAt ? { observedAt: i.observedAt } : {}),
          ...(i.sentAt ? { sentAt: i.sentAt } : {}),
        }),
      ),
  },

  // --- gate check-in credentials (blueprint §13.7) — `services/academorix/attendance/src/modules/attendance/actions/credentials.action.ts`
  accessCredentials: {
    service: "attendance",
    endpoint: "GET /attendance/credentials",
    impl: (c) => async (q) =>
      wire((await c.enc.attendance.listCredentials({ holderId: q?.holderId })).credentials),
  },
  reportAccessCredentialLost: {
    service: "attendance",
    endpoint: "PUT /attendance/credentials/:id/report-lost",
    impl: (c) => (i) =>
      wire(
        c.enc.attendance.reportCredentialLost(i.credentialId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  revokeAccessCredential: {
    service: "attendance",
    endpoint: "PUT /attendance/credentials/:id/revoke",
    impl: (c) => (i) =>
      wire(c.enc.attendance.revokeCredential(i.credentialId, { idempotencyKey: i.idempotencyKey })),
  },

  // --- goals (services/academorix/development) — goals' reads and writes are all mapped --------------
  athleteGoals: {
    service: "development",
    endpoint: "GET /development/athletes/:athleteId/goals",
    impl: (c) => (athleteId) => wire(c.enc.development.athleteGoals(athleteId)),
  },
  goal: {
    service: "development",
    endpoint: "GET /development/goals/:goalId",
    impl: (c) => (goalId) => wire(c.enc.development.goal(goalId)),
  },
  goalOptions: {
    service: "development",
    endpoint: "GET /development/athletes/:athleteId/goal-options",
    impl: (c) => (athleteId) => wire(c.enc.development.goalOptions(athleteId)),
  },
  teamGoals: {
    service: "development",
    endpoint: "GET /development/goals-overview",
    impl: (c) => (q) => wire(c.enc.development.teamGoals({ teamId: orUndefined(q?.teamId) })),
  },
  createGoal: {
    service: "development",
    endpoint: "POST /development/goals",
    impl: (c) => (i) => wire(c.enc.development.createGoal(w(i))),
  },
  decideGoal: {
    service: "development",
    endpoint: "PUT /development/goals/:goalId/decision",
    impl: (c) => (i) => wire(c.enc.development.decideGoal(i.goalId, w(i))),
  },
  checkInGoal: {
    service: "development",
    endpoint: "POST /development/goals/:goalId/check-ins",
    impl: (c) => (i) => wire(c.enc.development.checkInGoal(i.goalId, w(i))),
  },
  cheerGoal: {
    service: "development",
    endpoint: "POST /development/goals/:goalId/cheers",
    impl: (c) => (i) => wire(c.enc.development.cheerGoal(i.goalId, w(i))),
  },
  confirmMilestone: {
    service: "development",
    endpoint: "PUT /development/goals/:goalId/confirm",
    impl: (c) => (i) => wire(c.enc.development.confirmMilestone(i.goalId, w(i))),
  },
  extendGoal: {
    service: "development",
    endpoint: "PUT /development/goals/:goalId/extend",
    impl: (c) => (i) => wire(c.enc.development.extendGoal(i.goalId, w(i))),
  },
  dropGoal: {
    service: "development",
    endpoint: "PUT /development/goals/:goalId/drop",
    impl: (c) => (i) => wire(c.enc.development.dropGoal(i.goalId, w(i))),
  },
  goalSettings: {
    service: "development",
    endpoint: "GET /development/settings/goals",
    impl: (c) => () => wire(c.enc.development.goalSettings()),
  },
  saveGoalSettings: {
    service: "development",
    endpoint: "PUT /development/settings/goals",
    impl: (c) => (i) => wire(c.enc.development.saveGoalSettings(w(i))),
  },

  // --- share links (services/academorix/development) — their own switch, "shares": a card / award
  // share names a record the fixture still serves (awards, the card), so they go over http
  // with those reads, not with goals. `publicShare` needs no session (the landing reads it).
  createShareLink: {
    service: "shares",
    endpoint: "POST /development/shares",
    impl: (c) => (i) => wire(c.enc.development.createShareLink(w(i))),
  },
  // Trace leak f2: the share token travels in the BODY, never the API path.
  revokeShareLink: {
    service: "shares",
    endpoint: "POST /development/shares/revoke",
    impl: (c) => (i) =>
      wire(
        c.enc.development.revokeShareLinkByBody({
          idempotencyKey: i.idempotencyKey,
          token: i.token,
        }),
      ),
  },
  publicShare: {
    service: "shares",
    endpoint: "POST /public/shares/view",
    impl: (c) => async (token) =>
      (await wire<{ snapshot: ShareSnapshot | null }>(c.enc.development.publicShareView({ token })))
        .snapshot,
  },

  // Operations (BE-2): notifications, safety, medical status, documents + files.
  ...OPS_ROUTES,
  // Held family invites (V6): the count and "Send invites now".
  ...HELD_INVITES_ROUTES,
  ...GO_LIVE_REQUIREMENTS_ROUTES,
  // ACA-2881: naming the safeguarding lead (an owner asks, the member accepts).
  ...SAFEGUARDING_LEAD_ROUTES,
  ...FAMILY_INVITE_ROUTES,
  ...FILES_ROUTES,
  // Showcase (spec 059): pieces, the render queue, outputs.
  ...SHOWCASE_ROUTES,
  ...SEARCH_ROUTES,
  // Structure, staff + invites, rosters, registers, the coach's teams (BE-2, afternoon).
  ...STRUCTURE_ROUTES,

  // Money (BE-1): invoices, payments, memberships, wallets, orders, refunds, returns, discounts.
  ...MONEY_ROUTES,
  ...SESSION_UNITS_ROUTES,
  // Outside assistants connecting with OAuth (ACA-2714).
  ...OAUTH_ROUTES,
  // Approving a change the assistant proposed by email (ACA-2724).
  ...ASSISTANT_APPROVALS_ROUTES,
  // The Academorix AI morning brief (ACA-2736).
  ...ASSISTANT_BRIEF_ROUTES,
  // The academy Shop for staff: stocktakes on the stock ledger (ACA-776).
  ...SHOP_ROUTES,

  // Competition: fixtures, matches, results, league tables.
  ...COMPETITION_ROUTES,
  // Match Day (plan §16): the match event log, live view and per-role reports.
  ...MATCH_ROUTES,
  // Auto stories (plan §17): the story draft approval queue.
  ...STORIES_ROUTES,

  // Care: medical card / profile / clearances / injuries, safeguarding cases, staff credentials,
  // one resolution case, an athlete's attendance report (routes-care.ts).
  ...CARE_ROUTES,

  // Calendar sync: Google/Outlook integration.
  ...CALENDAR_ROUTES,

  // Person registry: identity resolution, Academorix IDs.
  ...PERSON_REGISTRY_ROUTES,

  // Assistant: AI feature interest, waitlist.
  ...ASSISTANT_ROUTES,
  ...ONBOARDING_ROUTES,

  // Support access + help (spec 046): grants, sessions, operator console, tickets, chat provider.
  ...SUPPORT_ROUTES,
  ...WEBSITE_ROUTES,
  ...WEBSITE_CONTENT_ROUTES,

  // Engagement (ENGAGE): messaging, reports + dashboard analytics, front desk.
  ...ENGAGE_ROUTES,
  // Academy community (spec 055): every CommunityApi method is mapped (routes-community.ts).
  ...COMMUNITY_ROUTES,

  // Teams › Trials (DEVELOP): the trials board over people.
  ...TRIALS_ROUTES,
  ...INVITES_ROUTES,
  // History import for a migrating academy: sessions, attendance, held invites, bulk season.
  ...HISTORY_IMPORT_ROUTES,
  ...MARKETING_ROUTES,
  ...SITE_REVAMP_ROUTES,
  ...OPS_WEBSITE_ROUTES,
  ...SITE_OFFERS_ROUTES,
  ...SITE_TEAMS_ROUTES,
  // Media day portraits (ACA-867): the jobs of services/showcase/mediaday.
  ...MEDIADAY_ROUTES,
  ...WEBSITE_ASKS_ROUTES,
  ...APP_INSTALL_ROUTES,
  ...WEBSITE_WORDS_ROUTES,

  // Development beyond goals: tests, pathways, scouting, awards, player card extras (DEVELOP).
  ...DEVELOPMENT_ROUTES,

  // Coach Studio: boards, drills, plans, lineups, sessions, my-role cards (DEVELOP).
  ...STUDIO_ROUTES,

  // Wearables (Footbar): connect / confirm / disconnect, sessions, EPTS, the integration overview.
  ...WEARABLES_ROUTES,

  // Video analysis (phase 5a, ADR 0041): matches, signed upload, identities, approval, summary.
  ...VIDEO_ROUTES,
  // Player highlight reels (video.highlights): cut, coach queue / review / single-use approval,
  // the family's reels and five-minute playback links (routes-highlights.ts).
  ...HIGHLIGHT_ROUTES,
  // Trial-day assessment (video.trialDay): trial session video, consented trialists' clips and
  // stats for registration reviewers, five-minute clip links, retention (routes-trial-video.ts).
  ...TRIAL_VIDEO_ROUTES,

  // Skills challenges (AI scope wave 2; video.skillsChallenges): teams, challenges, attempts.
  ...SKILLS_ROUTES,

  // Finance: expenses (setup, list, submit, categories, recurring) and payroll (profiles,
  // preview, runs, adjustments, approve, export, paid). saveVendor / decide / pay stay above.
  ...FINANCE_ROUTES,

  // OPS round 2: tenant context, commerce + invoicing settings, approvals, owner snapshot,
  // assessments, wearable suggestions, public registration link, archive (routes-ops2.ts).
  ...OPS2_ROUTES,

  // Remote config (spec 042): bootstrap + member payloads with ETag re-validation.
  ...CONFIG_ROUTES,
  // Settings framework (spec 049): effective values per scope, writes, resets, switcher, history.
  ...SETTINGS_ROUTES,
  // Record identity + Activity (spec 056): display ids, QR tokens, comments, reactions.
  ...ACTIVITY_ROUTES,
  ...VERIFICATION_ROUTES,
  ...WORKFLOW_ROUTES,
  ...OCR_ROUTES,
  ...WALLET_ROUTES,
  ...WORKFORCE_BOARD_ROUTES,
  ...WORKFORCE_ROUTES,
  ...INSPECTION_HANDSHAKE_ROUTES,
  ...WORKFORCE_HANDOVER_ROUTES,
  ...STAFF_CLAIMS_ROUTES,
  ...STAFF_STATUS_ROUTES,
  ...WEBHOOKS_ROUTES,
  ...FORMS_ROUTES,
  // Venue income (V24): hire terms, extras and quotes (services/venue/facilities).
  ...HIRE_ROUTES,
  // Venue cameras and the venue recorder (ACA-2832; services/venue/facilities).
  ...CAMERAS_ROUTES,
};

const DAY_MS = 86_400_000;

/** The console list filters, as the endpoint's query (the cursor / limit are the caller's). */
function athleteQuery(q: AdminAthleteQuery) {
  return {
    ...(q.q ? { q: q.q } : {}),
    ...(q.teamId ? { teamId: q.teamId } : {}),
    ...(q.membership ? { membership: q.membership } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.sportKey ? { sportKey: q.sportKey } : {}),
    ...(q.branchScopeId ? { branchScopeId: q.branchScopeId } : {}),
    ...(q.eligibility ? { eligibility: q.eligibility } : {}),
    ...(q.documentAlert ? { documentAlert: q.documentAlert } : {}),
    ...(q.cursor ? { cursor: q.cursor } : {}),
  };
}

/**
 * The athlete screen's "recent" list: the last 8 finished sessions of the athlete's teams
 * (60 days), each with the athlete's mark when the caller may read the register.
 */
async function recentSessions(
  c: RouteContext,
  athleteId: string,
  teamIds: readonly string[],
  staff: boolean,
): Promise<AthleteDetail["recent"]> {
  const now = c.now();
  const range = {
    from: new Date(now - 60 * DAY_MS).toISOString(),
    to: new Date(now).toISOString(),
  };
  const lists = staff
    ? await Promise.all(
        [...new Set(teamIds)].map((teamId) =>
          c.enc.scheduling.events({ ...range, teamId, view: "coach" }).then((r) => r.items),
        ),
      )
    : [(await c.enc.scheduling.events({ ...range, athleteId, view: "family" })).items];
  const past = lists
    .flat()
    .filter((s) => s.event.status !== "cancelled" && Date.parse(s.event.endsAt) < now)
    .sort((a, b) => b.event.startsAt.localeCompare(a.event.startsAt))
    .slice(0, 8);
  return Promise.all(
    past.map(async (s) => {
      const sheet = staff ? await c.enc.attendance.attendance(s.event.id).catch(() => null) : null;
      const mark =
        sheet && sheet.version > 0 ? sheet.marks.find((m) => m.athleteId === athleteId) : undefined;
      return wire<AthleteDetail["recent"][number]>({ ...s, attendance: mark?.status ?? null });
    }),
  );
}
