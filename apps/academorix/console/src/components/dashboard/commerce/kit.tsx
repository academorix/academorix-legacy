import { formatDateTime } from "@/components/dashboard/format";
import { isApiError, type CommerceBulkResult } from "@academorix/api";
import { notify, Notice, StatusChip } from "@/components/platform";
import { FillMeter } from "@/components/platform/fill-meter";
import { isSecondFactorRequired, moneyErrorCode } from "@/components/platform/errors";
import { ENTITY_SETTINGS_PATH, goTo, moneyErrorSentence } from "@/components/platform/notify";
import {
  CASE_CATEGORY_LABELS,
  DISPUTE_REASON_LABELS,
  formatMoney,
  REFUND_REASONS,
  RETURN_REASONS,
  type CaseCategory,
  type DisputeReason,
  type CaseOutcomeKind,
  type CasePriority,
  type CaseSla,
  type CaseStatus,
  type CreditSource,
  type DisputeDeadline,
  type DiscountTarget,
  type DisputeStatus,
  type DunningState,
  type EvidenceKind,
  type LedgerTxnKind,
  type Money,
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
import { Button, Tooltip } from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";

import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";

import { Field, type FieldValue, type FormField, type FormValues } from "../crud";
import { deadlineStrip } from "./refund-flow-model";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";

/*
 * The commerce pages' shared kit: permission gating from the session's console role
 * (COMMERCE_PERMISSIONS — hiding only; the server decides every write), money display,
 * bulk-result and error toasts, status pills (icon + word, never colour alone), and a
 * small "add a note" drawer for declines and rejections.
 */

// --- permissions ---------------------------------------------------------------------------

/** Catalog key suffix for "Your role can't …" per permission. */
const PERMISSION_KEY: Record<CommercePermission, string> = {
  "orders.manage": "ordersManage",
  "refunds.request": "refundsRequest",
  "invoices.refund": "invoicesRefund",
  "wallet.adjust": "walletAdjust",
  "returns.manage": "returnsManage",
  "disputes.manage": "disputesManage",
  "cases.manage": "casesManage",
  "discounts.manage": "discountsManage",
  "payment_plans.manage": "paymentPlansManage",
  "tax.manage": "taxManage",
  "pricing.manage": "pricingManage",
  "entitlements.view": "entitlementsView",
  "entitlements.adjust": "entitlementsAdjust",
  "entitlements.exception": "entitlementsException",
  "extras.decide": "extrasDecide",
};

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
  "pricing.manage": "manage prices",
  "entitlements.view": "view athletes' sessions",
  "entitlements.adjust": "adjust athletes' sessions",
  "entitlements.exception": "fund sessions when none are left",
  "extras.decide": "decide extra sessions",
};

export interface Allowed {
  can: boolean;
  /** Why not, for the disabled control's tooltip. */
  reason: string;
}

/** Hide / disable what the console role can't do (iam's commerce permissions; the server decides). */
export function useCommerceCan(permission: CommercePermission): Allowed {
  const { me } = useConsoleSession();
  const t = useT();
  const can = roleCan(me?.consoleRole ?? null, permission); // @academorix/iam
  return {
    can,
    reason: can
      ? ""
      : t.dynamic(
          `console.commerce.kit.noPermission.${PERMISSION_KEY[permission]}`,
          `Your role can't ${PERMISSION_VERB[permission]}.`,
        ),
  };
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
  const t = useT();
  const a =
    typeof allowed === "boolean"
      ? { can: allowed, reason: t("console.commerce.kit.notAllowed") }
      : allowed;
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
        aria-label={`${label ?? (typeof children === "string" ? children : t("console.commerce.kit.action"))} — ${a.reason}`}
        className="inline-flex rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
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
  const t = useT();
  return <Notice kind="info">{t("console.commerce.kit.noAccess", { what })}</Notice>;
}

// --- money & errors ----------------------------------------------------------------------------

export const money = (m: Money | null | undefined) => (m ? formatMoney(m) : "—");

/** Money cell: tabular digits, "—" for zero when `dashZero`. */
export function MoneyText({ value, dashZero }: { value: Money | null; dashZero?: boolean }) {
  if (!value || (dashZero && value.amountMinor === 0)) return <span className="text-muted">—</span>;
  return <span className="type-data whitespace-nowrap">{formatMoney(value)}</span>;
}

export function errorText(e: unknown): string {
  const plain = moneyErrorSentence(e);
  if (plain) return plain;
  if (isApiError(e)) {
    if (e.code === "aborted")
      return "This record changed while you were working — reload and try again.";
    if (e.code === "permission_denied") return e.message || "Your role can't do this.";
    return e.message;
  }
  return "Something went wrong. Try again.";
}

