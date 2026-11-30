import type { Id } from "@academorix/domain";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import type { AccessLogQuery } from "../safety";
import { useApi } from "./api-context";
import { EVIDENCE_RESIGN_MS, evidenceRefetchInterval } from "./evidence-refetch";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * Guardian safety hooks. Every key sits under "safety" (family + coach reads) or
 * "admin"/"safety" (console reads), so a safety write refreshes exactly the safety
 * screens. Emergency reads poll while mounted so roll-calls move live.
 */

export const safetyKeys = {
  family: ["safety", "family"] as const,
  pickup: (athleteId: string) => ["safety", "pickup", athleteId] as const,
  tracker: (athleteId: string) => ["safety", "tracker", athleteId] as const,
  consents: (athleteId: string) => ["safety", "consents", athleteId] as const,
  paperFormFile: (athleteId: string, paperFormId: string) =>
    ["safety", "paperFormFile", athleteId, paperFormId] as const,
  accessLog: (athleteId: string) => ["safety", "accessLog", athleteId] as const,
  familyConsent: ["safety", "familyConsent"] as const,
  medical: (athleteId: string, eventId?: string) =>
    ["safety", "medical", athleteId, eventId ?? null] as const,
  medicalPrompts: ["safety", "medicalPrompts"] as const,
  incidents: (athleteId?: string) => ["safety", "incidents", athleteId ?? "all"] as const,
  incident: (id: string) => ["safety", "incident", id] as const,
  incidentAttachment: (incidentId: string, fileId: string) =>
    ["safety", "incidentAttachment", incidentId, fileId] as const,
  alerts: ["safety", "alerts"] as const,
  session: (eventId: string) => ["safety", "session", eventId] as const,
  pickupPhoto: (eventId: string, authorisationId: string) =>
    ["safety", "pickupPhoto", eventId, authorisationId] as const,
  broadcast: (id: string) => ["safety", "broadcast", id] as const,
  // console
  cases: ["safety", "admin", "cases"] as const,
  case: (id: string) => ["safety", "admin", "case", id] as const,
  caseEvidence: (caseId: string, fileId: string) =>
    ["safety", "admin", "caseEvidence", caseId, fileId] as const,
  credentials: ["safety", "admin", "credentials"] as const,
  settings: ["safety", "admin", "settings"] as const,
  pickupEvents: (q?: { from?: string; to?: string; scopePath?: string; athleteId?: string }) =>
    ["safety", "admin", "pickupEvents", q ?? {}] as const,
  consentReport: ["safety", "admin", "consentReport"] as const,
  familyConsentReport: ["safety", "admin", "familyConsentReport"] as const,
  adminAccessLog: (q?: AccessLogQuery) => ["safety", "admin", "accessLog", q ?? {}] as const,
  adminIncidents: ["safety", "admin", "incidents"] as const,
  adminIncidentReporting: ["safety", "admin", "incidents", "reporting"] as const,
  emergencyCandidates: ["safety", "admin", "emergencyCandidates"] as const,
  broadcasts: ["safety", "admin", "broadcasts"] as const,
};

/**
 * A safety write: adds an idempotency key, refreshes every "safety" read (and `extra` roots), or
 * every read at all with `"all"` (a write that changes what the caller may see everywhere).
 */
function useSafetyWrite<K extends keyof AcademorixClient>(
  method: K,
  extra: readonly string[] | "all" = [],
) {
  const qc = useQueryClient();
  return useIdempotentWrite(method, {
    roots: extra === "all" ? [] : ["safety", "notifications", ...extra],
    // Safety writes protect a child (release at pickup, a concern, an incident, an emergency answer):
    // they are always tried, never paused by a connection guess (F40, check condition: once the phone
    // wires its connection state, a paused mutation would wait instead of failing out loud).
    networkMode: "always",
    // Never retried by the library: the idempotency key is made inside `mutationFn`, so a retry would
    // carry a fresh key and the server would apply the write twice.
    options: {
      retry: false,
      ...(extra === "all" ? { onSettled: () => qc.invalidateQueries() } : {}),
    },
  });
}

