/**
 * @file index.tsx
 * @description Purpose: The @academorix/api/react entry: the query and mutation hooks screens use, and the per-domain hook files it re-exports.
 * Boundary: hooks only; writes go through idempotent mutation hooks that refresh the affected reads.
 * Runtime: React (console, mobile).
 * Governing contract: AGENTS.md rules 1 and 4; ADR 0018.
 */
import type { EventKind, Id, InvoiceStatus } from "@academorix/domain";
import { useEffect } from "react";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";

import type {
  AcademorixClient,
  AdminAthleteQuery,
  EligibilityPreviewQuery,
  EventQuery,
} from "../client";
import type { AdminHouseholdQuery } from "../households";
import { endpointKeys } from "../generated/query-keys";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

export { ApiProvider, useApi } from "./api-context";
export {
  idempotentWriteOptions,
  useIdempotentWrite,
  type IdempotentWriteOptions,
  type WriteInput,
} from "./idempotent-write";

export const queryKeys = {
  me: ["me"] as const,
  tenant: ["tenant"] as const,
  announcements: ["announcements"] as const,
  demoAccounts: ["demoAccounts"] as const,
  events: (q: EventQuery) => ["events", q] as const,
  event: (id: string) => ["event", id] as const,
  coachToday: ["coachToday"] as const,
  myTeams: ["myTeams"] as const,
  team: (id: string) => ["team", id] as const,
  /** Generated (row 14.1): the athletes keys come from `generated/query-keys.ts`. */
  athlete: (id: string) => endpointKeys.athletes.athlete(id),
  attendance: (eventId: string) => ["attendance", eventId] as const,
  family: ["family"] as const,
  invoices: (status?: InvoiceStatus) => ["invoices", status ?? "all"] as const,
  invoice: (id: string) => ["invoice", id] as const,
  adminOverview: ["admin", "overview"] as const,
  adminAthletes: (q?: AdminAthleteQuery) => endpointKeys.athletes.adminAthletes(q),
  adminTeams: ["admin", "teams"] as const,
  adminInvoices: (status?: InvoiceStatus, payerUserId?: Id<"user">) =>
    ["admin", "invoices", status ?? "all", payerUserId ?? "all"] as const,
  adminEvents: (q: { from: string; to: string; teamId?: string; kind?: string }) =>
    ["admin", "events", q] as const,
  adminStaff: ["admin", "staff"] as const,
  adminStructure: ["admin", "structure"] as const,
  adminSeasons: ["admin", "seasons"] as const,
  adminSeason: (id: string) => ["admin", "season", id] as const,
  adminRolloverPreview: (q: { fromSeasonId: string; toSeasonId: string }) =>
    ["admin", "rollover", q] as const,
  adminSports: ["admin", "sports"] as const,
  // M2 — every athlete read sits under "admin" or "athlete" so athlete writes refresh them all.
  adminAthletePage: (q?: AdminAthleteQuery) => endpointKeys.athletes.adminAthletePage(q),
  adminAthlete: (id: string) => endpointKeys.athletes.adminAthlete(id),
  adminAthletePages: (q?: AdminAthleteQuery) => ["admin", "athletePages", q ?? {}] as const,
  /** Under "admin": every athlete / guardian write that invalidates "admin" refreshes it. */
  adminHouseholds: (q?: AdminHouseholdQuery) => ["admin", "households", q ?? {}] as const,
  athleteTimeline: (id: string) => endpointKeys.athletes.athleteTimeline(id),
  adminTransfers: (q?: { status?: string; athleteId?: string }) =>
    ["admin", "transfers", q ?? {}] as const,
  adminEligibilityPreview: (q: EligibilityPreviewQuery) =>
    ["admin", "eligibilityPreview", q] as const,
  adminTransferPreview: (q: { enrollmentId: string; toTeamId: string; effectiveOn: string }) =>
    ["admin", "transferPreview", q] as const,
  adminPlans: ["admin", "plans"] as const,
};

