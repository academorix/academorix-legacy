import { isApiError, type CommerceBulkResult } from "@academorix/api";
import {
  formatMoney,
  type CaseOutcomeKind,
  type CasePriority,
  type CaseSla,
  type CaseStatus,
  type CreditSource,
  type DisputeDeadline,
  type DisputeStatus,
  type DunningState,
  type EvidenceKind,
  type LedgerTxnKind,
  type Money,
  type OrderKind,
  type OrderStatus,
  type PaymentPlanStatus,
  type RefundStatus,
  type ReturnStatus,
  type CommercePermission,
} from "@academorix/domain";
import {
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  Clock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { roleCan } from "@academorix/iam";
import { Button, Chip, toast, Tooltip } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { useConsoleSession } from "@/lib/console-session";

import { Field } from "../crud/resource-form";
import type { FieldValue, FormField, FormValues } from "../crud/types";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";

/*
 * The commerce pages' shared kit: permission gating from the session's console role
 * (COMMERCE_PERMISSIONS — hiding only; the server decides every write), money display,
 * bulk-result and error toasts, status pills (icon + word, never colour alone), and a
 * small "add a note" drawer for declines and rejections.
 */

// --- permissions ---------------------------------------------------------------------------

const PERMISSION_VERB: Record<CommercePermission, string> = {
  "orders.manage": "manage orders",
  "refunds.request": "request refunds",
  "invoices.refund": "approve refunds",
  "wallet.adjust": "adjust wallets",
  "returns.manage": "manage returns",
  "disputes.manage": "manage disputes",
  "cases.manage": "manage cases",
  "discounts.manage": "manage discounts",
  "payment_plans.manage": "manage payment plans",
  "tax.manage": "change tax settings",
};

export interface Allowed {
  can: boolean;
  /** Why not, for the disabled control's tooltip. */
  reason: string;
}

/** Hide / disable what the console role can't do (iam's commerce permissions; the server decides). */
export function useCommerceCan(permission: CommercePermission): Allowed {
  const { me } = useConsoleSession();
  const can = roleCan(me?.consoleRole ?? null, permission); // @academorix/iam
  return { can, reason: can ? "" : `Your role can't ${PERMISSION_VERB[permission]}.` };
}

export function useCurrentUserId(): string | null {
  const { me } = useConsoleSession();
  return me?.user.id ?? null;
}

type ButtonVariant = "primary" | "secondary" | "tertiary" | "ghost" | "danger" | "danger-soft";

/** A button that renders disabled with a reason tooltip when `allowed` says no. */
export function PermButton({
  allowed,
  onPress,
  children,
  variant = "secondary",
  size,
  isPending,
  className,
  label,
}: {
  allowed: Allowed | boolean;
  onPress: () => void;
  children: ReactNode;
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  isPending?: boolean;
  className?: string;
  label?: string;
}) {
  const a = typeof allowed === "boolean" ? { can: allowed, reason: "Not allowed." } : allowed;
  if (a.can)
    return (
      <Button
        className={className}
        isPending={isPending}
        size={size}
        variant={variant}
        onPress={onPress}
      >
        {children}
      </Button>
    );
  return (
    <Tooltip delay={200}>
      <Tooltip.Trigger
        aria-label={`${label ?? (typeof children === "string" ? children : "Action")} — ${a.reason}`}
        className="inline-flex rounded-[var(--radius)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <Button
          isDisabled
          aria-hidden
          excludeFromTabOrder
          className={className}
          size={size}
          variant={variant}
        >
          {children}
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Content placement="bottom">{a.reason}</Tooltip.Content>
    </Tooltip>
  );
}

/** A page the role can't read: a calm note instead of a permission error. */
export function NoAccess({ what }: { what: string }) {
  return (
    <p className="type-small flex items-center gap-1.5 rounded-md bg-surface-secondary px-3 py-2 text-muted">
      <CircleInfo aria-hidden className="size-3.5 shrink-0" />
      Your role can&apos;t see {what}. Ask an owner or finance admin.
    </p>
  );
}

// --- money & errors ----------------------------------------------------------------------------

export const money = (m: Money | null | undefined) => (m ? formatMoney(m) : "—");

/** Money cell: tabular digits, "—" for zero when `dashZero`. */
export function MoneyText({ value, dashZero }: { value: Money | null; dashZero?: boolean }) {
  if (!value || (dashZero && value.amountMinor === 0)) return <span className="text-muted">—</span>;
  return <span className="type-data whitespace-nowrap">{formatMoney(value)}</span>;
}

export function errorText(e: unknown): string {
  if (isApiError(e)) {
    if (e.code === "aborted")
      return "This record changed while you were working — reload and try again.";
    if (e.code === "permission_denied") return e.message || "Your role can't do this.";
    return e.message;
  }
  return "Something went wrong. Try again.";
}

export function toastError(e: unknown, title = "Couldn't save") {
  toast.danger(title, { description: errorText(e) });
}

/** `invalid_argument` details → `{ field: message }` (first message per field). */
export function fieldErrors(e: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (isApiError(e, "invalid_argument"))
    for (const d of e.details) if (!out[d.field]) out[d.field] = d.message;
  return out;
}

/** "3 approved, 1 failed (Someone else must approve…)". Resolves to the result. */
export function bulkToast(r: CommerceBulkResult, verb: string) {
  const done = r.ok.length;
  const failed = r.failed.length;
  const reasons = [...new Set(r.failed.map((f) => f.message))].join("; ");
  const title = failed ? `${done} ${verb}, ${failed} failed` : `${done} ${verb}`;
  if (failed && done === 0) toast.danger(title, { description: reasons });
  else if (failed) toast.warning(title, { description: reasons });
  else toast.success(title);
  return r;
}

/** Run a bulk write with the "n done, m failed" toast; errors toast too. */
export async function runBulk(fn: () => Promise<CommerceBulkResult>, verb: string) {
  try {
    return bulkToast(await fn(), verb);
  } catch (e) {
    toastError(e, "Couldn't update");
    return null;
  }
}

// --- labels ------------------------------------------------------------------------------------

export const humanize = (s: string) => {
  const t = s.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export const ORDER_KIND_LABEL: Record<OrderKind, string> = {
  membership: "Membership",
  session_pack: "Session pack",
  camp: "Camp",
  event: "Event",
  kit: "Kit",
};

export const CREDIT_SOURCE_LABEL: Record<CreditSource, string> = {
  refund: "Refund",
  make_up: "Make-up credit",
  promo: "Promotion",
  manual_adjustment: "Manual adjustment",
};

export const EVIDENCE_LABEL: Record<EvidenceKind, string> = {
  receipt: "Receipt / invoice",
  attendance_record: "Attendance record",
  customer_communication: "Customer communication",
  cancellation_policy: "Cancellation policy",
  service_documentation: "Service documentation",
  other: "Other",
};

export const LEDGER_KIND_LABEL = (k: LedgerTxnKind) => humanize(k);

export const OUTCOME_LABEL: Record<CaseOutcomeKind, string> = {
  credit: "Wallet credit",
  refund: "Refund",
  no_action: "No action",
  other: "Other",
};

// --- pills -------------------------------------------------------------------------------------

type Tone = "default" | "accent" | "success" | "warning" | "danger";
type Icon = typeof CircleInfo;
interface PillSpec {
  tone: Tone;
  icon: Icon;
  label: string;
}

export function Pill({ tone, icon: I, label }: PillSpec) {
  return (
    <Chip color={tone} size="sm" variant="soft">
      <I aria-hidden className="size-3" />
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

const p = (tone: Tone, icon: Icon, label: string): PillSpec => ({ tone, icon, label });

export const ORDER_STATUS: Record<OrderStatus, PillSpec> = {
  draft: p("default", CircleInfo, "Draft"),
  pending_payment: p("warning", Clock, "Awaiting payment"),
  paid: p("accent", CircleCheck, "Paid"),
  fulfilled: p("accent", CircleCheck, "Fulfilled"),
  completed: p("success", CircleCheck, "Completed"),
  cancelled: p("default", CircleExclamation, "Cancelled"),
  partially_refunded: p("warning", CircleInfo, "Part refunded"),
  refunded: p("default", CircleInfo, "Refunded"),
};
export const OrderStatusPill = ({ status }: { status: OrderStatus }) => (
  <Pill {...ORDER_STATUS[status]} />
);

export const REFUND_STATUS: Record<RefundStatus, PillSpec> = {
  pending_approval: p("warning", Clock, "Pending approval"),
  processed: p("success", CircleCheck, "Processed"),
  rejected: p("default", CircleExclamation, "Declined"),
};
export const RefundStatusPill = ({ status }: { status: RefundStatus }) => (
  <Pill {...REFUND_STATUS[status]} />
);

export const RETURN_STATUS: Record<ReturnStatus, PillSpec> = {
  requested: p("warning", Clock, "Requested"),
  approved: p("accent", CircleCheck, "Approved"),
  rejected: p("default", CircleExclamation, "Rejected"),
  received: p("accent", CircleInfo, "Received"),
  refunded: p("success", CircleCheck, "Refunded"),
  exchanged: p("success", CircleCheck, "Exchanged"),
};
export const ReturnStatusPill = ({ status }: { status: ReturnStatus }) => (
  <Pill {...RETURN_STATUS[status]} />
);
/** Verb for moving a return to `to` (bulk + row actions). */
export const RETURN_ACTION: Record<ReturnStatus, string> = {
  requested: "Reopen",
  approved: "Approve",
  rejected: "Reject",
  received: "Mark received",
  refunded: "Refund",
  exchanged: "Mark exchanged",
};

export const DISPUTE_STATUS: Record<DisputeStatus, PillSpec> = {
  needs_response: p("warning", Clock, "Needs response"),
  under_review: p("accent", CircleInfo, "Under review"),
  won: p("success", CircleCheck, "Won"),
  lost: p("danger", CircleExclamation, "Lost"),
  accepted: p("default", CircleInfo, "Accepted"),
};
export const DisputeStatusPill = ({ status }: { status: DisputeStatus }) => (
  <Pill {...DISPUTE_STATUS[status]} />
);

export function hoursText(h: number) {
  const a = Math.abs(h);
  const t = a >= 48 ? `${Math.floor(a / 24)} days` : `${a} h`;
  return h < 0 ? `${t} ago` : t;
}

export function UrgencyPill({ deadline }: { deadline: DisputeDeadline }) {
  const spec: Record<DisputeDeadline["urgency"], PillSpec> = {
    ok: p("default", Clock, `Due in ${hoursText(deadline.hoursLeft)}`),
    soon: p("warning", Clock, `Due in ${hoursText(deadline.hoursLeft)}`),
    urgent: p("danger", TriangleExclamation, `Urgent — ${hoursText(deadline.hoursLeft)} left`),
    overdue: p("danger", CircleExclamation, "Deadline passed"),
    closed: p("default", CircleInfo, "Closed"),
  };
  return <Pill {...spec[deadline.urgency]} />;
}

export const CASE_STATUS: Record<CaseStatus, PillSpec> = {
  open: p("warning", CircleInfo, "Open"),
  in_progress: p("accent", Clock, "In progress"),
  awaiting_family: p("default", Clock, "Awaiting family"),
  resolved: p("success", CircleCheck, "Resolved"),
  closed: p("default", CircleCheck, "Closed"),
};
export const CaseStatusPill = ({ status }: { status: CaseStatus }) => (
  <Pill {...CASE_STATUS[status]} />
);

export const PRIORITY_LABEL: Record<CasePriority, string> = {
  high: "High",
  normal: "Normal",
  low: "Low",
};
export function PriorityPill({ priority }: { priority: CasePriority }) {
  const spec: Record<CasePriority, PillSpec> = {
    high: p("danger", TriangleExclamation, "High"),
    normal: p("default", CircleInfo, "Normal"),
    low: p("default", CircleInfo, "Low"),
  };
  return <Pill {...spec[priority]} />;
}

export const SLA_LABEL: Record<CaseSla["state"], string> = {
  met: "SLA met",
  on_track: "On track",
  at_risk: "At risk",
  breached: "Breached",
};
export function SlaPill({ sla }: { sla: CaseSla }) {
  const spec: Record<CaseSla["state"], PillSpec> = {
    met: p("success", CircleCheck, "SLA met"),
    on_track: p("default", Clock, `On track · ${hoursText(sla.hoursLeft)}`),
    at_risk: p("warning", TriangleExclamation, `At risk · ${hoursText(sla.hoursLeft)}`),
    breached: p("danger", CircleExclamation, "Breached"),
  };
  return <Pill {...spec[sla.state]} />;
}

export const PLAN_STATUS: Record<PaymentPlanStatus, PillSpec> = {
  active: p("accent", Clock, "Active"),
  completed: p("success", CircleCheck, "Completed"),
  defaulted: p("danger", CircleExclamation, "Defaulted"),
  cancelled: p("default", CircleInfo, "Cancelled"),
};
export const PlanStatusPill = ({ status }: { status: PaymentPlanStatus }) => (
  <Pill {...PLAN_STATUS[status]} />
);

export const DUNNING_STAGE: Record<DunningState["stage"], PillSpec> = {
  current: p("default", CircleInfo, "Current"),
  reminding: p("warning", Clock, "Reminding"),
  retrying: p("warning", Clock, "Retrying card"),
  final_notice: p("danger", TriangleExclamation, "Final notice"),
  suspended: p("danger", CircleExclamation, "Suspended"),
};

// --- fields ------------------------------------------------------------------------------------

/** The shared Field component, bound to a value (custom steps and inline forms). */
export function Bound({
  field,
  value,
  error,
  onChange,
}: {
  field: FormField<FormValues>;
  value: FieldValue;
  error?: string;
  onChange: (v: FieldValue) => void;
}) {
  return (
    <div data-field={field.name}>
      <Field
        error={error}
        field={field}
        value={value}
        onBlur={() => undefined}
        onChange={onChange}
      />
    </div>
  );
}

/** A quick one-field "add a note" drawer (decline a refund, reject a return). */
export function NotePrompt({
  isOpen,
  onOpenChange,
  title,
  description,
  label = "Note",
  required,
  confirmLabel,
  tone,
  onSubmit,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  label?: string;
  required?: boolean;
  confirmLabel: string;
  tone?: "danger";
  onSubmit: (note: string) => Promise<unknown>;
}) {
  return (
    <OverlaySheet ariaLabel={title} isOpen={isOpen} size="sm" onOpenChange={onOpenChange}>
      {isOpen ? (
        <NotePromptBody
          confirmLabel={confirmLabel}
          description={description}
          label={label}
          required={required}
          title={title}
          tone={tone}
          onDone={() => onOpenChange(false)}
          onSubmit={onSubmit}
        />
      ) : null}
    </OverlaySheet>
  );
}

function NotePromptBody({
  title,
  description,
  label,
  required,
  confirmLabel,
  tone,
  onSubmit,
  onDone,
}: {
  title: string;
  description?: ReactNode;
  label: string;
  required?: boolean;
  confirmLabel: string;
  tone?: "danger";
  onSubmit: (note: string) => Promise<unknown>;
  onDone: () => void;
}) {
  const [note, setNote] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const error =
    required && note.trim().length < 3 ? "Add a short note — the family sees it." : undefined;
  const id = "commerce-note-prompt";
  return (
    <ResourceDrawer
      primary={{
        label: confirmLabel,
        form: id,
        isPending: busy,
        variant: tone === "danger" ? "danger" : undefined,
      }}
      subtitle={description}
      title={title}
    >
      <OverlayForm
        id={id}
        isDirty={note.trim().length > 0 && !busy}
        onSubmit={async () => {
          setShown(true);
          if (error) return;
          setBusy(true);
          try {
            await onSubmit(note.trim());
            setNote("");
            onDone();
          } finally {
            setBusy(false);
          }
        }}
      >
        <Bound
          error={shown ? error : undefined}
          field={{ name: "note", label, kind: "textarea", required }}
          value={note}
          onChange={(v) => setNote(typeof v === "string" ? v : "")}
        />
      </OverlayForm>
    </ResourceDrawer>
  );
}

/** A small label/value list for drawers. */
export function Facts({ items }: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
      {items.map((f) => (
        <div key={f.label} className="min-w-0">
          <dt className="type-label text-muted">{f.label}</dt>
          <dd className="mt-0.5 text-sm [overflow-wrap:anywhere]">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