export function toastError(e: unknown, title = "Couldn't save") {
  notify.danger(title, { description: errorText(e) });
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
  if (failed && done === 0) notify.danger(title, { description: reasons });
  else if (failed) notify.warning(title, { description: reasons });
  else notify.success(title);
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

const camel = (s: string) => s.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());

/**
 * The same error/bulk toasts as `errorText` / `toastError` / `runBulk`, in the console's
 * language. `verb` names a catalog entry under `console.commerce.kit.bulk.*` (snake_case is
 * camelCased: "{count} approved"); `fallbackVerb` (default `verb`) is the English fallback.
 */
export function useCommerceToasts() {
  const t = useT();
  return useMemo(() => {
    const errorTextT = (e: unknown): string => {
      const plain = moneyErrorSentence(e);
      if (plain) return plain;
      if (isApiError(e)) {
        if (e.code === "aborted") return t("console.commerce.kit.error.aborted");
        if (e.code === "permission_denied")
          return e.message || t("console.commerce.kit.error.permissionDenied");
        return e.message;
      }
      return t("console.commerce.kit.error.generic");
    };
    const toastErrorT = (e: unknown, title?: string) => {
      // Row 20.7: a payroll / ledger export refused for want of a second factor opens the
      // security enrolment prompt (notify.apiError) instead of this toast.
      if (isSecondFactorRequired(e)) {
        notify.apiError(e);
        return;
      }
      notify.danger(title ?? t("console.commerce.kit.error.couldntSave"), {
        description: errorTextT(e),
        // Issuing refused for incomplete business details: the way there.
        ...(moneyErrorCode(e) === "invoicing_entity_incomplete"
          ? {
              action: {
                label: t("console.money.error.completeEntity"),
                onPress: () => goTo(ENTITY_SETTINGS_PATH),
              },
            }
          : {}),
      });
    };
    const bulkToastT = (r: CommerceBulkResult, verb: string, fallbackVerb = verb) => {
      const done = r.ok.length;
      const failed = r.failed.length;
      const reasons = [...new Set(r.failed.map((f) => f.message))].join("; ");
      const doneText = t.dynamic(
        `console.commerce.kit.bulk.${camel(verb)}`,
        `{count} ${fallbackVerb}`,
        {
          count: done,
        },
      );
      const title = failed
        ? t("console.commerce.kit.bulk.withFailed", { done: doneText, failed })
        : doneText;
      if (failed && done === 0) notify.danger(title, { description: reasons });
      else if (failed) notify.warning(title, { description: reasons });
      else notify.success(title);
      return r;
    };
    const runBulkT = async (
      fn: () => Promise<CommerceBulkResult>,
      verb: string,
      fallbackVerb = verb,
    ) => {
      try {
        return bulkToastT(await fn(), verb, fallbackVerb);
      } catch (e) {
        toastErrorT(e, t("console.commerce.kit.error.couldntUpdate"));
        return null;
      }
    };
    return {
      errorText: errorTextT,
      toastError: toastErrorT,
      bulkToast: bulkToastT,
      runBulk: runBulkT,
    };
  }, [t]);
}

// --- labels ------------------------------------------------------------------------------------

