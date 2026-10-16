import { newIdempotencyKey, type AdminInvoiceRow } from "@academorix/api";
import { notify } from "@/components/platform";
import {
  useAdminAthletes,
  useInvoicePdf,
  useIssueInvoice,
  useRecordInvoicePayment,
  useRemindInvoices,
  useVoidInvoices,
} from "@academorix/api/react";
import type { Id, InvoiceStatus, ManualPaymentMethod } from "@academorix/domain";
import { roleCan } from "@academorix/iam";
import { useMemo, useState } from "react";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n, useT } from "@/lib/i18n";
import { canPrintReceipt, invoiceDoc, receiptDoc } from "@/lib/print-builders";
import { printDocument } from "@/lib/print-job";
import { base64ToBlob, saveFile } from "@/lib/save-file";
import { useAcademyDefaults } from "@/lib/use-academy-defaults";

import { useConsoleList, type InvoiceRecord } from "../refine";

import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { ReasonDialog } from "../reason-dialog";
import { Bound, fieldErrors, money, useCommerceToasts } from "./kit";
import { fieldHelp } from "../help/registry";
import { INVOICE_LABEL } from "../status";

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

function useInvoiceFlow() {
  const t = useT();
  return useMemo(
    () =>
      defineCreateFlow<InvoiceValues, InvoiceData>({
        id: "commerce.invoice.issue",
        resource: "invoices",
        tier: "drawer",
        module: "M6",
        title: t("console.commerce.invoices.new"),
        description: t("console.commerce.invoices.flow.description"),
        submitLabel: t("console.commerce.invoices.flow.submit"),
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
            title: t("console.commerce.invoices.flow.step"),
            fields: (d) => [
              {
                name: "athleteId",
                label: t("console.commerce.invoices.field.athlete"),
                kind: "select",
                required: true,
                wide: true,
                options: d.athletes.map((a) => ({ id: a.id, label: a.name })),
                description: t("console.commerce.invoices.field.athleteHint"),
              },
              {
                name: "description",
                label: t("console.commerce.invoices.field.description"),
                kind: "text",
                required: true,
                wide: true,
                placeholder: t("console.commerce.invoices.field.descriptionPlaceholder"),
              },
              {
                name: "amountMinor",
                label: t("console.commerce.invoices.field.amount"),
                kind: "money",
                currency: d.currency,
                required: true,
              },
              {
                name: "dueOn",
                help: fieldHelp("newInvoice", "dueOn"),
                label: t("console.commerce.invoices.field.dueOn"),
                kind: "date",
                required: true,
              },
              {
                name: "notes",
                label: t("console.commerce.invoices.field.notes"),
                kind: "textarea",
                wide: true,
              },
            ],
            validate: (v) => {
              const e: Record<string, string> = {};
              if (v.amountMinor !== null && v.amountMinor <= 0)
                e.amountMinor = t("console.commerce.invoices.error.positiveAmount");
              if (v.dueOn && v.dueOn < today())
                e.dueOn = t("console.commerce.invoices.error.dueInPast");
              if (v.description.trim().length < 3)
                e.description = t("console.commerce.invoices.error.description");
              return e;
            },
          },
        ],
      }),
    [t],
  );
}

export function InvoiceCreateRoute() {
  const t = useT();
  const invoiceFlow = useInvoiceFlow();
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
        notify.success(t("console.commerce.invoices.toast.issued", { number: row.number }), {
          description: `${row.athleteName} · ${money(row.total)}`,
        });
        return { to: "/finance/invoices" };
      }}
    />
  );
}

/** The billing currency: the invoices' own, else the academy's (S.33). */
function useInvoicesCurrency(): string {
  const list = useConsoleList<InvoiceRecord>("invoices");
  const academy = useAcademyDefaults();
  return list.data?.[0]?.total.currency ?? academy.currency;
}

// --- Record payment -----------------------------------------------------------------------------

const METHODS: readonly ManualPaymentMethod[] = ["transfer", "cash"];

