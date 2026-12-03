/**
 * @file index.tsx
 * @description Purpose: The @academorix/api/react entry: the query and mutation hooks screens use, and the per-domain hook files it re-exports.
 * Boundary: hooks only; writes go through idempotent mutation hooks that refresh the affected reads.
 * Runtime: React (console, mobile).
 * Governing contract: AGENTS.md rules 1 and 4; ADR 0018.
 */
import type { Id, InvoiceStatus } from "@academorix/domain";
import { useEffect } from "react";
import { useMutation } from "@tanstack/react-query";

import type {
  AcademorixClient,
  AdminAthleteQuery,
  EligibilityPreviewQuery,
  EventQuery,
} from "../client";
import { endpointKey, type EndpointSpec } from "../endpoint-registry";
import { useInfiniteAdminAthletePage } from "../generated/hooks/athletes";
import {
  useAdminInvoicesFor,
  useInvoicesFor,
  usePayInvoiceMutation,
} from "../generated/hooks/core";
import { endpointKeys } from "../generated/query-keys";
import type { AdminHouseholdQuery } from "../academy/households";
import { useApi } from "./api-context";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

export { ApiProvider, useApi } from "./api-context";
export {
  idempotentWriteOptions,
  useIdempotentWrite,
  type IdempotentWriteOptions,
  type WriteInput,
} from "./idempotent-write";

/*
 * The core reads and writes of the three apps (the member, the guardian, the coach, the console).
 *
 * Generated (ACA-183): every read and write that is one endpoint comes from `generated/hooks/core.ts`
 * (`pnpm gen:hooks`; resources "events", "tenantContext", "announcements", "invoices", "staff",
 * "seasons", "sports", "structure", "athleteAdmin", "planCatalogue" and the write-only
 * "sessionWrites", "structureWrites", "athleteWrites" and "paymentWrites" in services/endpoints.json,
 * the "core" domain of hooks.config.json), and the signed-in member from the "identity" domain. The
 * reads keep the key roots they had ("events", "event", "coachToday", "admin" …); a write refreshes
 * exactly the roots it refreshed before (its `legacyInvalidates`) and the audit log, which is why
 * those four write resources have no read. `queryKeys` are the generated read keys, so the apps'
 * cache writes (`setQueryData(queryKeys.me, …)`) reach the read.
 *
 * Stays here, with its reason:
 *   - the reads and writes of a client method that composes several endpoints (my teams, a team, the
 *     family, the admin overview and teams, cancelling a session, saving attributes): the registry
 *     has one endpoint per entry, so they use the runtime helpers over a spec of their own (the key
 *     and the refresh), not a generated hook.
 *   - `useUpsertBranch`, `useUpsertRegistrationWindow`: the input names the node it applies to
 *     (`scopeId` / `scope`), which the tenant-and-scope rule refuses as a generated parameter until
 *     the owner says how a target scope may be sent.
 *   - `useAdminEligibilityPreview`: a POST that reads (a preview), so it has no registry entry.
 *   - `useDemoAccounts`: the dev sign-in list, a test-environment call outside the contract.
 *   - `useDevSeedSignIn`, `useMarkAnnouncementRead`: the server takes no idempotency key (each call is
 *     its own sign-in; a read receipt is first-read-wins), so they cannot be generated writes.
 */

/** A spec for a client method that composes several endpoints: the key it is cached under. */
const composite = (
  resource: string,
  key: readonly [string, string],
  method = "GET",
): EndpointSpec => ({
  resource,
  op: "get",
  method: method === "POST" ? "POST" : "GET",
  key,
});
const myTeamsSpec = composite("myTeams", ["myTeams", "myTeams"]);
const teamSpec = composite("team", ["team", "team"]);
const familySpec = composite("family", ["family", "family"]);
const overviewSpec = composite("admin", ["admin", "overview"]);
const adminTeamsSpec = composite("admin", ["admin", "teams"]);
const eligibilitySpec = composite("admin", ["admin", "eligibilityPreview"], "POST");
const demoAccountsSpec = composite("demoAccounts", ["demoAccounts", "demoAccounts"]);