// --- first-use family consent (owner decision of 27 Nov 2026) --------------------------------

/**
 * The caller's first-use family consent. The apps follow `blocking` (the consent step first) and
 * `children[].unlocked` (video analysis, AI and wearables for that child) as the server answers
 * them; nothing is recomputed on the device. Pass `false` until a member is signed in.
 */
export const useFamilyConsentStatus = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.familyConsent,
    queryFn: () => api.familyConsentStatus(),
    enabled,
  });
};

/**
 * Give or withdraw the family consent. The answer changes what every gated read may show (video,
 * AI, wearables) for the caller's children, so every read is refreshed, not only safety's.
 */
export const useGiveFamilyConsent = () => useSafetyWrite("giveFamilyConsent", "all");
export const useWithdrawFamilyConsent = () => useSafetyWrite("withdrawFamilyConsent", "all");

// --- family reads ---------------------------------------------------------------------------
export const useFamilySafety = () => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.family,
    queryFn: () => api.familySafety(),
    refetchInterval: 30_000,
  });
};
export const usePickupOverview = (athleteId: Id<"athlete"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.pickup(athleteId ?? ""),
    queryFn: () => api.pickupOverview(athleteId!),
    enabled: !!athleteId,
  });
};
/** The live tracker; polls every 20s while mounted (push replaces this later). */
export const useSessionTracker = (athleteId: Id<"athlete"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.tracker(athleteId ?? ""),
    queryFn: () => api.sessionTracker(athleteId!),
    enabled: !!athleteId,
    refetchInterval: 20_000,
  });
};
export const useConsentCenter = (athleteId: Id<"athlete"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.consents(athleteId ?? ""),
    queryFn: () => api.consentCenter(athleteId!),
    enabled: !!athleteId,
  });
};
/**
 * A paper consent form's scan (ACA-2584; a child's name and a guardian's signature): a 5-minute
 * signed link, read only while a screen asks for it, never cached, re-signed in time.
 */
export const usePaperFormFileUrl = (
  athleteId: Id<"athlete"> | null,
  paperFormId: string | null,
) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.paperFormFile(athleteId ?? "", paperFormId ?? ""),
    queryFn: () =>
      athleteId && paperFormId
        ? api.paperFormFileUrl({ athleteId, paperFormId })
        : Promise.reject(new Error("no paper form to sign")),
    enabled: !!athleteId && !!paperFormId,
    staleTime: 4 * 60_000,
    refetchInterval: 4 * 60_000,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
};
export const useAccessLog = (athleteId: Id<"athlete"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.accessLog(athleteId ?? ""),
    queryFn: () => api.accessLog(athleteId!),
    enabled: !!athleteId,
  });
};
/** Coaches pass the session; the server logs the read and returns `card: null` outside the window. */
export const useMedicalCard = (
  athleteId: Id<"athlete"> | null,
  q?: { eventId?: Id<"event">; reason?: string },
) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.medical(athleteId ?? "", q?.eventId),
    queryFn: () => api.medicalCard(athleteId!, q),
    enabled: !!athleteId,
    // The window opens and closes on the clock — re-check each minute; never cache the card.
    refetchInterval: 60_000,
    gcTime: 0,
  });
};
/**
 * The first-sign-in medical-card prompt (J3). Callers pass `enabled: false` while the
 * `medicalRecords` module is off. Names a child but never carries a card value; not cached.
 */