export function RecordPaymentSheet({
  invoice,
  isOpen,
  onOpenChange,
}: {
  invoice: AdminInvoiceRow | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.commerce.invoices.record.action")}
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
  const t = useT();
  const { toastError } = useCommerceToasts();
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
    if (!amount || amount <= 0) e.amountMinor = t("console.commerce.invoices.record.error.amount");
    else if (amount > invoice.amountDue.amountMinor)
      e.amountMinor = t("console.commerce.invoices.record.error.tooMuch", {
        due: money(invoice.amountDue),
      });
    if (method === "transfer" && reference.trim().length < 3)
      e.reference = t("console.commerce.invoices.record.error.reference");
    else if (method === "cash" && !reference.trim())
      e.reference = t("console.commerce.invoices.record.error.receipt");
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const updated = await record.mutateAsync({
        idempotencyKey: key,
        invoiceId: invoice.id,
        method,
        amountMinor: amount ?? 0,
        reference: reference.trim(),
      });
      const received = { amountMinor: amount ?? 0, currency: invoice.amountDue.currency };
      notify.success(t("console.commerce.invoices.record.toast", { number: invoice.number }), {
        description: `${money(received)} · ${
          method === "cash"
            ? t("console.commerce.invoices.record.cashLower")
            : t("console.commerce.invoices.record.transferLower")
        }`,
        // The desk hands the payer a receipt there and then: the toast stays long enough to use.
        action: {
          label: t("console.print.action.receipt"),
          onPress: () =>
            printDocument(
              receiptDoc(updated, {
                received,
                method,
                reference,
                paidOn: new Date().toISOString(),
              }),
            ),
        },
        timeout: 15_000,
      });
      // Saved: close without the discard prompt.
      layer.forceClose();
    } catch (err) {
      setErrors(fieldErrors(err));
      toastError(err, t("console.commerce.invoices.record.error.failed"));
    }
  };

  return (
    <ResourceDrawer
      primary={{
        label: t("console.commerce.invoices.record.action"),
        isPending: record.isPending,
        onPress: () => void submit(),
      }}
      subtitle={t("console.commerce.invoices.record.subtitle", {
        payer: invoice.payerName,
        due: money(invoice.amountDue),
      })}
      title={t("console.commerce.invoices.record.title", { number: invoice.number })}
    >
      <OverlayForm
        className="space-y-4"
        id={`record-payment-${invoice.id}`}
        isDirty={isDirty}
        onSubmit={() => void submit()}
      >
        <p className="type-small text-muted">{t("console.commerce.invoices.record.intro")}</p>
        <Bound
          error={errors.method}
          field={{
            name: "method",
            label: t("console.commerce.invoices.record.receivedBy"),
            kind: "select",
            required: true,
            options: METHODS.map((m) => ({
              id: m,
              label:
                m === "cash"
                  ? t("console.commerce.invoices.record.cash")
                  : t("console.commerce.invoices.record.transfer"),
            })),
          }}
          value={method}
          onChange={(v) => setMethod((v as ManualPaymentMethod) ?? "transfer")}
        />
        <Bound
          error={errors.amountMinor}
          field={{
            name: "amountMinor",
            label: t("console.commerce.invoices.record.amountReceived"),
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
            help: fieldHelp("takePayment", "reference"),
            label:
              method === "cash"
                ? t("console.commerce.invoices.record.receiptNumber")
                : t("console.commerce.invoices.record.transferReference"),
            kind: "text",
            required: true,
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
  const t = useT();
  const { bulkToast } = useCommerceToasts();
  const voidInvoices = useVoidInvoices();
  const [key, setKey] = useState(newIdempotencyKey);
  const one = invoices.length === 1 ? invoices[0]! : null;
  return (
    <ReasonDialog
      body={t("console.commerce.invoices.void.body")}
      confirmLabel={
        one
          ? t("console.commerce.invoices.void.confirmOne")
          : t("console.commerce.invoices.void.confirmMany", { count: invoices.length })
      }
      isOpen={isOpen}
      title={
        one
          ? t("console.commerce.invoices.void.titleOne", { number: one.number })
          : t("console.commerce.invoices.void.titleMany", { count: invoices.length })
      }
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
  const t = useT();
  const { bulkToast, toastError } = useCommerceToasts();
  const remind = useRemindInvoices();
  const send = async (rows: readonly AdminInvoiceRow[]) => {
    try {
      bulkToast(
        await remind.mutateAsync({
          invoiceIds: rows.filter((r) => OPEN_STATUSES.has(r.status)).map((r) => r.id),
        }),
        "reminded",
      );
    } catch (e) {
      toastError(e, t("console.commerce.invoices.remind.failed"));
    }
  };
  // `isPending` lets the button that calls it show its spinner.
  return Object.assign(send, { isPending: remind.isPending });
}

/**
 * Print an invoice or a receipt, or save the invoice as a PDF (the OS save dialog in the desktop
 * app). Reading rights are the list's own; the PDF endpoint answers `not_found` to anyone the
 * server does not allow, which the toast words.
 */
export function useInvoiceOutput() {
  const t = useT();
  const { locale } = useI18n();
  const pdf = useInvoicePdf();
  return {
    print: (row: AdminInvoiceRow) => printDocument(invoiceDoc(row, INVOICE_LABEL(row.status))),
    receipt: (row: AdminInvoiceRow) => printDocument(receiptDoc(row)),
    canReceipt: canPrintReceipt,
    savePdf: async (row: AdminInvoiceRow) => {
      try {
        const f = await pdf.mutateAsync({ invoiceId: row.id, lang: locale === "ar" ? "ar" : "en" });
        // A cancelled save dialog is the person's answer, not a success to announce.
        if (await saveFile(f.filename, base64ToBlob(f.content, f.contentType)))
          notify.success(t("console.print.pdf.saved"), { description: f.filename });
      } catch (e) {
        notify.apiError(e, { description: t("console.print.pdf.failed") });
      }
    },
    isSavingPdf: pdf.isPending,
  };
}