export const queryKeys = {
  me: endpointKeys.identity.me(),
  tenant: endpointKeys.core.tenantContext(),
  announcements: endpointKeys.core.announcements(),
  demoAccounts: endpointKey(demoAccountsSpec),
  events: (q: EventQuery) => endpointKeys.core.events(q),
  event: (id: string) => endpointKeys.core.event(id),
  coachToday: endpointKeys.core.coachToday(),
  myTeams: endpointKey(myTeamsSpec),
  team: (id: string) => endpointKey(teamSpec, { id }),
  /** Generated (row 14.1): the athletes keys come from `generated/query-keys.ts`. */
  athlete: (id: string) => endpointKeys.athletes.athlete(id),
  attendance: (eventId: string) => endpointKeys.core.attendance(eventId),
  family: endpointKey(familySpec),
  invoices: (status?: InvoiceStatus) => endpointKeys.core.invoicesFor(status ? { status } : {}),
  invoice: (id: string) => endpointKeys.core.invoice(id),
  adminOverview: endpointKey(overviewSpec),
  adminAthletes: (q?: AdminAthleteQuery) => endpointKeys.athletes.adminAthletes(q),
  adminTeams: endpointKey(adminTeamsSpec),
  adminInvoices: (status?: InvoiceStatus, payerUserId?: Id<"user">) =>
    endpointKeys.core.adminInvoicesFor(status || payerUserId ? { status, payerUserId } : {}),
  adminEvents: (q: { from: string; to: string; teamId?: string; kind?: string }) =>
    endpointKeys.core.adminEvents(q),
  adminStaff: endpointKeys.core.adminStaff(),
  adminStructure: endpointKeys.core.adminStructure(),
  adminSeasons: endpointKeys.core.adminSeasons(),
  adminSeason: (id: string) => endpointKeys.core.adminSeason(id),
  adminRolloverPreview: (q: { fromSeasonId: string; toSeasonId: string }) =>
    endpointKeys.core.adminRolloverPreview(q),
  adminSports: endpointKeys.core.adminSports(),
  // M2 — every athlete read sits under "admin" or "athlete" so athlete writes refresh them all.
  adminAthletePage: (q?: AdminAthleteQuery) => endpointKeys.athletes.adminAthletePage(q),
  adminAthlete: (id: string) => endpointKeys.athletes.adminAthlete(id),
  adminAthletePages: (q?: AdminAthleteQuery) =>
    endpointKeys.athletes.infiniteAdminAthletePage(q ?? {}),
  /** Under "admin": every athlete / guardian write that invalidates "admin" refreshes it. */
  adminHouseholds: (q?: AdminHouseholdQuery) => endpointKeys.core.adminHouseholds(q ?? {}),
  athleteTimeline: (id: string) => endpointKeys.athletes.athleteTimeline(id),
  adminTransfers: (q?: { status?: string; athleteId?: string }) =>
    endpointKeys.core.adminTransfers(q ?? {}),
  adminEligibilityPreview: (q: EligibilityPreviewQuery) => endpointKey(eligibilitySpec, q),
  adminTransferPreview: (q: { enrollmentId: string; toTeamId: string; effectiveOn: string }) =>
    endpointKeys.core.adminTransferPreview(q),
  adminPlans: endpointKeys.core.adminPlans(),
};