export const useMedicalCardPrompts = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.medicalPrompts,
    queryFn: () => api.medicalCardPrompts(),
    enabled: opts.enabled ?? true,
    gcTime: 0,
  });
};
/** The gate's look at a pickup person's photo (special category): never cached, re-signed in time. */
export const usePickupPersonPhoto = (
  eventId: Id<"event"> | null,
  authorisationId: string | null,
) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.pickupPhoto(eventId ?? "", authorisationId ?? ""),
    queryFn: () => api.pickupPersonPhoto({ eventId: eventId!, authorisationId: authorisationId! }),
    enabled: !!eventId && !!authorisationId,
    staleTime: 4 * 60_000,
    refetchInterval: 4 * 60_000,
    gcTime: 0,
    retry: false,
  });
};
export const useIncidents = (athleteId?: Id<"athlete">) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.incidents(athleteId),
    queryFn: () => api.incidents(athleteId ? { athleteId } : undefined),
    // Injury reports name a child: drop them once no screen shows them (spec 054 B6).
    gcTime: 0,
  });
};
export const useIncident = (id: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.incident(id ?? ""),
    queryFn: () => api.incident(id!),
    enabled: !!id,
    gcTime: 0,
  });
};
/** A photo on an incident report (names a child's injury): never cached, re-signed in time. */
export const useIncidentAttachmentUrl = (incidentId: string | null, fileId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.incidentAttachment(incidentId ?? "", fileId ?? ""),
    queryFn: () => api.incidentAttachmentUrl({ incidentId: incidentId!, fileId: fileId! }),
    enabled: !!incidentId && !!fileId,
    staleTime: 4 * 60_000,
    refetchInterval: 4 * 60_000,
    gcTime: 0,
    retry: false,
  });
};
export const useMyEmergencyAlerts = () => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.alerts,
    queryFn: () => api.myEmergencyAlerts(),
    refetchInterval: 30_000,
  });
};

// --- coach reads ------------------------------------------------------------------------------
export const useSessionSafety = (eventId: Id<"event"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.session(eventId ?? ""),
    queryFn: () => api.sessionSafety(eventId!),
    enabled: !!eventId,
    refetchInterval: 30_000,
  });
};
/** A child's display name for a safety screen opened for one child (safety read). */
export const useSafetyAthleteName = (athleteId: Id<"athlete"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: ["safety", "athleteName", athleteId ?? ""] as const,
    queryFn: () => api.safetyAthleteName(athleteId!),
    enabled: !!athleteId,
  });
};
/** Live roll-call: polls every 5s while mounted. */
export const useEmergencyBroadcast = (id: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.broadcast(id ?? ""),
    queryFn: () => api.emergencyBroadcast(id!),
    enabled: !!id,
    refetchInterval: 5_000,
  });
};

// --- console reads ----------------------------------------------------------------------------
export const useSafeguardingCases = () => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.cases,
    queryFn: () => api.safeguardingCases(),
    // Special category: not kept once no screen shows it (as the evidence link below).
    gcTime: 0,
    retry: false,
  });
};
export const useSafeguardingCase = (id: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.case(id ?? ""),
    queryFn: () => api.safeguardingCase(id!),
    enabled: !!id,
    gcTime: 0,
    retry: false,
  });
};
/** One evidence file on a safeguarding case: never cached, re-signed in time. */
export const useCaseEvidenceUrl = (caseId: string | null, fileId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.caseEvidence(caseId ?? "", fileId ?? ""),
    queryFn: () => api.caseEvidenceUrl({ caseId: caseId!, fileId: fileId! }),
    enabled: !!caseId && !!fileId,
    staleTime: EVIDENCE_RESIGN_MS,
    // re-signed in time while it reads; a link that could not be read (not found, scanning) is never retried on a timer (CN-26)
    refetchInterval: (query) => evidenceRefetchInterval(query.state),
    gcTime: 0,
    retry: false,
  });
};
export const useCredentialBoard = () => {
  const api = useApi();
  return useQuery({ queryKey: safetyKeys.credentials, queryFn: () => api.credentialBoard() });
};
export const useSafetySettings = () => {
  const api = useApi();
  return useQuery({ queryKey: safetyKeys.settings, queryFn: () => api.safetySettings() });
};
export const useAdminPickupEvents = (q?: {
  from?: string;
  to?: string;
  scopePath?: string;
  athleteId?: string;
}) => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: safetyKeys.pickupEvents(q),
    queryFn: ({ pageParam }) => api.adminPickupEvents({ ...q, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
};
export const useConsentReport = () => {
  const api = useApi();
  return useQuery({ queryKey: safetyKeys.consentReport, queryFn: () => api.consentReport() });
};
/** Every family's first-use consent (console, read-only). */
export const useFamilyConsentReport = () => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.familyConsentReport,
    queryFn: () => api.familyConsentReport(),
  });
};
export const useAdminAccessLog = (q?: AccessLogQuery) => {
  const api = useApi();
  return useQuery({ queryKey: safetyKeys.adminAccessLog(q), queryFn: () => api.adminAccessLog(q) });
};
/** `enabled: false` skips the read for a member who can't open the console list (staff Today). */
export const useAdminIncidents = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.adminIncidents,
    queryFn: () => api.adminIncidents(),
    enabled,
    // Injury reports name a child: drop them once no screen shows them (spec 054 B6).
    gcTime: 0,
  });
};
/** The server's answer to "may I report an incident": show the button only on `canReport`. */
export const useAdminIncidentReporting = () => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.adminIncidentReporting,
    queryFn: () => api.adminIncidentReporting(),
  });
};
export const useEmergencyCandidates = () => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.emergencyCandidates,
    queryFn: () => api.emergencyCandidates(),
  });
};
/** Console list with roll-calls; polls every 5s so acknowledgements tick in live. */
export const useEmergencyBroadcasts = () => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.broadcasts,
    queryFn: () => api.emergencyBroadcasts(),
    refetchInterval: 5_000,
  });
};

