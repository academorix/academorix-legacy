import type { Id, MedicalReadReason } from "@academorix/domain";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  useAcknowledgeEmergencyMutation,
  useAdvanceRtpMutation,
  useAdvanceSessionMutation,
  useCancelPickupCodeMutation,
  useCloseEmergencyBroadcastMutation,
  useConfirmEmergencyReachedMutation,
  useDiscardEmergencyBroadcastMutation,
  useIncidentAttachmentUrlFor,
  useIncidentList,
  useIssuePickupCodeMutation,
  usePickupPersonPhotoFor,
  usePostponeMedicalCardPromptMutation,
  useRaiseConcernMutation,
  useRecordRtpClearanceMutation,
  useReportIncidentMutation,
  useResendEmergencyBroadcastMutation,
  useRevokePickupPersonMutation,
  useSaveAutonomyPolicyMutation,
  useSaveCredentialMutation,
  useSavePickupPersonMutation,
  useSavePickupPolicyMutation,
  useSaveRatioRulesMutation,
  useSendEmergencyBroadcastMutation,
  useSetConsentMutation,
  useSignOffIncidentMutation,
  useUpdateMedicalCardMutation,
  useUpdateSafeguardingCaseMutation,
  useVerifyPickupMutation,
} from "../generated/hooks/safety";
import { endpointKeys } from "../generated/query-keys";
import type { AccessLogQuery } from "../care/safety";
import { useApi } from "./api-context";
import type { EndpointMutationOptions } from "./endpoint-hooks";
import { EVIDENCE_RESIGN_MS, evidenceRefetchInterval } from "./evidence-refetch";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * Guardian safety hooks. Every key sits under "safety" (family + coach reads and the console's),
 * so a safety write refreshes exactly the safety screens. Emergency reads poll while mounted so
 * roll-calls move live.
 *
 * Generated (ACA-183): 26 reads and 25 of the 27 writes come from `generated/hooks/safety.ts`
 * (`pnpm gen:hooks`; resource "safety" in services/endpoints.json, the "safety" domain of
 * hooks.config.json). Each read is keyed ["safety", <name>, params]; every read of a child's
 * medical, injury or safeguarding data is `specialCategory` in the registry, so it keeps `gcTime: 0`
 * and is never persisted (as the hand-written reads did). A write refreshes "safety" and
 * "notifications" (plus the roots its registry entry lists). This file keeps the names and
 * arguments screens import: a one-line wrapper where the old argument differs.
 *
 * Stays here, with its reason:
 *   - `useMedicalCard`: the client method takes (athleteId, query), two arguments, which one
 *     generated params object cannot call; the card is polled each minute and never cached.
 *   - `useCaseEvidenceUrl`: its refetch interval is decided from the query's state (a link that
 *     could not be read is never retried on a timer, CN-26), which a generated read cannot say.
 *   - `useAdminPickupEvents`: a `scopePath` filter, which the tenant-and-scope rule keeps out of a
 *     generated hook (the console's scope filter).
 *   - `useGiveFamilyConsent`, `useWithdrawFamilyConsent`: the answer changes what every gated read
 *     may show, so they refresh every read, not named roots (on the shared `useIdempotentWrite`).
 *   - `usePaperFormFileUrl`, `useRecordPaperConsentForm` (ACA-2584): no registry rows yet (they came
 *     after ACA-183's safety move); the scan link is never cached and re-signed in time.
 */

export const safetyKeys = {
  family: endpointKeys.safety.familySafety(),
  pickup: (athleteId: string) => endpointKeys.safety.pickupOverview(athleteId),
  tracker: (athleteId: string) => endpointKeys.safety.sessionTracker(athleteId),
  consents: (athleteId: string) => endpointKeys.safety.consentCenter(athleteId),
  paperFormFile: (athleteId: string, paperFormId: string) =>
    ["safety", "paperFormFile", athleteId, paperFormId] as const,
  accessLog: (athleteId: string) => endpointKeys.safety.accessLog(athleteId),
  familyConsent: endpointKeys.safety.familyConsentStatus(),
  medical: (athleteId: string, eventId?: string, reasonCode?: string) =>
    ["safety", "medical", athleteId, eventId ?? null, reasonCode ?? null] as const,
  medicalPrompts: endpointKeys.safety.medicalCardPrompts(),
  incidents: (athleteId?: string) =>
    endpointKeys.safety.incidentList(athleteId ? { athleteId } : {}),
  incident: (id: string) => endpointKeys.safety.incident(id),
  incidentAttachment: (incidentId: string, fileId: string) =>
    endpointKeys.safety.incidentAttachmentUrlFor({ incidentId, fileId }),
  alerts: endpointKeys.safety.myEmergencyAlerts(),
  session: (eventId: string) => endpointKeys.safety.sessionSafety(eventId),
  pickupPhoto: (eventId: string, authorisationId: string) =>
    endpointKeys.safety.pickupPersonPhotoFor({ eventId, authorisationId }),
  broadcast: (id: string) => endpointKeys.safety.emergencyBroadcast(id),
  // console
  cases: endpointKeys.safety.safeguardingCases(),
  case: (id: string) => endpointKeys.safety.safeguardingCase(id),
  caseEvidence: (caseId: string, fileId: string) =>
    ["safety", "admin", "caseEvidence", caseId, fileId] as const,
  credentials: endpointKeys.safety.credentialBoard(),
  settings: endpointKeys.safety.safetySettings(),
  pickupEvents: (q?: { from?: string; to?: string; scopePath?: string; athleteId?: string }) =>
    ["safety", "admin", "pickupEvents", q ?? {}] as const,
  consentReport: endpointKeys.safety.consentReport(),
  familyConsentReport: endpointKeys.safety.familyConsentReport(),
  adminAccessLog: (q?: AccessLogQuery) => endpointKeys.safety.adminAccessLog(q ?? {}),
  adminIncidents: endpointKeys.safety.adminIncidents(),
  adminIncidentReporting: endpointKeys.safety.adminIncidentReporting(),
  emergencyCandidates: endpointKeys.safety.emergencyCandidates(),
  broadcasts: endpointKeys.safety.emergencyBroadcasts(),
};

export {
  useAccessLog,
  useAdminAccessLog,
  useAdminIncidentReporting,
  useAdminIncidents,
  useConsentCenter,
  useConsentReport,
  useCredentialBoard,
  useEmergencyBroadcast,
  useEmergencyBroadcasts,
  useEmergencyCandidates,
  useFamilyConsentReport,
  useFamilyConsentStatus,
  useFamilySafety,
  useIncident,
  useMedicalCardPrompts,
  useMyEmergencyAlerts,
  usePickupOverview,
  useSafeguardingCase,
  useSafeguardingCases,
  useSafetyAthleteName,
  useSafetySettings,
  useSessionSafety,
  useSessionTracker,
} from "../generated/hooks/safety";

// --- reads whose old argument differs -----------------------------------------------------------
export const useIncidents = (athleteId?: Id<"athlete">) =>
  useIncidentList(athleteId ? { athleteId } : undefined);
/** A photo on an incident report (names a child's injury): never cached, re-signed in time. */
export const useIncidentAttachmentUrl = (incidentId: string | null, fileId: string | null) =>
  useIncidentAttachmentUrlFor(incidentId && fileId ? { incidentId, fileId } : null);
/** The gate's look at a pickup person's photo (special category): never cached, re-signed in time. */
export const usePickupPersonPhoto = (eventId: Id<"event"> | null, authorisationId: string | null) =>
  usePickupPersonPhotoFor(eventId && authorisationId ? { eventId, authorisationId } : null);

// --- reads that stay hand-written ----------------------------------------------------------------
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
/**
 * Coaches pass the session; the server logs the read and returns `card: null` outside the window.
 * ACA-3500 / ACA-3960: medical staff reading someone else's child pass the reason they picked
 * (`reasonCode`) once the server asked for one (`medical_read_reason_required`).
 */
export const useMedicalCard = (
  athleteId: Id<"athlete"> | null,
  q?: { eventId?: Id<"event">; reason?: string; reasonCode?: MedicalReadReason },
) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.medical(athleteId ?? "", q?.eventId, q?.reasonCode),
    queryFn: () => {
      if (!athleteId) throw new Error("useMedicalCard: no athlete (the read is disabled)");
      return api.medicalCard(athleteId, q);
    },
    enabled: !!athleteId,
    // The window opens and closes on the clock — re-check each minute; never cache the card.
    refetchInterval: 60_000,
    gcTime: 0,
  });
};
/** One evidence file on a safeguarding case: never cached, re-signed in time. */
export const useCaseEvidenceUrl = (caseId: string | null, fileId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: safetyKeys.caseEvidence(caseId ?? "", fileId ?? ""),
    queryFn: () => {
      if (!caseId || !fileId) throw new Error("useCaseEvidenceUrl: no file (the read is disabled)");
      return api.caseEvidenceUrl({ caseId, fileId });
    },
    enabled: !!caseId && !!fileId,
    staleTime: EVIDENCE_RESIGN_MS,
    // re-signed in time while it reads; a link that could not be read (not found, scanning) is never retried on a timer (CN-26)
    refetchInterval: (query) => evidenceRefetchInterval(query.state),
    gcTime: 0,
    retry: false,
  });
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

