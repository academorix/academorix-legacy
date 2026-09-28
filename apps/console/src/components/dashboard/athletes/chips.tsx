import type {
  AthleteStatus,
  CheckState,
  DocumentStatus,
  EligibilityStatus,
  TransferStatus,
} from "@academorix/domain";
import {
  Archive,
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  CirclePause,
  Clock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

/*
 * Athlete status vocabulary for the console: every state is an icon + a word (colour is
 * never the only signal). Status reads teal (success); warnings and dangers carry an icon.
 */

type Tone = "default" | "accent" | "success" | "warning" | "danger";
type Icon = typeof CircleInfo;
interface Look {
  tone: Tone;
  icon: Icon;
  label: string;
}

function StatusChip({ tone, icon: I, label }: Look) {
  return (
    <Chip color={tone} size="sm" variant="soft">
      <I aria-hidden className="size-3" />
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

export const ATHLETE_STATUS: Readonly<Record<AthleteStatus, Look>> = {
  active: { tone: "success", icon: CircleCheck, label: "Active" },
  suspended: { tone: "warning", icon: CirclePause, label: "Suspended" },
  archived: { tone: "default", icon: Archive, label: "Archived" },
};

export function AthleteStatusChip({ status }: { status: AthleteStatus }) {
  return <StatusChip {...ATHLETE_STATUS[status]} />;
}

export const ELIGIBILITY: Readonly<Record<EligibilityStatus, Look>> = {
  eligible: { tone: "success", icon: CircleCheck, label: "Eligible" },
  action_needed: { tone: "warning", icon: TriangleExclamation, label: "Action needed" },
  ineligible: { tone: "danger", icon: CircleExclamation, label: "Ineligible" },
};

export const eligibilityLabel = (s: EligibilityStatus | null) =>
  s ? ELIGIBILITY[s].label : "Not placed";

export function EligibilityBadge({ status }: { status: EligibilityStatus | null }) {
  if (!status) return <StatusChip icon={CircleInfo} label="Not placed" tone="default" />;
  return <StatusChip {...ELIGIBILITY[status]} />;
}

const DOCUMENT: Readonly<Record<DocumentStatus | "missing", Look>> = {
  valid: { tone: "success", icon: CircleCheck, label: "Valid" },
  expiring: { tone: "warning", icon: Clock, label: "Expiring" },
  expired: { tone: "danger", icon: TriangleExclamation, label: "Expired" },
  missing: { tone: "danger", icon: CircleExclamation, label: "Missing" },
};

export function DocumentStatusChip({ status }: { status: DocumentStatus | "missing" }) {
  return <StatusChip {...DOCUMENT[status]} />;
}

const TRANSFER: Readonly<Record<TransferStatus, Look>> = {
  requested: { tone: "warning", icon: Clock, label: "Awaiting approval" },
  approved: { tone: "accent", icon: CircleCheck, label: "Approved" },
  rejected: { tone: "danger", icon: CircleExclamation, label: "Rejected" },
  completed: { tone: "success", icon: CircleCheck, label: "Completed" },
  cancelled: { tone: "default", icon: CircleInfo, label: "Cancelled" },
};

export function TransferStatusChip({ status }: { status: TransferStatus }) {
  return <StatusChip {...TRANSFER[status]} />;
}

const CHECK: Readonly<Record<CheckState, Look>> = {
  pass: { tone: "success", icon: CircleCheck, label: "Pass" },
  warn: { tone: "warning", icon: TriangleExclamation, label: "Check" },
  fail: { tone: "danger", icon: CircleExclamation, label: "Fails" },
};

/** One eligibility check line: icon + word + the check's own label and detail. */
export function CheckLine({
  state,
  label,
  detail,
}: {
  state: CheckState;
  label: string;
  detail: string;
}) {
  const { icon: I, tone, label: word } = CHECK[state];
  const color =
    tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : "text-danger";
  return (
    <li className="flex items-start gap-2.5 py-2">
      <I aria-hidden className={`mt-0.5 size-4 shrink-0 ${color}`} />
      <div className="min-w-0">
        <p className="text-sm font-medium">
          {label} <span className={`type-small ${color}`}>· {word}</span>
        </p>
        <p className="type-small text-muted">{detail}</p>
      </div>
    </li>
  );
}
