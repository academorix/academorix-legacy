import type { Id, LeadId, RegistrationId } from "@academorix/domain";
import { useQuery } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import type { LeadQuery, OfferQuery, RegistrationQuery } from "../enrollment";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * M4 Enrollment & CRM hooks. Every key sits under "enrollment". A write refreshes every
 * enrollment read plus what a placement touches (athletes, rosters, invoices, the family
 * overview, the audit log) — accepting an offer creates an athlete and its first invoice.
 */

export const enrollmentKeys = {
  leads: (q?: LeadQuery) => ["enrollment", "leads", q ?? {}] as const,
  lead: (id: string) => ["enrollment", "lead", id] as const,
  trialSessions: ["enrollment", "trialSessions"] as const,
  registrationOptions: ["enrollment", "registrationOptions"] as const,
  registrations: (q?: RegistrationQuery) => ["enrollment", "registrations", q ?? {}] as const,
  registration: (id: string) => ["enrollment", "registration", id] as const,
  waitlist: (teamId?: string) => ["enrollment", "waitlist", teamId ?? "all"] as const,
  offers: (q?: OfferQuery) => ["enrollment", "offers", q ?? {}] as const,
  family: ["enrollment", "family"] as const,
};

const ROOTS = [
  "enrollment",
  "admin",
  "athlete",
  "team",
  "myTeams",
  "family",
  "invoices",
  "invoice",
  "commerce",
  "audit",
] as const;

/** An enrollment write: adds an idempotency key (reuse it when retrying), refreshes reads. */
function useEnrollmentWrite<K extends keyof AcademorixClient>(method: K) {
  return useIdempotentWrite(method, { roots: ROOTS });
}

// --- console reads -------------------------------------------------------------------------------
/** The offer countdown ticks on the server's clock; refetch each minute while open. */
const LIVE = 60_000;

export const useAdminLeads = (q?: LeadQuery) => {
  const api = useApi();
  return useQuery({ queryKey: enrollmentKeys.leads(q), queryFn: () => api.adminLeads(q) });
};
export const useAdminLead = (id: LeadId | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: enrollmentKeys.lead(id ?? ""),
    queryFn: () => api.adminLead(id!),
    enabled: !!id,
  });
};
export const useTrialSessions = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: enrollmentKeys.trialSessions,
    queryFn: () => api.trialSessions(),
    enabled,
  });
};
export const useAdminRegistrations = (q?: RegistrationQuery) => {
  const api = useApi();
  return useQuery({
    queryKey: enrollmentKeys.registrations(q),
    queryFn: () => api.adminRegistrations(q),
  });
};
export const useAdminRegistration = (id: RegistrationId | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: enrollmentKeys.registration(id ?? ""),
    queryFn: () => api.adminRegistration(id!),
    enabled: !!id,
  });
};
export const useAdminWaitlist = (teamId?: Id<"team">) => {
  const api = useApi();
  return useQuery({
    queryKey: enrollmentKeys.waitlist(teamId),
    queryFn: () => api.adminWaitlist(teamId ? { teamId } : undefined),
    refetchInterval: LIVE,
  });
};
export const useAdminOffers = (q?: OfferQuery) => {
  const api = useApi();
  return useQuery({
    queryKey: enrollmentKeys.offers(q),
    queryFn: () => api.adminOffers(q),
    refetchInterval: LIVE,
  });
};

// --- family / public reads -------------------------------------------------------------------------
export const useFamilyEnrollment = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: enrollmentKeys.family,
    queryFn: () => api.familyEnrollment(),
    enabled,
    refetchInterval: LIVE,
  });
};
export const useRegistrationOptions = () => {
  const api = useApi();
  return useQuery({
    queryKey: enrollmentKeys.registrationOptions,
    queryFn: () => api.registrationOptions(),
  });
};

// --- writes ---------------------------------------------------------------------------------------
export const useCreateLead = () => useEnrollmentWrite("createLead");
export const useUpdateLead = () => useEnrollmentWrite("updateLead");
export const useMoveLead = () => useEnrollmentWrite("moveLead");
export const useLogLeadActivity = () => useEnrollmentWrite("logLeadActivity");
export const useMessageLeads = () => useEnrollmentWrite("messageLeads");
export const useBookTrial = () => useEnrollmentWrite("bookTrial");
export const useRecordTrial = () => useEnrollmentWrite("recordTrial");
export const useSubmitRegistration = () => useEnrollmentWrite("submitRegistration");
export const useSubmitPublicRegistration = () => useEnrollmentWrite("submitPublicRegistration");
export const useDecideRegistration = () => useEnrollmentWrite("decideRegistration");
export const useJoinWaitlist = () => useEnrollmentWrite("joinWaitlist");
export const useRemoveFromWaitlist = () => useEnrollmentWrite("removeFromWaitlist");
export const useSendOffer = () => useEnrollmentWrite("sendOffer");
export const useRunWaitlist = () => useEnrollmentWrite("runWaitlist");
export const useWithdrawOffer = () => useEnrollmentWrite("withdrawOffer");
export const useExtendOffer = () => useEnrollmentWrite("extendOffer");
export const useRespondOffer = () => useEnrollmentWrite("respondOffer");