export const humanize = (s: string) => {
  const t = s.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Order kinds, plus `registration` and `payment_plan` (discount targets only). */
export const ORDER_KIND_LABEL: Record<DiscountTarget, string> = {
  membership: "Membership",
  session_pack: "Session pack",
  camp: "Camp",
  event: "Event",
  kit: "Kit",
  registration: "Registration",
  payment_plan: "Payment plan",
  payg: "Pay-as-you-go session",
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

/** A status as an icon and a word, through the platform's one status chip. */
export function Pill({ tone, icon, label }: PillSpec) {
  return <StatusChip icon={icon} label={label} tone={tone} />;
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
export function OrderStatusPill({ status }: { status: OrderStatus }) {
  const L = useCommerceLabels();
  return <Pill {...ORDER_STATUS[status]} label={L.orderStatus(status)} />;
}

export const REFUND_STATUS: Record<RefundStatus, PillSpec> = {
  pending_approval: p("warning", Clock, "Pending approval"),
  processed: p("success", CircleCheck, "Processed"),
  rejected: p("default", CircleExclamation, "Declined"),
  failed: p("danger", CircleExclamation, "Failed"),
};
export function RefundStatusPill({ status }: { status: RefundStatus }) {
  const L = useCommerceLabels();
  return <Pill {...REFUND_STATUS[status]} label={L.refundStatus(status)} />;
}

export const RETURN_STATUS: Record<ReturnStatus, PillSpec> = {
  requested: p("warning", Clock, "Requested"),
  approved: p("accent", CircleCheck, "Approved"),
  rejected: p("default", CircleExclamation, "Rejected"),
  received: p("accent", CircleInfo, "Received"),
  refunded: p("success", CircleCheck, "Refunded"),
  exchanged: p("success", CircleCheck, "Exchanged"),
};
export function ReturnStatusPill({ status }: { status: ReturnStatus }) {
  const L = useCommerceLabels();
  return <Pill {...RETURN_STATUS[status]} label={L.returnStatus(status)} />;
}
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
export function DisputeStatusPill({ status }: { status: DisputeStatus }) {
  const L = useCommerceLabels();
  return <Pill {...DISPUTE_STATUS[status]} label={L.disputeStatus(status)} />;
}

export function hoursText(h: number) {
  const a = Math.abs(h);
  const t = a >= 48 ? `${Math.floor(a / 24)} days` : `${a} h`;
  return h < 0 ? `${t} ago` : t;
}

/** `hoursText` in the console's language. */
export function useHoursText() {
  const t = useT();
  return (h: number) => {
    const a = Math.abs(h);
    const time =
      a >= 48
        ? t("console.commerce.kit.time.days", { count: Math.floor(a / 24) })
        : t("console.commerce.kit.time.hours", { count: a });
    return h < 0 ? t("console.commerce.kit.time.ago", { time }) : time;
  };
}

export function UrgencyPill({ deadline }: { deadline: DisputeDeadline }) {
  const t = useT();
  const hours = useHoursText();
  const time = hours(deadline.hoursLeft);
  const spec: Record<DisputeDeadline["urgency"], PillSpec> = {
    ok: p("default", Clock, t("console.commerce.kit.urgency.dueIn", { time })),
    soon: p("warning", Clock, t("console.commerce.kit.urgency.dueIn", { time })),
    urgent: p("danger", TriangleExclamation, t("console.commerce.kit.urgency.urgent", { time })),
    overdue: p("danger", CircleExclamation, t("console.commerce.kit.urgency.overdue")),
    closed: p("default", CircleInfo, t("console.commerce.kit.urgency.closed")),
  };
  return <Pill {...spec[deadline.urgency]} />;
}

/**
 * The dispute's evidence deadline as a strip: the days left in words, the date, and how much of
 * the window has gone. The hours and the urgency come from the server; the bar is only the share
 * of time between the day it opened and the day it is due. Words carry the state, not colour.
 */
export function DeadlineStrip({
  deadline,
  openedAt,
  dueBy,
}: {
  deadline: DisputeDeadline;
  openedAt: string;
  dueBy: string;
}) {
  const t = useT();
  // Read when the record opens: the strip is a reading aid, the server holds the deadline.
  const [now] = useState(() => Date.now());
  const strip = deadlineStrip(deadline, { openedAt, dueBy }, now);
  const words =
    strip.kind === "days"
      ? t("console.money.r118.deadline.days", { count: strip.count })
      : strip.kind === "hours"
        ? t("console.money.r118.deadline.hours", { count: strip.count })
        : strip.kind === "overdue"
          ? t("console.money.r118.deadline.overdue")
          : t("console.money.r118.deadline.closed");
  const Icon = strip.tone === "danger" ? TriangleExclamation : Clock;
  return (
    <section
      aria-label={t("console.money.r118.deadline.label")}
      className="space-y-2 rounded-surface border border-separator bg-surface p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-2 type-body font-semibold">
          <Icon aria-hidden className="size-4" />
          {words}
        </p>
        <p className="type-small text-muted">
          {t("console.money.r118.deadline.dueOn", { date: formatDateTime(dueBy) })}
        </p>
      </div>
      {strip.kind === "closed" ? null : (
        <FillMeter
          label={t("console.money.r118.deadline.label")}
          max={100}
          tone={strip.tone === "default" ? "accent" : strip.tone}
          value={Math.round(strip.elapsed * 100)}
          valueText={words}
        />
      )}
    </section>
  );
}

export const CASE_STATUS: Record<CaseStatus, PillSpec> = {
  open: p("warning", CircleInfo, "Open"),
  in_progress: p("accent", Clock, "In progress"),
  awaiting_family: p("default", Clock, "Awaiting family"),
  resolved: p("success", CircleCheck, "Resolved"),
  closed: p("default", CircleCheck, "Closed"),
};
export function CaseStatusPill({ status }: { status: CaseStatus }) {
  const L = useCommerceLabels();
  return <Pill {...CASE_STATUS[status]} label={L.caseStatus(status)} />;
}

export const PRIORITY_LABEL: Record<CasePriority, string> = {
  high: "High",
  normal: "Normal",
  low: "Low",
};
export function PriorityPill({ priority }: { priority: CasePriority }) {
  const L = useCommerceLabels();
  const spec: Record<CasePriority, PillSpec> = {
    high: p("danger", TriangleExclamation, L.priority("high")),
    normal: p("default", CircleInfo, L.priority("normal")),
    low: p("default", CircleInfo, L.priority("low")),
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
  const t = useT();
  const L = useCommerceLabels();
  const time = useHoursText()(sla.hoursLeft);
  const spec: Record<CaseSla["state"], PillSpec> = {
    met: p("success", CircleCheck, L.sla("met")),
    on_track: p("default", Clock, t("console.commerce.kit.slaPill.onTrack", { time })),
    at_risk: p("warning", TriangleExclamation, t("console.commerce.kit.slaPill.atRisk", { time })),
    breached: p("danger", CircleExclamation, L.sla("breached")),
  };
  return <Pill {...spec[sla.state]} />;
}

export const PLAN_STATUS: Record<PaymentPlanStatus, PillSpec> = {
  active: p("accent", Clock, "Active"),
  completed: p("success", CircleCheck, "Completed"),
  defaulted: p("danger", CircleExclamation, "Defaulted"),
  cancelled: p("default", CircleInfo, "Cancelled"),
};
export function PlanStatusPill({ status }: { status: PaymentPlanStatus }) {
  const L = useCommerceLabels();
  return <Pill {...PLAN_STATUS[status]} label={L.planStatus(status)} />;
}

export const DUNNING_STAGE: Record<DunningState["stage"], PillSpec> = {
  current: p("default", CircleInfo, "Current"),
  reminding: p("warning", Clock, "Reminding"),
  retrying: p("warning", Clock, "Retrying card"),
  final_notice: p("danger", TriangleExclamation, "Final notice"),
  suspended: p("danger", CircleExclamation, "Suspended"),
};

/**
 * The label maps above in the console's language (`console.commerce.kit.<map>.<id>`), with
 * the English label as the fallback. Use these for anything a person reads.
 */
export function useCommerceLabels() {
  const t = useT();
  return useMemo(() => {
    const d = (group: string, id: string, fallback: string) =>
      t.dynamic(`console.commerce.kit.${group}.${camel(id)}`, fallback);
    return {
      orderStatus: (s: OrderStatus) => d("orderStatus", s, ORDER_STATUS[s].label),
      refundStatus: (s: RefundStatus) => d("refundStatus", s, REFUND_STATUS[s].label),
      returnStatus: (s: ReturnStatus) => d("returnStatus", s, RETURN_STATUS[s].label),
      returnAction: (s: ReturnStatus) => d("returnAction", s, RETURN_ACTION[s]),
      disputeStatus: (s: DisputeStatus) => d("disputeStatus", s, DISPUTE_STATUS[s].label),
      caseStatus: (s: CaseStatus) => d("caseStatus", s, CASE_STATUS[s].label),
      priority: (s: CasePriority) => d("priority", s, PRIORITY_LABEL[s]),
      sla: (s: CaseSla["state"]) => d("sla", s, SLA_LABEL[s]),
      planStatus: (s: PaymentPlanStatus) => d("planStatus", s, PLAN_STATUS[s].label),
      dunningStage: (s: DunningState["stage"]) => d("dunningStage", s, DUNNING_STAGE[s].label),
      orderKind: (s: DiscountTarget) => d("orderKind", s, ORDER_KIND_LABEL[s]),
      creditSource: (s: CreditSource) => d("creditSource", s, CREDIT_SOURCE_LABEL[s]),
      evidence: (s: EvidenceKind) => d("evidence", s, EVIDENCE_LABEL[s]),
      outcome: (s: CaseOutcomeKind) => d("outcome", s, OUTCOME_LABEL[s]),
      caseCategory: (s: CaseCategory) => d("caseCategory", s, CASE_CATEGORY_LABELS[s]),
      disputeReason: (s: DisputeReason) => d("disputeReason", s, DISPUTE_REASON_LABELS[s]),
      /** A refund reason code (unknown codes show as-is). */
      refundReason: (code: string) =>
        d("refundReason", code, REFUND_REASONS.find((r) => r.code === code)?.label ?? code),
      /** A return reason code (unknown codes show as-is). */
      returnReason: (code: string) =>
        d("returnReason", code, RETURN_REASONS.find((r) => r.code === code)?.label ?? code),
      ledgerKind: (s: LedgerTxnKind) => d("ledgerKind", s, LEDGER_KIND_LABEL(s)),
    };
  }, [t]);
}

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
  label,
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
  const t = useT();
  return (
    <OverlaySheet ariaLabel={title} isOpen={isOpen} size="sm" onOpenChange={onOpenChange}>
      {isOpen ? (
        <NotePromptBody
          confirmLabel={confirmLabel}
          description={description}
          label={label ?? t("console.commerce.kit.note")}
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
  const t = useT();
  const error =
    required && note.trim().length < 3 ? t("console.commerce.kit.noteRequired") : undefined;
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
          <dd className="mt-0.5 type-small [overflow-wrap:anywhere]">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export { formatDateTime };
