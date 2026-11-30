import { formatDateTime } from "@/components/dashboard/format";
import type { OfferView, RegistrationView } from "@academorix/api";
import {
  LEAD_SOURCE_LABELS,
  LEAD_STAGE_LABELS,
  LOST_REASON_LABELS,
  OFFER_STATUS_LABELS,
  REGISTRATION_CHANNEL_LABELS,
  REGISTRATION_STATUS_LABELS,
  sport,
  TRIAL_OUTCOME_LABELS,
  TRIAL_STATUS_LABELS,
  WAITLIST_PRIORITY_LABELS,
  type FollowUpState,
  type LeadSource,
  type LeadStage,
  type LostReason,
  type OfferStatus,
  type RegistrationChannel,
  type RegistrationStatus,
  type TrialBookingStatus,
  type TrialOutcome,
  type WaitlistPriority,
  type WaitlistStatus,
} from "@academorix/domain";
import {
  Calendar,
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  CirclePlus,
  CircleXmark,
  Comment,
  Envelope,
  Flag,
  Clock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useMemo } from "react";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Shared bits for the M4 Enrollment & CRM pages: status chips (icon + word — teal for
 * good states via the "success" tone, never colour alone), the offer countdown and labels.
 */

type Tone = "default" | "accent" | "success" | "warning" | "danger";
type Icon = typeof CircleInfo;

