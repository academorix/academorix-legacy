import { newIdempotencyKey, type AdminInvoiceRow, type InvoicePayment } from "@academorix/api";
import {
  useCreditInvoiceBalance,
  useInvoicePayments,
  useReverseInvoicePayment,
} from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";

import { notify, SummaryTable } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { formatDateTime } from "../format";
import { ReasonDialog } from "../reason-dialog";
import { ErrorNote, RowsSkeleton } from "../ui";

/*
 * Finance › Invoices, the invoice drawer's money corrections (money audit L7, review finding 5):
 *
 *   InvoicePaymentsSection  the cash / bank transfer / card terminal payments staff recorded, each
 *                           with "Reverse" (a reason is required; a dialog, since a reversal is a
 *                           new ledger entry that cannot be taken back). Card and wallet payments
 *                           are never reversed here: a card payment is refunded.
 *   CreditBalanceDialog     credit the unpaid balance of a part-paid invoice (a credit note; no
 *                           money moves; reminders stop).
 *
 * Permissions are the server's: it refuses a caller without `finance.manage` at the invoice's
 * scope. The buttons follow the console role map only to stay out of the way.
 */

const METHOD_KEY = {
  cash: "console.money.payments.method.cash",
  bank_transfer: "console.money.payments.method.bankTransfer",
  card_terminal: "console.money.payments.method.cardTerminal",
  other: "console.money.payments.method.other",
} as const;

export function InvoicePaymentsSection({
  invoice,
  canReverse,
}: {
  invoice: AdminInvoiceRow;
  canReverse: boolean;
}) {
  const t = useT();
  const q = useInvoicePayments(invoice.id);
  const reverse = useReverseInvoicePayment();
  const [target, setTarget] = useState<InvoicePayment | null>(null);
  const [key, setKey] = useState(newIdempotencyKey);
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton label={t("console.money.payments.loading")} rows={2} />;
  if (q.data.length === 0)
    return <p className="type-small text-muted">{t("console.money.payments.none")}</p>;
  return (
    <>
      <SummaryTable
        caption={t("console.money.payments.caption", { number: invoice.number })}
        columns={[
          {
            id: "at",
            header: t("console.money.payments.col.when"),
            cell: (p) => formatDateTime(p.at),
          },
          {
            id: "method",
            header: t("console.money.payments.col.method"),
            cell: (p) => t(METHOD_KEY[p.method]),
          },
          {
            id: "amount",
            header: t("console.money.payments.col.amount"),
            align: "end",
            cell: (p) => <span className="type-data">{formatMoney(p.amount)}</span>,
          },
          {
            id: "state",
            header: t("console.money.payments.col.state"),
            align: "end",
            cell: (p) =>
              p.reversed ? (
                <Chip size="sm" variant="soft">
                  <Chip.Label>{t("console.money.payments.reversed")}</Chip.Label>
                </Chip>
              ) : canReverse ? (
                <Button
                  aria-label={t("console.money.payments.reverseLabel", {
                    amount: formatMoney(p.amount),
                  })}
                  size="sm"
                  variant="danger-soft"
                  onPress={() => {
                    setKey(newIdempotencyKey());
                    setTarget(p);
                  }}
                >
                  {t("console.money.payments.reverse")}
                </Button>
              ) : null,
          },
        ]}
        getRowId={(p) => p.id}
        minWidth={360}
        rows={q.data}
      />
      <ReasonDialog
        body={
          target
            ? t("console.money.payments.reverseBody", {
                amount: formatMoney(target.amount),
                number: invoice.number,
              })
            : undefined
        }
        confirmLabel={t("console.money.payments.reverseConfirm")}
        isOpen={target !== null}
        reasonHint={t("console.money.payments.reasonHint")}
        title={t("console.money.payments.reverseTitle")}
        onConfirm={async (reason) => {
          if (!target) return;
          const r = await reverse.mutateAsync({
            idempotencyKey: key,
            invoiceId: invoice.id,
            paymentId: target.id,
            reason,
          });
          notify.success(t("console.money.payments.reversedToast"), {
            description: t("console.money.payments.reversedToastBody", {
              amount: formatMoney(r.reversed),
              due: formatMoney(r.amountDue),
            }),
          });
        }}
        onOpenChange={(open) => !open && setTarget(null)}
      />
    </>
  );
}

export function CreditBalanceDialog({
  invoice,
  isOpen,
  onOpenChange,
}: {
  invoice: AdminInvoiceRow;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const credit = useCreditInvoiceBalance();
  const [key] = useState(newIdempotencyKey);
  return (
    <ReasonDialog
      body={t("console.money.creditBalance.body", {
        amount: formatMoney(invoice.amountDue),
        number: invoice.number,
      })}
      confirmLabel={t("console.money.creditBalance.confirm")}
      isOpen={isOpen}
      reasonHint={t("console.money.payments.reasonHint")}
      title={t("console.money.creditBalance.title", { number: invoice.number })}
      tone="default"
      onConfirm={async (reason) => {
        const r = await credit.mutateAsync({ idempotencyKey: key, invoiceId: invoice.id, reason });
        notify.success(t("console.money.creditBalance.toast", { amount: formatMoney(r.balance) }));
      }}
      onOpenChange={onOpenChange}
    />
  );
}
