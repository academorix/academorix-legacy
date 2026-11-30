import type { Id, LeadId, RegistrationId } from "@academorix/domain";

import type { AcademorixClient } from "../client";
import type { LeadQuery, OfferQuery, RegistrationQuery } from "../academy/enrollment";
import {
  useLeadDetail,
  useRegistrationDetail,
  useWaitlistBoard,
} from "../generated/hooks/enrollment";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * M4 Enrollment & CRM hooks. Every key sits under "enrollment". A write refreshes every
 * enrollment read plus what a placement touches (athletes, rosters, invoices, the family
 * overview, the audit log) — accepting an offer creates an athlete and its first invoice.
 *
 * Generated (D5): 24 of the 26 hooks come from `generated/hooks/enrollment.ts` (`pnpm academorix gen hooks`);
 * this file keeps the names screens import. The writes refresh the ten roots above (the registry
 * says `enrollment`, `hooks.config.json` adds the other nine); the waitlist, the offers and the
 * family overview poll each minute for the offer countdown (the server's clock).
 *
 * Stays here: `useCreateLead` (the input carries `branchScopeId`) and
 * `useSubmitPublicRegistration` (the tenant id is in the path of a public endpoint with no
 * session); neither is a registry write.
 */

export {
  useAdminLeads,
  useAdminOffers,
  useAdminRegistrations,
  useBookTrialMutation as useBookTrial,
  useDecideRegistrationMutation as useDecideRegistration,
  useExtendOfferMutation as useExtendOffer,
  useFamilyEnrollment,
  useJoinWaitlistMutation as useJoinWaitlist,
  useLogLeadActivityMutation as useLogLeadActivity,
  useMessageLeadsMutation as useMessageLeads,
  useMoveLeadMutation as useMoveLead,
  useRecordTrialMutation as useRecordTrial,
  useRegistrationOptions,
  useRemoveFromWaitlistMutation as useRemoveFromWaitlist,
  useRespondOfferMutation as useRespondOffer,
  useRunWaitlistMutation as useRunWaitlist,
  useSendOfferMutation as useSendOffer,
  useSubmitRegistrationMutation as useSubmitRegistration,
  useTrialSessions,
  useUpdateLeadMutation as useUpdateLead,
  useWithdrawOfferMutation as useWithdrawOffer,
} from "../generated/hooks/enrollment";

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

/** An enrollment write that is not a registry endpoint: adds an idempotency key, refreshes reads. */
function useEnrollmentWrite<K extends keyof AcademorixClient>(method: K) {
  return useIdempotentWrite(method, { roots: ROOTS });
}

// --- console reads that keep a loose argument ----------------------------------------------------
/** A lead (an empty id fetches nothing). */
export const useAdminLead = (id: LeadId | undefined) => useLeadDetail(id || undefined);
/** A registration with its answers (an empty id fetches nothing). */
export const useAdminRegistration = (id: RegistrationId | undefined) =>
  useRegistrationDetail(id || undefined);
/** The waitlist board, one team or all of them; refetched each minute (the offer countdown). */
export const useAdminWaitlist = (teamId?: Id<"team">) =>
  useWaitlistBoard(teamId ? { teamId } : undefined);

// --- writes that stay hand-written -----------------------------------------------------------------
export const useCreateLead = () => useEnrollmentWrite("createLead");
export const useSubmitPublicRegistration = () => useEnrollmentWrite("submitPublicRegistration");