// --- writes -----------------------------------------------------------------------------------
export const useSavePickupPerson = () => useSafetyWrite("savePickupPerson");
export const useRevokePickupPerson = () => useSafetyWrite("revokePickupPerson");
export const useIssuePickupCode = () => useSafetyWrite("issuePickupCode");
export const useCancelPickupCode = () => useSafetyWrite("cancelPickupCode");
export const useSetConsent = () => useSafetyWrite("setConsent");
export const useUpdateMedicalCard = () => useSafetyWrite("updateMedicalCard");
export const usePostponeMedicalCardPrompt = () => useSafetyWrite("postponeMedicalCardPrompt");
export const useSignOffIncident = () => useSafetyWrite("signOffIncident");
export const useAcknowledgeEmergency = () => useSafetyWrite("acknowledgeEmergency");
export const useAdvanceSession = () => useSafetyWrite("advanceSession", ["coachToday", "event"]);
export const useVerifyPickup = () => useSafetyWrite("verifyPickup");
export const useReportIncident = () => useSafetyWrite("reportIncident");
export const useAdvanceRtp = () => useSafetyWrite("advanceRtp");
export const useRaiseConcern = () => useSafetyWrite("raiseConcern");
export const useUpdateSafeguardingCase = () => useSafetyWrite("updateSafeguardingCase");
export const useSaveCredential = () => useSafetyWrite("saveCredential");
export const useSaveRatioRules = () => useSafetyWrite("saveRatioRules");
export const useSavePickupPolicy = () => useSafetyWrite("savePickupPolicy");
export const useSaveAutonomyPolicy = () => useSafetyWrite("saveAutonomyPolicy");
export const useRecordRtpClearance = () => useSafetyWrite("recordRtpClearance");
/**
 * ACA-2584: put a guardian's signed paper form on file. Also refreshes the athlete profile (its
 * consents mirror the Consent Centre) and the admin reads.
 */
export const useRecordPaperConsentForm = () =>
  useSafetyWrite("recordPaperConsentForm", ["athlete", "admin", "family", "playerCard"]);
export const useSendEmergencyBroadcast = () =>
  useSafetyWrite("sendEmergencyBroadcast", ["events", "event", "coachToday", "family", "admin"]);
export const useCloseEmergencyBroadcast = () => useSafetyWrite("closeEmergencyBroadcast");
export const useConfirmEmergencyReached = () => useSafetyWrite("confirmEmergencyReached");
export const useResendEmergencyBroadcast = () =>
  useSafetyWrite("resendEmergencyBroadcast", ["events", "event", "coachToday", "family", "admin"]);
export const useDiscardEmergencyBroadcast = () => useSafetyWrite("discardEmergencyBroadcast");