// --- reads -------------------------------------------------------------------
export const useMe = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: () => api.me(),
    enabled,
    retry: false,
    staleTime: 5 * 60_000,
  });
};
export const useDemoAccounts = () => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.demoAccounts,
    queryFn: () => api.demoAccounts(),
    staleTime: Infinity,
  });
};
/**
 * Dev tools "Sign in now" (test environments only): signs a seed account in. The response sets
 * the session cookie, so the caller loads the app afresh on success (nothing to invalidate). No
 * idempotency key: each call is its own sign-in, audited server-side as `auth.dev_sign_in`.
 */
export const useDevSeedSignIn = () => {
  const api = useApi();
  return useMutation({ mutationFn: (email: string) => api.devSeedSignIn({ email }) });
};
export const useTenantContext = () => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.tenant,
    queryFn: () => api.tenantContext(),
    staleTime: 10 * 60_000,
  });
};
/**
 * The announcements feed. While one of them is still `sending` (the background fan-out,
 * ACA-2120) and carries progress (staff who may send), it refetches every 3 s so the progress
 * line moves; it stops on any other status (`sent`, `sent_with_failures`). Families never poll.
 */
export const useAnnouncements = () => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.announcements,
    queryFn: () => api.announcements(),
    refetchInterval: (q) =>
      q.state.data?.some((a) => a.status === "sending" && a.progress) ? 3_000 : false,
  });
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
export const useEvents = (q: EventQuery) => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.events(q), queryFn: () => api.events(q) });
};
export const useEvent = (id: Id<"event">) => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.event(id), queryFn: () => api.event(id) });
};
export const useCoachToday = () => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.coachToday, queryFn: () => api.coachToday() });
};
export const useMyTeams = () => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.myTeams, queryFn: () => api.myTeams() });
};
export const useTeam = (id: Id<"team">) => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.team(id), queryFn: () => api.team(id) });
};
export const useAttendance = (eventId: Id<"event">) => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.attendance(eventId),
    queryFn: () => api.attendance(eventId),
  });
};
export const useFamily = () => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.family, queryFn: () => api.family() });
};
export const useInvoices = (status?: InvoiceStatus) => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.invoices(status),
    queryFn: () => api.invoices(status ? { status } : undefined),
  });
};
export const useInvoice = (id: Id<"invoice">, enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.invoice(id), queryFn: () => api.invoice(id), enabled });
};

// --- writes ------------------------------------------------------------------
type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (a: infer A) => unknown
  ? A
  : never;

function useWrite<K extends keyof AcademorixClient>(
  method: K,
  roots: (input: Arg<K>) => string[],
  /** `gcTime: 0` for a write whose answer is a bearer secret (a card sheet's client secret). */
  opts: { gcTime?: number } = {},
) {
  return useIdempotentWrite(method, {
    // Every write also records an audit event, so open History tabs refresh too.
    roots: (input) => [...roots(input as unknown as Arg<K>), "audit"],
    ...(opts.gcTime !== undefined ? { gcTime: opts.gcTime } : {}),
  });
}

export const useRespondRsvp = () =>
  useWrite("respondRsvp", () => ["events", "event", "family", "coachToday", "team", "athlete"]);
export const useChaseRsvps = () => useWrite("chaseRsvps", () => ["event"]);
export const useCancelEvent = () =>
  useWrite("cancelEvent", () => ["events", "event", "coachToday", "team", "family", "myTeams"]);
export const useSaveAttendance = () =>
  useWrite("saveAttendance", () => [
    "attendance",
    "event",
    "coachToday",
    "team",
    "athlete",
    "events",
    "registers",
  ]);
export const useRejectAttendance = () =>
  useWrite("rejectAttendance", () => ["attendance", "event", "coachToday", "registers"]);
export const useLockAttendance = () =>
  useWrite("lockAttendance", () => ["attendance", "event", "coachToday", "registers", "events"]);
/** Correct one mark on a submitted or confirmed register (reason required, audited). */
export const useCorrectAttendanceMark = () =>
  useWrite("correctAttendanceMark", () => [
    "attendance",
    "event",
    "coachToday",
    "team",
    "athlete",
    "events",
    "registers",
  ]);
export const useMarkAttendance = () =>
  useWrite("markAttendance", () => [
    "attendance",
    "event",
    "coachToday",
    "team",
    "athlete",
    "events",
    "registers",
  ]);
