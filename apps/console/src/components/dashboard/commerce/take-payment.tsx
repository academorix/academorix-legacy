import { newIdempotencyKey, type OrderView } from "@academorix/api";
import { useRecordDeskPayment } from "@academorix/api/react";
import type { DeskPaymentMethod } from "@academorix/domain";
import { toast } from "@heroui/react";
import { useState } from "react";

import { OverlaySheet, ResourceDrawer } from "../drawer";
import { Bound, fieldErrors, money, toastError } from "./kit";

/*
 * "Take payment" at reception: settle an invoiced order's whole amount due by cash or
 * card terminal, with the terminal approval code / receipt number. The server posts cash
 * drawer or terminal clearing against the payer's receivable, marks invoice + order paid
 * and audits it (`payments.record_desk`: owner, admin, branch manager, front desk).
 */

const METHODS: readonly { id: DeskPaymentMethod; label: string }[] = [
  { id: "card_terminal", label: "Card terminal" },
  { id: "cash", label: "Cash" },
];

export function TakePaymentSheet({
  order,
  isOpen,
  onOpenChange,
}: {
  order: OrderView;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <OverlaySheet ariaLabel="Take payment" isOpen={isOpen} size="sm" onOpenChange={onOpenChange}>
      {isOpen ? <TakePaymentBody order={order} onDone={() => onOpenChange(false)} /> : null}
    </OverlaySheet>
  );
}

function TakePaymentBody({ order, onDone }: { order: OrderView; onDone: () => void }) {
  const pay = useRecordDeskPayment();
  const [method, setMethod] = useState<DeskPaymentMethod>("card_terminal");
  const [reference, setReference] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key] = useState(newIdempotencyKey);
  const due = order.invoice?.amountDue ?? order.total;

  const submit = async () => {
    const e: Record<string, string> = {};
    if (method === "card_terminal" && reference.trim().length < 4)
      e.reference = "Enter the approval code from the terminal slip.";
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await pay.mutateAsync({
        idempotencyKey: key,
        orderId: order.id,
        method,
        reference: reference.trim(),
      });
      toast.success(`Paid at reception — ${money(due)}`, {
        description: `${order.number} · ${method === "cash" ? "cash" : "card terminal"}`,
      });
      onDone();
    } catch (err) {
      setErrors(fieldErrors(err));
      toastError(err, "Couldn't record the payment");
    }
  };

  return (
    <ResourceDrawer
      primary={{
        label: `Record ${money(due)}`,
        isPending: pay.isPending,
        onPress: () => void submit(),
      }}
      subtitle={`${order.payer.name} · invoice ${order.invoice?.number ?? "—"}`}
      title="Take payment"
    >
      <div className="space-y-4">
        <p className="type-small text-muted">
          The whole amount due is settled. Hand over the receipt; the payment shows on the invoice
          and in the ledger.
        </p>
        <Bound
          error={errors.method}
          field={{
            name: "method",
            label: "Paid by",
            kind: "select",
            required: true,
            options: METHODS,
          }}
          value={method}
          onChange={(v) => setMethod((v as DeskPaymentMethod) ?? "card_terminal")}
        />
        <Bound
          error={errors.reference}
          field={{
            name: "reference",
            label: method === "cash" ? "Receipt number (optional)" : "Terminal approval code",
            kind: "text",
            required: method === "card_terminal",
          }}
          value={reference}
          onChange={(v) => setReference(String(v ?? ""))}
        />
      </div>
    </ResourceDrawer>
  );
}