export {
  useAdminEvents,
  useAdminHouseholds,
  useAdminPlans,
  useAdminRolloverPreview,
  useAdminSeason,
  useAdminSeasons,
  useAdminSports,
  useAdminStaff,
  useAdminStructure,
  useAdminTransferPreview,
  useAdminTransfers,
  useAnnouncements,
  useApplyOnboardingStructureMutation as useApplyOnboardingStructure,
  useArchiveDocumentMutation as useArchiveDocument,
  useAddDocumentMutation as useAddDocument,
  useAttendance,
  useChaseRsvpsMutation as useChaseRsvps,
  useCoachToday,
  useCompleteTransferMutation as useCompleteTransfer,
  useCorrectAttendanceMarkMutation as useCorrectAttendanceMark,
  useCreateSeasonMutation as useCreateSeason,
  useDecideTransferMutation as useDecideTransfer,
  useDeleteDocumentMutation as useDeleteDocument,
  useEndEnrollmentMutation as useEndEnrollment,
  useEnrollAthleteMutation as useEnrollAthlete,
  useEvent,
  useEvents,
  useImportGuardiansMutation as useImportGuardians,
  useInvoice,
  useLockAttendanceMutation as useLockAttendance,
  useMarkAttendanceMutation as useMarkAttendance,
  useMyRegistersToday,
  useReactivateGuardianLinkMutation as useReactivateGuardianLink,
  useRejectAttendanceMutation as useRejectAttendance,
  useRemoveGuardianLinkMutation as useRemoveGuardianLink,
  useRequestTransferMutation as useRequestTransfer,
  useRespondRsvpMutation as useRespondRsvp,
  useRolloverSeasonMutation as useRolloverSeason,
  useSaveAthleteAvatarMutation as useSaveAthleteAvatar,
  useSaveAttendanceMutation as useSaveAttendance,
  useSetConsentsMutation as useSetConsents,
  useSetEnrollmentCustomAttributesMutation as useSetEnrollmentCustomAttributes,
  useSetGuardianPreferencesMutation as useSetGuardianPreferences,
  useSetSportEnabledMutation as useSetSportEnabled,
  useSetSportTerminologyMutation as useSetSportTerminology,
  useSuspendGuardianLinkMutation as useSuspendGuardianLink,
  useTenantContext,
  useUpdateDocumentMutation as useUpdateDocument,
  useUpdateMembershipMutation as useUpdateMembership,
  useUpdateSeasonStatusMutation as useUpdateSeasonStatus,
  useUpsertAgeRuleMutation as useUpsertAgeRule,
  useUpsertGuardianLinkMutation as useUpsertGuardianLink,
  useVerifyDocumentMutation as useVerifyDocument,
} from "../generated/hooks/core";

/** `gcTime: 0` for a write whose answer is a bearer secret (a card sheet's client secret). */
export const usePayInvoice = () => usePayInvoiceMutation({ gcTime: 0 });

// --- reads -------------------------------------------------------------------
export const useDemoAccounts = () =>
  useEndpointQuery(demoAccountsSpec, {}, (api) => api.demoAccounts(), { staleTime: Infinity });

/**
 * Dev tools "Sign in now" (test environments only): signs a seed account in. The response sets
 * the session cookie, so the caller loads the app afresh on success (nothing to invalidate). No
 * idempotency key: each call is its own sign-in, audited server-side as `auth.dev_sign_in`.
 */
export const useDevSeedSignIn = () => {
  const api = useApi();
  return useMutation({ mutationFn: (email: string) => api.devSeedSignIn({ email }) });
};

/**
 * Leaves a read receipt for an announcement the caller opened (best effort: the read rate in
 * ANALYTICS.md counts it; a failure is not worth a toast). No cache to refresh.
 */
export const useMarkAnnouncementRead = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (id: Id<"announcement">) => api.markAnnouncementRead(id),
  });
};

/** Announcements already reported as seen in this session (a receipt is first-read-wins anyway). */
const reportedSeen = new Set<string>();

/**
 * Opening the announcements feed shows every announcement in it, so each one gets a read receipt
 * once per session. Best effort and silent: a failure is retried on the next open.
 */
export function useReportAnnouncementsSeen(
  items: readonly { id: Id<"announcement"> }[] | undefined,
) {
  const { mutate } = useMarkAnnouncementRead();
  useEffect(() => {
    for (const a of items ?? []) {
      if (reportedSeen.has(a.id)) continue;
      reportedSeen.add(a.id);
      mutate(a.id, { onError: () => reportedSeen.delete(a.id) });
    }
  }, [items, mutate]);
}
export const useMyTeams = () => useEndpointQuery(myTeamsSpec, {}, (api) => api.myTeams());
export const useTeam = (id: Id<"team">) =>
  useEndpointQuery(teamSpec, { id }, (api, p) => api.team(p.id));
export const useFamily = () => useEndpointQuery(familySpec, {}, (api) => api.family());
export const useInvoices = (status?: InvoiceStatus) =>
  useInvoicesFor(status ? { status } : undefined);

// --- writes ------------------------------------------------------------------
type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (a: infer A) => unknown
  ? A
  : never;

