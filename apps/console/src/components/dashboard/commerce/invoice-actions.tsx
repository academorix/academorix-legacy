import { newIdempotencyKey, type AdminInvoiceRow } from "@academorix/api";
import {
  useAdminAthletes,
  useIssueInvoice,
  useRecordInvoicePayment,
  useRemindInvoices,
  useVoidInvoices,
} from "@academorix/api/react";
import type { Id, InvoiceStatus, ManualPaymentMethod } from "@academorix/domain";
import { roleCan } from "@academorix/iam";
import { toast } from "@heroui/react";
import { useState } from "react";

import { useConsoleSession } from "@/lib/console-session";

import { useConsoleList, type InvoiceRecord } from "../refine";

import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { ReasonDialog } from "../reason-dialog";
import { Bound, bulkToast, fieldErrors, money, toastError } from "./kit";

/*
 * Finance › Invoices writes: issue a one-off invoice, record a bank-transfer / cash payment
 * (the pilot's main payment path until Stripe Connect is approved), void (a reason is
 * required) and remind. Permissions mirror iam (`finance.manage`; recording also
 * `payments.record_desk`) — hiding only, the server decides every write.
 */

export const OPEN_STATUSES: ReadonlySet<InvoiceStatus> = new Set([
  "issued",
  "partially_paid",
  "overdue",
]);

/** What this console role may do with invoices. */
export function useInvoiceCan() {
  const role = useConsoleSession().me?.consoleRole ?? null;
  const manage = roleCan(role, "finance.manage");
  return {
    /** Issue, void and remind. */
    manage,
    /** Record a bank-transfer / cash payment. */
    record: manage || roleCan(role, "payments.record_desk"),
  };
}

// --- New invoice (CreateFlow, route /finance/new) -----------------------------------------------

interface InvoiceValues {
  [k: string]: unknown;
  athleteId: string | null;
  description: string;
  amountMinor: number | null;
  dueOn: string | null;
  notes: string;
  idempotencyKey: string;
}

interface InvoiceData {
  athletes: readonly { id: string; name: string }[];
  currency: string;
}

const today = () => new Date().toISOString().slice(0, 10);

const invoiceFlow = defineCreateFlow<InvoiceValues, InvoiceData>({
  id: "commerce.invoice.issue",
  resource: "invoices",
  tier: "drawer",
  module: "M6",
  title: "New invoice",
  description:
    "A one-off charge for a family. It is posted to the ledger and the payer is notified; tax is added from the branch's region.",
  submitLabel: "Issue invoice",
  review: true,
  draft: false,
  initialValues: () => ({
    athleteId: null,
    description: "",
    amountMinor: null,
    dueOn: null,
    notes: "",
    idempotencyKey: newIdempotencyKey(),
  }),
  steps: [
    {
      id: "invoice",
      title: "Invoice",
      fields: (d) => [
        {
          name: "athleteId",
          label: "Athlete",
          kind: "select",
          required: true,
          wide: true,
          options: d.athletes.map((a) => ({ id: a.id, label: a.name })),
          description: "Billed to the athlete's payer.",
        },
        {
          name: "description",
          label: "Line description",
          kind: "text",
          required: true,
          wide: true,
          placeholder: "Private session pack × 10",
        },
        {
          name: "amountMinor",
          label: "Amount (before tax)",
          kind: "money",
          currency: d.currency,
          required: true,
        },
        { name: "dueOn", label: "Due on", kind: "date", required: true },
        { name: "notes", label: "Notes for the payer", kind: "textarea", wide: true },
      ],
      validate: (v) => {
        const e: Record<string, string> = {};
        if (v.amountMinor !== null && v.amountMinor <= 0)
          e.amountMinor = "Enter a positive amount.";
        if (v.dueOn && v.dueOn < today()) e.dueOn = "The due date is in the past.";
        if (v.description.trim().length < 3) e.description = "Describe what it is for.";
        return e;
      },
    },
  ],
});

export function InvoiceCreateRoute() {
  const athletes = useAdminAthletes();
  const issue = useIssueInvoice();
  const invoices = useInvoicesCurrency();
  return (
    <CreateFlow
      data={
        athletes.data
          ? {
              athletes: athletes.data.map((a) => ({
                id: a.athlete.id,
                name: `${a.athlete.firstName} ${a.athlete.lastName}`,
              })),
              currency: invoices,
            }
          : undefined
      }
      flow={invoiceFlow}
      onSubmit={async (v) => {
        const row = await issue.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          athleteId: v.athleteId as Id<"athlete">,
          description: v.description.trim(),
          amountMinor: v.amountMinor ?? 0,
          dueOn: v.dueOn ?? today(),
          notes: v.notes.trim() || null,
        });
        toast.success(`Invoice ${row.number} issued`, {
          description: `${row.athleteName} · ${money(row.total)}`,
        });
        return { to: "/finance" };
      }}
    />
  );
}

/** The academy's billing currency, from the invoices it already has (AED until the first). */
function useInvoicesCurrency(): string {
  const list = useConsoleList<InvoiceRecord>("invoices");
  return list.data?.[0]?.total.currency ?? "AED";
}

// --- Record payment -----------------------------------------------------------------------------

