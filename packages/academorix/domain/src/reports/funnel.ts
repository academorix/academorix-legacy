/**
 * Enrollment funnel over CRM leads: how many reached each stage, and the step-to-step
 * conversion. A lead's furthest stage is inferred from what it carries — a lost lead
 * with a trial booking got at least that far — so no stage history is needed.
 */
import type { Lead, LeadStage } from "../enrollment/leads";

export const FUNNEL_STEPS: readonly { id: Exclude<LeadStage, "lost">; label: string }[] = [
  { id: "new", label: "Enquiry" },
  { id: "contacted", label: "Contacted" },
  { id: "trial_booked", label: "Trial booked" },
  { id: "trial_done", label: "Trial done" },
  { id: "offer", label: "Offer" },
  { id: "won", label: "Enrolled" },
];

type FunnelLead = Pick<Lead, "stage" | "trialBookingId" | "registrationId" | "lostReason">;

/** Index into FUNNEL_STEPS of the furthest stage this lead reached. */
export function funnelReach(lead: FunnelLead): number {
  if (lead.stage !== "lost") return FUNNEL_STEPS.findIndex((s) => s.id === lead.stage);
  if (lead.registrationId) return 4;
  if (lead.trialBookingId) return 2;
  return lead.lostReason === "no_response" ? 0 : 1;
}

export interface FunnelStep {
  id: string;
  label: string;
  reached: number;
  /** reached / the previous step's reached. */
  conversion: number | null;
}

export interface EnrollmentFunnel {
  steps: readonly FunnelStep[];
  lost: number;
  open: number;
  /** won / all leads. */
  overall: number | null;
}

export function enrollmentFunnel(leads: readonly FunnelLead[]): EnrollmentFunnel {
  const reach = leads.map(funnelReach);
  const steps = FUNNEL_STEPS.map((s, i) => ({
    id: s.id,
    label: s.label,
    reached: reach.filter((r) => r >= i).length,
  }));
  const won = leads.filter((l) => l.stage === "won").length;
  return {
    steps: steps.map((s, i) => ({
      ...s,
      conversion: i === 0 ? null : steps[i - 1]!.reached ? s.reached / steps[i - 1]!.reached : null,
    })),
    lost: leads.filter((l) => l.stage === "lost").length,
    open: leads.filter((l) => l.stage !== "lost" && l.stage !== "won").length,
    overall: leads.length ? won / leads.length : null,
  };
}