/** A write over a client method that composes several endpoints: the roots it refreshes, as before. */
const compositeWrite = (op: EndpointSpec["op"], roots: readonly string[]): EndpointSpec => ({
  resource: roots[0] ?? "events",
  op,
  method: "POST",
  // Every write also records an audit event, so open History tabs refresh too.
  invalidates: [...roots, "audit"],
});

const cancelEventSpec = compositeWrite("action", [
  "events",
  "event",
  "coachToday",
  "team",
  "family",
  "myTeams",
]);
export const useCancelEvent = () =>
  useEndpointMutation(cancelEventSpec, (api, input: Arg<"cancelEvent">) => api.cancelEvent(input));

const updateAttributesSpec = compositeWrite("update", ["athlete", "team", "admin"]);
export const useUpdateAttributes = () =>
  useEndpointMutation(updateAttributesSpec, (api, input: Arg<"updateAttributes">) =>
    api.updateAttributes(input),
  );

/** Structure writes change console reads and the tenant bootstrap (seasons, branches, overlay). */
const structureSpec = compositeWrite("update", ["admin", "tenant"]);
export const useUpsertBranch = () =>
  useEndpointMutation(structureSpec, (api, input: Arg<"upsertBranch">) => api.upsertBranch(input));
export const useUpsertRegistrationWindow = () =>
  useEndpointMutation(structureSpec, (api, input: Arg<"upsertRegistrationWindow">) =>
    api.upsertRegistrationWindow(input),
  );

// --- console (academy staff) --------------------------------------------------------
export const useAdminOverview = () =>
  useEndpointQuery(overviewSpec, {}, (api) => api.adminOverview());
export const useAdminTeams = () => useEndpointQuery(adminTeamsSpec, {}, (api) => api.adminTeams());
export const useAdminInvoices = (status?: InvoiceStatus, payerUserId?: Id<"user">) =>
  useAdminInvoicesFor(status || payerUserId ? { status, payerUserId } : undefined);

// --- athletes (M2) ---------------------------------------------------------------------
// The athletes hooks are generated from the endpoint registry (row 14.1) and re-exported under
// the names they always had; guardians, documents, enrollments and transfers follow (row 14.4).
export * from "./athletes";
/** Endless-scroll form of the athlete list: `fetchNextPage` follows the server's `nextCursor`. */
export const useAdminAthleteInfinite = useInfiniteAdminAthletePage;

/** Create-flow eligibility check; pass `null` until a team (and a date of birth or athlete) is chosen. */
export const useAdminEligibilityPreview = (q: EligibilityPreviewQuery | null) =>
  useEndpointQuery(
    eligibilitySpec,
    q ?? {},
    (api) => (q ? api.adminEligibilityPreview(q) : Promise.reject(new Error("nothing to preview"))),
    { enabled: q !== null, retry: false },
  );

// --- notification center ---------------------------------------------------------------
export * from "./notifications";
export * from "./batched-refresh";
export * from "./optimistic";

// --- tenancy (TenantProvider data, switchers, structure builder) ------------------------
export * from "./tenancy";
export * from "./organizations";
export * from "./avatars";

// --- guardian safety & compliance ----------------------------------------------------
export * from "./safety";

// --- scheduling (agenda, recurrence, conflicts, ICS feeds, calendar sync) -----------
export * from "./scheduling";

// --- commerce (wallet, cards, orders, refunds, returns, disputes, cases, tax) ---------
export * from "./commerce";
// The academy Shop for staff: stocktakes on the stock ledger (ACA-776).
export * from "./shop";

// --- wearables (Footbar connections, sessions, team load, suggestions, EPTS) ----------
export * from "./wearables";

// --- video analysis (phase 5a: coach review, signed upload, family summary) -----------------
export * from "./video";
// --- player highlight reels (video.highlights: coach approval queue, the family's reels) ------
export * from "./highlights";
// --- Media day portraits (ACA-867: the jobs; module flag mediaday, off) ----------------------------
export * from "./mediaday";
// --- saved clips (FA-12a: the member's own list of reels and team clips) --------------------
export * from "./saved-clips";
// --- trial-day assessment from video (video.trialDay: registration reviewers only) ----------
export * from "./trial-video";