export const useUpdateAttributes = () =>
  useWrite("updateAttributes", () => ["athlete", "team", "admin"]);
/** Same endpoint as `usePayWithSplit`: the answer may carry a card sheet's client secret (ACA-676). */
export const usePayInvoice = () =>
  useWrite("payInvoice", () => ["invoices", "invoice", "family"], { gcTime: 0 });
export const useUpdateMembership = () => useWrite("updateMembership", () => ["family"]);

// --- console (academy staff) --------------------------------------------------------
export const useAdminOverview = () => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.adminOverview, queryFn: () => api.adminOverview() });
};
export const useAdminTeams = () => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.adminTeams, queryFn: () => api.adminTeams() });
};
export const useAdminInvoices = (status?: InvoiceStatus, payerUserId?: Id<"user">) => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.adminInvoices(status, payerUserId),
    queryFn: () => api.adminInvoices(status || payerUserId ? { status, payerUserId } : undefined),
  });
};
export const useAdminEvents = (q: {
  from: string;
  to: string;
  teamId?: Id<"team">;
  kind?: EventKind;
}) => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.adminEvents(q), queryFn: () => api.adminEvents(q) });
};
export const useAdminStaff = () => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.adminStaff, queryFn: () => api.adminStaff() });
};

// --- console · structure & seasons (M1) ------------------------------------------------
export const useAdminStructure = () => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.adminStructure, queryFn: () => api.adminStructure() });
};
export const useAdminSeasons = () => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.adminSeasons, queryFn: () => api.adminSeasons() });
};
export const useAdminSeason = (id: Id<"season"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.adminSeason(id ?? ""),
    queryFn: () => api.adminSeason(id!),
    enabled: id !== null,
  });
};
/** The rollover plan; pass `null` until both seasons are chosen. */
export const useAdminRolloverPreview = (
  q: { fromSeasonId: Id<"season">; toSeasonId: Id<"season"> } | null,
) => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.adminRolloverPreview(q ?? { fromSeasonId: "", toSeasonId: "" }),
    queryFn: () => api.adminRolloverPreview(q!),
    enabled: q !== null,
    retry: false,
  });
};
export const useAdminSports = () => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.adminSports, queryFn: () => api.adminSports() });
};

/** Structure writes change console reads and the tenant bootstrap (seasons, branches, overlay). */
const STRUCTURE_ROOTS = () => ["admin", "tenant"];
export const useCreateSeason = () => useWrite("createSeason", STRUCTURE_ROOTS);
export const useUpdateSeasonStatus = () => useWrite("updateSeasonStatus", STRUCTURE_ROOTS);
export const useUpsertRegistrationWindow = () =>
  useWrite("upsertRegistrationWindow", STRUCTURE_ROOTS);
export const useUpsertAgeRule = () => useWrite("upsertAgeRule", STRUCTURE_ROOTS);
export const useRolloverSeason = () => useWrite("rolloverSeason", STRUCTURE_ROOTS);
export const useSetSportEnabled = () => useWrite("setSportEnabled", STRUCTURE_ROOTS);
/** Relabels reach every screen that reads terminology, so events refresh too. */
export const useSetSportTerminology = () =>
  useWrite("setSportTerminology", () => ["admin", "tenant", "events", "event"]);
export const useUpsertBranch = () => useWrite("upsertBranch", STRUCTURE_ROOTS);
/** One call for the onboarding Structure step; teams and the structure refresh once, at the end. */
export const useApplyOnboardingStructure = () =>
  useWrite("applyOnboardingStructure", () => ["admin", "myTeams", "team"]);

