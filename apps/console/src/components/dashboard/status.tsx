import type { InvoiceStatus, MembershipStatus } from "@academorix/domain";
import {
  CircleCheck,
  CircleExclamation,
  Clock,
  CircleInfo,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

type Tone = "default" | "accent" | "success" | "warning" | "danger";
type Icon = typeof CircleInfo;

/** Soft status chip: icon + word, so state is never carried by colour alone. */
function StatusChip({ tone, icon: I, label }: { tone: Tone; icon: Icon; label: string }) {
  return (
    <Chip color={tone} size="sm" variant="soft">
      <I aria-hidden className="size-3" />
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

const MEMBERSHIP: Record<MembershipStatus, { tone: Tone; icon: Icon; label: string }> = {
  active: { tone: "success", icon: CircleCheck, label: "Active" },
  trialing: { tone: "accent", icon: CircleInfo, label: "Trial" },
  past_due: { tone: "danger", icon: CircleExclamation, label: "Past due" },
  paused: { tone: "warning", icon: Clock, label: "Paused" },
  cancelled: { tone: "default", icon: CircleInfo, label: "Cancelled" },
};

export const MEMBERSHIP_LABEL = (s: MembershipStatus) => MEMBERSHIP[s].label;

export function MembershipChip({ status }: { status: MembershipStatus | null }) {
  if (!status) return <StatusChip tone="default" icon={CircleInfo} label="No plan" />;
  return <StatusChip {...MEMBERSHIP[status]} />;
}

const INVOICE: Record<InvoiceStatus, { tone: Tone; icon: Icon; label: string }> = {
  draft: { tone: "default", icon: CircleInfo, label: "Draft" },
  issued: { tone: "default", icon: Clock, label: "Due" },
  partially_paid: { tone: "warning", icon: Clock, label: "Part paid" },
  paid: { tone: "success", icon: CircleCheck, label: "Paid" },
  overdue: { tone: "danger", icon: TriangleExclamation, label: "Overdue" },
  void: { tone: "default", icon: CircleInfo, label: "Void" },
};

export const INVOICE_LABEL = (s: InvoiceStatus) => INVOICE[s].label;

export function InvoiceChip({ status }: { status: InvoiceStatus }) {
  return <StatusChip {...INVOICE[status]} />;
}

export function CancelledChip() {
  return <StatusChip tone="danger" icon={CircleExclamation} label="Cancelled" />;
}