// --- skills challenges (AI scope wave 2: phone clips counted by the video worker) ------------
export * from "./skills";

// --- gate check-in credentials (bands / cards / QR at a gate, row 2.42) ---------------
export * from "./gate-credentials";
export * from "./verification";
export * from "./workflows";
export * from "./ocr";
export * from "./wallet-passes";
export * from "./workforce-board";
export * from "./workforce";
export * from "./inspection-handshake";
export * from "./workforce-handover";
export * from "./staff-claims";
export * from "./staff-status";
export * from "./webhooks";
export * from "./forms";

// --- Coach Studio (boards, drills, session plans, lineups, my role) -------------------
export * from "./studio";

// --- collaboration (spec 047: presence Rooms, Live Boards) -----------------------------
export * from "./collaboration";
// --- generator rules (14.3): the hooks generated domains call ----------------------
export * from "./endpoint-hooks";
// --- live tables (record-changed → invalidate the lists that show it) -----------------
export * from "./live";

// --- audit log (viewer, per-record history, reveal, chain check) ---------------------
export * from "./audit";

// --- support access + help (spec 046) ------------------------------------------------
export * from "./support";
// --- the session lock (console and Ops, CTO 27 Nov 2026) ----------------------------------
export * from "./session-lock";
export * from "./operator-recovery";
export * from "./oauth";
export * from "./assistant-approvals";
export * from "./assistant-brief";
export * from "./member-recovery";
export * from "./ops-console";
export * from "./website-control";
export * from "./website-content-hooks";

// --- front desk (reception, visitors, day passes, approvals inbox) -------------------
export * from "./front-desk";

// --- M4 enrollment & CRM (leads, trials, registrations, waitlists, offers) -----------
export * from "./enrollment";

// --- finance ops (expenses, payroll, P&L) ---------------------------------------------
export * from "./finance";

// --- reports & analytics (attendance analytics, reports, owner snapshot) ----------------
export * from "./reports";

// --- M11 facilities & bookings (holds, hires, utilisation, public booking) -------------
export * from "./facilities";
// Venue income (V24): hire terms, extras and quotes.
export * from "./hire";
// Venue cameras and the venue recorder (ACA-2832).
export * from "./cameras";

// --- Academorix ID links (cross-academy lookup, requests, family consent) ------------
export * from "./person-links";

// --- development (performance tests, pathways, scouting, awards) + competition ----------
export * from "./development";
export * from "./goals";
export * from "./coach-notes";
export * from "./assistant";
export * from "./assistant-attachments";
export * from "./marketing";

// --- share links (public, expiring snapshots of a card / award / goal) ------------------
export * from "./family-invites";
export * from "./history-import";
export * from "./shares";
export * from "./activity";
export * from "./competition";
export * from "./match";
export * from "./stories";
export * from "./messaging";
export * from "./community";
export * from "./documents";
export * from "./files";
export * from "./showcase";
export * from "./search";
export * from "./medical";
export * from "./player-card";
// --- console pages: regions, rosters, trials, private sessions, registers, memberships ----
export * from "./regions";
export * from "./custom-attributes";
export * from "./rosters";
export * from "./staff";
export * from "./trials";
export * from "./invites";
export * from "./private-sessions";
export * from "./registers";
export * from "./memberships";
export * from "./signup";
export * from "./sign-in-realm";
export * from "./access";
export * from "./config";

// Settings framework (spec 049): effective values per scope, save / reset, the scope switcher.
export * from "./settings-fw";
export * from "./academy-admin";
export * from "./tours-device";
export * from "./theming";
export * from "./website";
export * from "./website-revamp";
export * from "./website-pictures-search";
export * from "./ops-website";
export * from "./site-offers";
export * from "./site-teams";
export * from "./website-asks";
export * from "./app-install";
export * from "./website-words";
export * from "./security";
export * from "./policies";
export * from "./onboarding";

// Identity (account deletion)
export * from "./identity";
export * from "./tours";
export * from "./dismissals";
export * from "./held-invites";
export * from "./go-live-requirements";
export * from "./safeguarding-lead";
