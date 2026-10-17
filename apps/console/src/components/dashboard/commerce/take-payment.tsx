import { newIdempotencyKey, type OrderView } from "@academorix/api";
import { notify } from "@/components/platform";
import { useRecordDeskPayment, useTakeTillPayment, useTillState } from "@academorix/api/react";
import type { DeskPaymentMethod } from "@academorix/domain";
import { useState } from "react";

import { useT } from "@/lib/i18n";

import { useDeskCan } from "../front-desk/kit";

import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { Bound, fieldErrors, money, useCommerceToasts } from "./kit";

/*
 * "Take payment" at reception: settle an invoiced order's whole amount due by cash or
 * card terminal, with the terminal approval code / receipt number. The server posts cash
 * drawer or terminal clearing against the payer's receivable, marks invoice + order paid
 * and audits it (`payments.record_desk`: owner, admin, branch manager, front desk).
 * With the caller's till open the payment goes through the till instead (front desk X.71):
 * same settlement, plus a receipt number and the drawer's expected cash.
 */

const METHODS: readonly DeskPaymentMethod[] = ["card_terminal", "cash"];

export function TakePaymentSheet({
  order,
  isOpen,
  onOpenChange,
}: {
  order: OrderView;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.commerce.takePayment.title")}
      isOpen={isOpen}
      size="sm"
      onOpenChange={onOpenChange}
    >
      {isOpen ? <TakePaymentBody order={order} /> : null}
    </OverlaySheet>
  );
}

function TakePaymentBody({ order }: { order: OrderView }) {
  const layer = useOverlayLayer();
  const t = useT();
  const { toastError } = useCommerceToasts();
  const direct = useRecordDeskPayment();
  const viaTill = useTakeTillPayment();
  const till = useTillState(useDeskCan("payments.record_desk").can).data?.session;
  const onTill = till?.status === "open" && till.mine;
  const pending = direct.isPending || viaTill.isPending;
  const [method, setMethod] = useState<DeskPaymentMethod>("card_terminal");
  const [reference, setReference] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key] = useState(newIdempotencyKey);
  const due = order.invoice?.amountDue ?? order.total;
  // Closing (×, Cancel, Esc, backdrop) asks first once a method or reference is entered.
  const isDirty = method !== "card_terminal" || reference.trim() !== "";

  const submit = async () => {
    const e: Record<string, string> = {};
    if (method === "card_terminal" && reference.trim().length < 4)
      e.reference = t("console.commerce.takePayment.error.reference");
    // On the till a cash slip number is optional: the receipt number stands in for it.
    else if (method === "cash" && !onTill && reference.trim().length < 2)
      e.reference = t("console.commerce.takePayment.error.receipt");
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const input = { idempotencyKey: key, orderId: order.id, method, reference: reference.trim() };
      const receipt = onTill ? (await viaTill.mutateAsync(input)).receiptNumber : null;
      if (!onTill) await direct.mutateAsync(input);
      notify.success(t("console.commerce.takePayment.toast", { amount: money(due) }), {
        description: `${receipt ? `${receipt} · ` : ""}${order.number} · ${
          method === "cash"
            ? t("console.commerce.takePayment.cashLower")
            : t("console.commerce.takePayment.terminalLower")
        }`,
      });
      layer.forceClose();
    } catch (err) {
      setErrors(fieldErrors(err));
      toastError(err, t("console.commerce.takePayment.error.failed"));
    }
  };

  return (
    <ResourceDrawer
      primary={{
        label: t("console.commerce.takePayment.record", { amount: money(due) }),
        isPending: pending,
        onPress: () => void submit(),
      }}
      subtitle={t("console.commerce.takePayment.subtitle", {
        payer: order.payer.name,
        invoice: order.invoice?.number ?? "—",
      })}
      title={t("console.commerce.takePayment.title")}
    >
      {/* Enter doesn't record a payment: the primary button is the only submit. */}
      <OverlayForm
        className="space-y-4"
        id="take-payment"
        isDirty={isDirty}
        onSubmit={() => undefined}
      >
        <p className="type-small text-muted">{t("console.commerce.takePayment.intro")}</p>
        {onTill ? (
          <p className="type-small text-muted">
            {t("console.commerce.takePayment.onTill", { name: till.cashierName })}
          </p>
        ) : null}
        <Bound
          error={errors.method}
          field={{
            name: "method",
            label: t("console.commerce.takePayment.paidBy"),
            kind: "select",
            required: true,
            options: METHODS.map((m) => ({
              id: m,
              label:
                m === "cash"
                  ? t("console.commerce.takePayment.cash")
                  : t("console.commerce.takePayment.terminal"),
            })),
          }}
          value={method}
          onChange={(v) => setMethod((v as DeskPaymentMethod) ?? "card_terminal")}
        />
        <Bound
          error={errors.reference}
          field={{
            name: "reference",
            label:
              method === "cash"
                ? t("console.commerce.takePayment.receiptNumber")
                : t("console.commerce.takePayment.approvalCode"),
            kind: "text",
            required: !(onTill && method === "cash"),
          }}
          value={reference}
          onChange={(v) => setReference(String(v ?? ""))}
        />
      </OverlayForm>
    </ResourceDrawer>
  );
}