export function StatusChip({ tone, icon: I, label }: { tone: Tone; icon: Icon; label: string }) {
  return (
    <Chip color={tone} size="sm" variant="soft">
      <I aria-hidden className="size-3" />
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

const REG: Record<RegistrationStatus, { tone: Tone; icon: Icon }> = {
  submitted: { tone: "accent", icon: CircleInfo },
  in_review: { tone: "warning", icon: Clock },
  accepted: { tone: "success", icon: CircleCheck },
  waitlisted: { tone: "default", icon: Clock },
  declined: { tone: "danger", icon: CircleXmark },
  withdrawn: { tone: "default", icon: CircleXmark },
};
export function RegistrationChip({ status }: { status: RegistrationStatus }) {
  const labels = useEnrollmentLabels();
  return <StatusChip {...REG[status]} label={labels.registrationStatus(status)} />;
}

const OFFER: Record<OfferStatus, { tone: Tone; icon: Icon }> = {
  sent: { tone: "accent", icon: Clock },
  accepted: { tone: "success", icon: CircleCheck },
  declined: { tone: "default", icon: CircleXmark },
  expired: { tone: "danger", icon: TriangleExclamation },
  withdrawn: { tone: "default", icon: CircleXmark },
};
export function OfferChip({ state }: { state: OfferStatus }) {
  const labels = useEnrollmentLabels();
  return <StatusChip {...OFFER[state]} label={labels.offerStatus(state)} />;
}

const WAIT: Record<WaitlistStatus, { tone: Tone; icon: Icon }> = {
  waiting: { tone: "default", icon: Clock },
  offered: { tone: "accent", icon: Clock },
  placed: { tone: "success", icon: CircleCheck },
  declined: { tone: "default", icon: CircleXmark },
  lapsed: { tone: "danger", icon: TriangleExclamation },
  removed: { tone: "default", icon: CircleXmark },
};
export function WaitlistChip({ status }: { status: WaitlistStatus }) {
  const { t } = useI18n();
  const label = {
    waiting: t("console.enrollment.kit.waitlist.waiting"),
    offered: t("console.enrollment.kit.waitlist.offered"),
    placed: t("console.enrollment.kit.waitlist.placed"),
    declined: t("console.enrollment.kit.waitlist.declined"),
    lapsed: t("console.enrollment.kit.waitlist.lapsed"),
    removed: t("console.enrollment.kit.waitlist.removed"),
  }[status];
  return <StatusChip {...WAIT[status]} label={label} />;
}

const LEAD_STAGE: Record<LeadStage, { tone: Tone; icon: Icon }> = {
  new: { tone: "accent", icon: CirclePlus },
  contacted: { tone: "default", icon: Comment },
  trial_booked: { tone: "warning", icon: Calendar },
  trial_done: { tone: "warning", icon: Flag },
  offer: { tone: "accent", icon: Envelope },
  won: { tone: "success", icon: CircleCheck },
  lost: { tone: "danger", icon: CircleXmark },
};

/** A lead's pipeline stage: one chip for the list and the drawer (tone + icon + word). */
export function LeadStageChip({ stage }: { stage: LeadStage }) {
  const labels = useEnrollmentLabels();
  return <StatusChip {...LEAD_STAGE[stage]} label={labels.leadStage(stage)} />;
}

export function FollowUpChip({ state }: { state: FollowUpState }) {
  const { t } = useI18n();
  if (state === "overdue")
    return (
      <StatusChip
        icon={TriangleExclamation}
        label={t("console.enrollment.kit.followUpOverdue")}
        tone="danger"
      />
    );
  if (state === "due")
    return (
      <StatusChip
        icon={CircleExclamation}
        label={t("console.enrollment.kit.followUpToday")}
        tone="warning"
      />
    );
  return null;
}

/** The time left on an open offer; the last day is flagged with an icon + word. */
export function Countdown({
  offer,
}: {
  offer: Pick<OfferView, "state" | "countdown" | "expiresAt">;
}) {
  const { t } = useI18n();
  if (offer.state !== "sent" || !offer.countdown) return <span className="text-muted">—</span>;
  const c = offer.countdown;
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap"
      title={t("console.enrollment.kit.deadline", { date: formatDateTime(offer.expiresAt) })}
    >
      {c.urgent ? (
        <TriangleExclamation aria-hidden className="size-3.5 text-warning" />
      ) : (
        <Clock aria-hidden className="size-3.5 text-muted" />
      )}
      <span className="type-data font-semibold">{c.label}</span>
      <span className="type-small text-muted">
        {c.urgent ? t("console.enrollment.kit.leftLastDay") : t("console.enrollment.kit.left")}
      </span>
    </span>
  );
}

export { formatDateTime };

export const sourceLabel = (s: keyof typeof LEAD_SOURCE_LABELS) => LEAD_SOURCE_LABELS[s];

/**
 * Domain enum labels (stage, source, status, outcome …) from the catalog, falling back to the
 * English label the domain package ships — the enum value is the key, never the label.
 */
export function useEnrollmentLabels() {
  const { t } = useI18n();
  return useMemo(() => {
    const k = (group: string, value: string, fallback: string) =>
      t.dynamic(`console.enrollment.domain.${group}.${value}`, fallback);
    return {
      leadStage: (v: LeadStage) => k("leadStage", v, LEAD_STAGE_LABELS[v]),
      leadSource: (v: LeadSource) => k("leadSource", v, LEAD_SOURCE_LABELS[v]),
      lostReason: (v: LostReason) => k("lostReason", v, LOST_REASON_LABELS[v]),
      registrationStatus: (v: RegistrationStatus) =>
        k("registrationStatus", v, REGISTRATION_STATUS_LABELS[v]),
      registrationChannel: (v: RegistrationChannel) =>
        k("registrationChannel", v, REGISTRATION_CHANNEL_LABELS[v]),
      offerStatus: (v: OfferStatus) => k("offerStatus", v, OFFER_STATUS_LABELS[v]),
      trialStatus: (v: TrialBookingStatus) => k("trialStatus", v, TRIAL_STATUS_LABELS[v]),
      trialOutcome: (v: TrialOutcome) => k("trialOutcome", v, TRIAL_OUTCOME_LABELS[v]),
      waitlistPriority: (v: WaitlistPriority) =>
        k("waitlistPriority", v, WAITLIST_PRIORITY_LABELS[v]),
    };
  }, [t]);
}
export const channelLabel = (r: Pick<RegistrationView, "channel">) =>
  REGISTRATION_CHANNEL_LABELS[r.channel];
export const programmeName = (key: string) => sport(key).name;

/** `datetime-local` value ↔ ISO. */
export const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