// --- writes -----------------------------------------------------------------------------------
// Safety writes protect a child (release at pickup, a concern, an incident, an emergency answer):
// they are always tried, never paused by a connection guess (F40, check condition: once the phone
// wires its connection state, a paused mutation would wait instead of failing out loud). "always"
// also means no library retry: one press is one write, and a retry would carry a fresh key.
const always: EndpointMutationOptions = { networkMode: "always" };
export const useSavePickupPerson = () => useSavePickupPersonMutation(always);
export const useRevokePickupPerson = () => useRevokePickupPersonMutation(always);
export const useIssuePickupCode = () => useIssuePickupCodeMutation(always);
export const useCancelPickupCode = () => useCancelPickupCodeMutation(always);
export const useSetConsent = () => useSetConsentMutation(always);
export const useUpdateMedicalCard = () => useUpdateMedicalCardMutation(always);
export const usePostponeMedicalCardPrompt = () => usePostponeMedicalCardPromptMutation(always);
export const useSignOffIncident = () => useSignOffIncidentMutation(always);
export const useAcknowledgeEmergency = () => useAcknowledgeEmergencyMutation(always);
export const useAdvanceSession = () => useAdvanceSessionMutation(always);
export const useVerifyPickup = () => useVerifyPickupMutation(always);
export const useReportIncident = () => useReportIncidentMutation(always);
export const useAdvanceRtp = () => useAdvanceRtpMutation(always);
export const useRaiseConcern = () => useRaiseConcernMutation(always);
export const useUpdateSafeguardingCase = () => useUpdateSafeguardingCaseMutation(always);
export const useSaveCredential = () => useSaveCredentialMutation(always);
export const useSaveRatioRules = () => useSaveRatioRulesMutation(always);
export const useSavePickupPolicy = () => useSavePickupPolicyMutation(always);
export const useSaveAutonomyPolicy = () => useSaveAutonomyPolicyMutation(always);
export const useRecordRtpClearance = () => useRecordRtpClearanceMutation(always);
/**
 * ACA-2584: put a guardian's signed paper form on file. Also refreshes the athlete profile (its
 * consents mirror the Consent Centre) and the admin reads. Stays hand-written (no registry row
 * yet); like every safety write it is always tried and never retried by the library.
 */