const METHODS: readonly { id: ManualPaymentMethod; label: string }[] = [
  { id: "transfer", label: "Bank transfer" },
  { id: "cash", label: "Cash" },
];

export function RecordPaymentSheet({
  invoice,
  isOpen,
  onOpenChange,
}: {
  invoice: AdminInvoiceRow | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <OverlaySheet
      ariaLabel="Record payment"
      isOpen={isOpen && invoice !== null}
      size="sm"
      onOpenChange={onOpenChange}
    >
      {isOpen && invoice ? <RecordPaymentBody invoice={invoice} /> : null}
    </OverlaySheet>
  );
}

function RecordPaymentBody({ invoice }: { invoice: AdminInvoiceRow }) {
  const layer = useOverlayLayer();
  const record = useRecordInvoicePayment();
  const [method, setMethod] = useState<ManualPaymentMethod>("transfer");
  const [amount, setAmount] = useState<number | null>(invoice.amountDue.amountMinor);
  const [reference, setReference] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key] = useState(newIdempotencyKey);
  // Unsaved when anything differs from what the sheet opened with.
  const isDirty =
    method !== "transfer" || amount !== invoice.amountDue.amountMinor || reference.trim() !== "";

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!amount || amount <= 0) e.amountMinor = "Enter the amount received.";
    else if (amount > invoice.amountDue.amountMinor)
      e.amountMinor = `More than the ${money(invoice.amountDue)} due.`;
    if (method === "transfer" && reference.trim().length < 3)
      e.reference = "Enter the transfer reference from the bank statement.";
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await record.mutateAsync({
        idempotencyKey: key,
        invoiceId: invoice.id,
        method,
        amountMinor: amount ?? 0,
        reference: reference.trim(),
      });
      toast.success(`Payment recorded on ${invoice.number}`, {
        description: `${money({ amountMinor: amount ?? 0, currency: invoice.amountDue.currency })} · ${
          method === "cash" ? "cash" : "bank transfer"
        }`,
      });
      // Saved: close without the discard prompt.
      layer.forceClose();
    } catch (err) {
      setErrors(fieldErrors(err));
      toastError(err, "Couldn't record the payment");
    }
  };

  return (
    <ResourceDrawer
      primary={{
        label: "Record payment",
        isPending: record.isPending,
        onPress: () => void submit(),
      }}
      subtitle={`${invoice.payerName} · ${money(invoice.amountDue)} due`}
      title={`Record payment · ${invoice.number}`}
    >
      <OverlayForm
        className="space-y-4"
        id={`record-payment-${invoice.id}`}
        isDirty={isDirty}
        onSubmit={() => void submit()}
      >
        <p className="type-small text-muted">
          For money received outside the app. The payment is posted to the ledger and the invoice
          updates; it is audited.
        </p>
        <Bound
          error={errors.method}
          field={{
            name: "method",
            label: "Received by",
            kind: "select",
            required: true,
            options: METHODS,
          }}
          value={method}
          onChange={(v) => setMethod((v as ManualPaymentMethod) ?? "transfer")}
        />
        <Bound
          error={errors.amountMinor}
          field={{
            name: "amountMinor",
            label: "Amount received",
            kind: "money",
            currency: invoice.amountDue.currency,
            required: true,
          }}
          value={amount}
          onChange={(v) => setAmount(typeof v === "number" ? v : null)}
        />
        <Bound
          error={errors.reference}
          field={{
            name: "reference",
            label: method === "cash" ? "Receipt number (optional)" : "Transfer reference",
            kind: "text",
            required: method === "transfer",
          }}
          value={reference}
          onChange={(v) => setReference(String(v ?? ""))}
        />
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- Void (reason required) ---------------------------------------------------------------------

export function VoidInvoicesDialog({
  invoices,
  isOpen,
  onOpenChange,
}: {
  invoices: readonly AdminInvoiceRow[];
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const voidInvoices = useVoidInvoices();
  const [key, setKey] = useState(newIdempotencyKey);
  const one = invoices.length === 1 ? invoices[0]! : null;
  return (
    <ReasonDialog
      body="A voided invoice stays on the ledger with a reversing entry and can't be reopened. Paid invoices need a refund instead; they are reported back."
      confirmLabel={one ? "Void invoice" : `Void ${invoices.length} invoices`}
      isOpen={isOpen}
      title={one ? `Void invoice ${one.number}?` : `Void ${invoices.length} invoices?`}
      onConfirm={async (reason) => {
        const r = await voidInvoices.mutateAsync({
          idempotencyKey: key,
          invoiceIds: invoices.map((i) => i.id),
          reason,
        });
        bulkToast(r, "voided");
        setKey(newIdempotencyKey());
      }}
      onOpenChange={onOpenChange}
    />
  );
}

/** Send reminders (once a day per invoice; the server reports the ones it skipped). */
export function useRemind() {
  const remind = useRemindInvoices();
  return async (rows: readonly AdminInvoiceRow[]) => {
    try {
      bulkToast(
        await remind.mutateAsync({
          invoiceIds: rows.filter((r) => OPEN_STATUSES.has(r.status)).map((r) => r.id),
        }),
        "reminded",
      );
    } catch (e) {
      toastError(e, "Couldn't send reminders");
    }
  };
}
