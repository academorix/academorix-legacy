import type { InvoiceStatus, MembershipStatus } from "@academorix/domain";
import {
  CircleCheck,
  CircleExclamation,
  Clock,
  CircleInfo,
  PaperPlane,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useCallback } from "react";

import { useT } from "@/components/i18n/i18n";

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

/*
 * Each status carries its catalog key and its English word. The English word is the fallback
 * and what `MEMBERSHIP_LABEL` / `INVOICE_LABEL` return for exports; on screen use the chips or
 * `useMembershipLabel()` / `useInvoiceLabel()`, which read the catalog.
 */
type StatusInfo<K extends string> = { tone: Tone; icon: Icon; key: K; label: string };

const MEMBERSHIP = {
  active: {
    tone: "success",
    icon: CircleCheck,
    key: "console.settings.status.membership.active",
    label: "Active", // i18n-ignore: English fallback
  },
  trialing: {
    tone: "accent",
    icon: CircleInfo,
    key: "console.settings.status.membership.trialing",
    label: "Trial", // i18n-ignore: English fallback
  },
  past_due: {
    tone: "danger",
    icon: CircleExclamation,
    key: "console.settings.status.membership.pastDue",
    label: "Past due", // i18n-ignore: English fallback
  },
  paused: {
    tone: "warning",
    icon: Clock,
    key: "console.settings.status.membership.paused",
    label: "Paused", // i18n-ignore: English fallback
  },
  cancelled: {
    tone: "default",
    icon: CircleInfo,
    key: "console.settings.status.membership.cancelled",
    label: "Cancelled", // i18n-ignore: English fallback
  },
} as const satisfies Record<MembershipStatus, StatusInfo<string>>;

/** English, for exports. On screen use `useMembershipLabel()`. */
export const MEMBERSHIP_LABEL = (s: MembershipStatus) => MEMBERSHIP[s].label;

/** The membership status word in the reader's language. */
export function useMembershipLabel() {
  const t = useT();
  return useCallback((s: MembershipStatus) => t(MEMBERSHIP[s].key), [t]);
}

export function MembershipChip({ status }: { status: MembershipStatus | null }) {
  const t = useT();
  if (!status)
    return (
      <StatusChip tone="default" icon={CircleInfo} label={t("console.settings.status.noPlan")} />
    );
  const s = MEMBERSHIP[status];
  return <StatusChip tone={s.tone} icon={s.icon} label={t(s.key)} />;
}

const INVOICE = {
  draft: {
    tone: "default",
    icon: CircleInfo,
    key: "console.settings.status.invoice.draft",
    label: "Draft", // i18n-ignore: English fallback
  },
  issued: {
    // Sent and not yet paid (FinanceInvoices "Sent"): a status colour, not grey (S7). Part paid
    // stays warning; past its due day it is Overdue.
    tone: "accent",
    icon: PaperPlane,
    key: "console.settings.status.invoice.issued",
    label: "Sent", // i18n-ignore: English fallback
  },
  partially_paid: {
    tone: "warning",
    icon: Clock,
    key: "console.settings.status.invoice.partiallyPaid",
    label: "Part paid", // i18n-ignore: English fallback
  },
  paid: {
    tone: "success",
    icon: CircleCheck,
    key: "console.settings.status.invoice.paid",
    label: "Paid", // i18n-ignore: English fallback
  },
  overdue: {
    tone: "danger",
    icon: TriangleExclamation,
    key: "console.settings.status.invoice.overdue",
    label: "Overdue", // i18n-ignore: English fallback
  },
  void: {
    tone: "default",
    icon: CircleInfo,
    key: "console.settings.status.invoice.void",
    label: "Void", // i18n-ignore: English fallback
  },
} as const satisfies Record<InvoiceStatus, StatusInfo<string>>;

/** English, for exports. On screen use `useInvoiceLabel()`. */
export const INVOICE_LABEL = (s: InvoiceStatus) => INVOICE[s].label;

/** The invoice status word in the reader's language. */
export function useInvoiceLabel() {
  const t = useT();
  return useCallback((s: InvoiceStatus) => t(INVOICE[s].key), [t]);
}

export function InvoiceChip({ status }: { status: InvoiceStatus }) {
  const t = useT();
  const s = INVOICE[status];
  return <StatusChip tone={s.tone} icon={s.icon} label={t(s.key)} />;
}

export function CancelledChip() {
  const t = useT();
  return (
    <StatusChip
      tone="danger"
      icon={CircleExclamation}
      label={t("console.settings.status.eventCancelled")}
    />
  );
}