export const useRecordPaperConsentForm = () =>
  useIdempotentWrite("recordPaperConsentForm", {
    roots: ["safety", "notifications", "athlete", "admin", "family", "playerCard"],
    networkMode: "always",
    options: { retry: false },
  });
export const useSendEmergencyBroadcast = () => useSendEmergencyBroadcastMutation(always);
export const useCloseEmergencyBroadcast = () => useCloseEmergencyBroadcastMutation(always);
export const useConfirmEmergencyReached = () => useConfirmEmergencyReachedMutation(always);
export const useResendEmergencyBroadcast = () => useResendEmergencyBroadcastMutation(always);
export const useDiscardEmergencyBroadcast = () => useDiscardEmergencyBroadcastMutation(always);

// --- first-use family consent (owner decision of 27 Nov 2026) --------------------------------
/**
 * Give or withdraw the family consent. The answer changes what every gated read may show (video,
 * AI, wearables) for the caller's children, so every read is refreshed, not only safety's. Stays
 * hand-written: a generated write refreshes the roots it names, never every read. Like every
 * safety write it is always tried and never retried by the library (one press is one write).
 */
function useFamilyConsentWrite<K extends "giveFamilyConsent" | "withdrawFamilyConsent">(method: K) {
  const qc = useQueryClient();
  return useIdempotentWrite(method, {
    roots: [],
    networkMode: "always",
    options: { retry: false, onSettled: () => qc.invalidateQueries() },
  });
}
export const useGiveFamilyConsent = () => useFamilyConsentWrite("giveFamilyConsent");
export const useWithdrawFamilyConsent = () => useFamilyConsentWrite("withdrawFamilyConsent");