// --- athletes (M2) ---------------------------------------------------------------------
// The athletes hooks are generated from the endpoint registry (row 14.1) and re-exported under
// the names they always had; guardians, documents, enrollments and transfers follow (row 14.4).
export * from "./athletes";
/** Endless-scroll form of the athlete list: `fetchNextPage` follows the server's `nextCursor`. */
export const useAdminAthleteInfinite = (q?: Omit<AdminAthleteQuery, "cursor">) => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: queryKeys.adminAthletePages(q),
    queryFn: ({ pageParam }) => api.adminAthletePage({ ...q, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
};
/** Families: households with guardians, children, payers, balance, contact and consents. */
export const useAdminHouseholds = (q?: AdminHouseholdQuery) => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.adminHouseholds(q),
    queryFn: () => api.adminHouseholds(q),
    placeholderData: keepPreviousData,
  });
};
export const useAdminTransfers = (q?: Parameters<AcademorixClient["adminTransfers"]>[0]) => {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.adminTransfers(q), queryFn: () => api.adminTransfers(q) });
};
/** Create-flow eligibility check; pass `null` until a team (and a date of birth or athlete) is chosen. */
export const useAdminEligibilityPreview = (q: EligibilityPreviewQuery | null) => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.adminEligibilityPreview(q ?? { teamId: "tea_" as Id<"team"> }),
    queryFn: () => api.adminEligibilityPreview(q!),
    enabled: q !== null,
    retry: false,
  });
};
export const useAdminTransferPreview = (
  q: Parameters<AcademorixClient["adminTransferPreview"]>[0] | null,
) => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.adminTransferPreview(
      q ?? { enrollmentId: "", toTeamId: "", effectiveOn: "" },
    ),
    queryFn: () => api.adminTransferPreview(q!),
    enabled: q !== null,
    retry: false,
  });
};
export const useAdminPlans = () => {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.adminPlans,
    queryFn: () => api.adminPlans(),
    staleTime: 5 * 60_000,
  });
};

/** Athlete writes refresh console reads, athlete profiles/timelines and the family overview. */
const ATHLETE_ROOTS = () => ["admin", "athlete", "family"];
/** …and rosters, when placements change. */
const PLACEMENT_ROOTS = () => [
  "admin",
  "athlete",
  "family",
  "team",
  "myTeams",
  "coachToday",
  "events",
];
/**
 * An athlete's character avatar (guardians and the athlete themself). Refreshes every read that
 * draws the athlete: rosters, family views, profiles, console lists, message threads.
 */
export const useSaveAthleteAvatar = () =>
  useWrite("saveAthleteAvatar", () => [...PLACEMENT_ROOTS(), "messages"]);
/** Guardian CSV import (row 12.28): dry run + commit; a commit links guardians to athletes. */
export const useImportGuardians = () =>
  useWrite("importGuardians", () => [...ATHLETE_ROOTS(), "notifications"]);
export const useUpsertGuardianLink = () => useWrite("upsertGuardianLink", ATHLETE_ROOTS);
export const useSuspendGuardianLink = () => useWrite("suspendGuardianLink", ATHLETE_ROOTS);
export const useReactivateGuardianLink = () => useWrite("reactivateGuardianLink", ATHLETE_ROOTS);
export const useRemoveGuardianLink = () => useWrite("removeGuardianLink", ATHLETE_ROOTS);
// The card portrait falls back to the silhouette when photo consent is withdrawn.
export const useSetConsents = () =>
  useWrite("setConsents", () => [...ATHLETE_ROOTS(), "playerCard"]);
export const useSetGuardianPreferences = () => useWrite("setGuardianPreferences", ATHLETE_ROOTS);
export const useAddDocument = () => useWrite("addDocument", ATHLETE_ROOTS);
export const useUpdateDocument = () => useWrite("updateDocument", ATHLETE_ROOTS);
export const useVerifyDocument = () => useWrite("verifyDocument", ATHLETE_ROOTS);
export const useArchiveDocument = () => useWrite("archiveDocument", ATHLETE_ROOTS);
export const useDeleteDocument = () => useWrite("deleteDocument", ATHLETE_ROOTS);
export const useEnrollAthlete = () => useWrite("enrollAthlete", PLACEMENT_ROOTS);
export const useSetEnrollmentCustomAttributes = () =>
  useWrite("setEnrollmentCustomAttributes", ATHLETE_ROOTS);
export const useEndEnrollment = () => useWrite("endEnrollment", PLACEMENT_ROOTS);
export const useRequestTransfer = () => useWrite("requestTransfer", ATHLETE_ROOTS);
export const useDecideTransfer = () => useWrite("decideTransfer", ATHLETE_ROOTS);
export const useCompleteTransfer = () => useWrite("completeTransfer", PLACEMENT_ROOTS);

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
