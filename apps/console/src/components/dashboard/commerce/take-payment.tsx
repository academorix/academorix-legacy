import { useTrack } from "@academorix/analytics/react";
import { newIdempotencyKey, type OrderView, type PayLink } from "@academorix/api";
import { CopyValue, notify } from "@/components/platform";
import {
  useCreateInvoicePaymentLink,
  useRecordDeskPayment,
  useTakeTillPayment,
  useTillState,
} from "@academorix/api/react";
import { cashChangeMinor, type DeskPaymentMethod } from "@academorix/domain";
import { QrCode } from "@gravity-ui/icons";
import { Button, Skeleton } from "@heroui/react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

import { useT } from "@/lib/i18n";

import { useDeskCan } from "../front-desk/kit";

import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { formatDate } from "../format";
import { Bound, fieldErrors, money, useCommerceToasts } from "./kit";

/*
 * "Take payment" at reception: settle an invoiced order's whole amount due by cash or
 * card terminal, with the terminal approval code / receipt number. The server posts cash
 * drawer or terminal clearing against the payer's receivable, marks invoice + order paid
 * and audits it (`payments.record_desk`: owner, admin, branch manager, front desk).
 * With the caller's till open the payment goes through the till instead (front desk X.71):
 * same settlement, plus a receipt number and the drawer's expected cash. Cash received works
 * out the change to hand back; "Pay by link" shows the invoice's hosted pay link as a QR for the
 * payer to scan and pay on their own phone (desk payments day 1, OD-6).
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
  const track = useTrack();
  const viaTill = useTakeTillPayment();
  const till = useTillState(useDeskCan("payments.record_desk").can).data?.session;
  const onTill = till?.status === "open" && till.mine;
  const pending = direct.isPending || viaTill.isPending;
  const [method, setMethod] = useState<DeskPaymentMethod>("card_terminal");
  const [reference, setReference] = useState("");
  const [tendered, setTendered] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key] = useState(newIdempotencyKey);
  const due = order.invoice?.amountDue ?? order.total;
  // Cash is collected rounded to the branch's step (the server's figure); the terminal takes `due`.
  const collect = method === "cash" ? (order.cashDue ?? due) : due;
  const rounded = collect.amountMinor !== due.amountMinor;
  const change =
    method === "cash" && tendered != null ? cashChangeMinor(collect.amountMinor, tendered) : null;
  // Closing (×, Cancel, Esc, backdrop) asks first once a method or reference is entered.
  const isDirty = method !== "card_terminal" || reference.trim() !== "" || tendered != null;

  const submit = async () => {
    const e: Record<string, string> = {};
    if (method === "card_terminal" && reference.trim().length < 4)
      e.reference = t("console.commerce.takePayment.error.reference");
    // On the till a cash slip number is optional: the receipt number stands in for it.
    else if (method === "cash" && !onTill && reference.trim().length < 2)
      e.reference = t("console.commerce.takePayment.error.receipt");
    if (method === "cash" && tendered != null && change == null)
      e.tendered = t("console.commerce.takePayment.error.tendered", { amount: money(collect) });
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const input = { idempotencyKey: key, orderId: order.id, method, reference: reference.trim() };
      const taken = onTill ? await viaTill.mutateAsync(input) : null;
      const receipt = taken?.receiptNumber ?? null;
      if (!onTill) await direct.mutateAsync(input);
      if (order.invoice)
        track("invoice_paid", {
          invoice_id: order.invoice.id,
          currency: due.currency,
          amount_minor: due.amountMinor,
          method: method === "cash" ? "cash" : "card",
        });
      notify.success(
        t("console.commerce.takePayment.toast", { amount: money(taken?.amount ?? collect) }),
        {
          description: `${receipt ? `${receipt} · ` : ""}${order.number} · ${
            method === "cash"
              ? t("console.commerce.takePayment.cashLower")
              : t("console.commerce.takePayment.terminalLower")
          }`,
        },
      );
      layer.forceClose();
    } catch (err) {
      setErrors(fieldErrors(err));
      toastError(err, t("console.commerce.takePayment.error.failed"));
    }
  };

  return (
    <ResourceDrawer
      primary={{
        label: t("console.commerce.takePayment.record", { amount: money(collect) }),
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
        {method === "cash" ? (
          <>
            {rounded ? (
              <p className="type-small text-muted">
                {t("console.commerce.takePayment.cashRounded", {
                  amount: money(collect),
                  due: money(due),
                })}
              </p>
            ) : null}
            <Bound
              error={errors.tendered}
              field={{
                name: "tendered",
                label: t("console.commerce.takePayment.tendered"),
                kind: "money",
                currency: due.currency,
              }}
              value={tendered}
              onChange={(v) => setTendered(typeof v === "number" ? v : null)}
            />
            {change != null ? (
              <p aria-live="polite" className="type-body font-medium">
                {t("console.commerce.takePayment.change", {
                  amount: money({ amountMinor: change, currency: due.currency }),
                })}
              </p>
            ) : null}
          </>
        ) : null}
      </OverlayForm>
      {order.invoice ? <PayLinkQr invoiceId={order.invoice.id} /> : null}
    </ResourceDrawer>
  );
}

/**
 * The invoice's hosted pay link as a QR (and the address to copy): the payer scans it and pays
 * by card on their own phone; the webhook settles the invoice. Each press mints a new link,
 * which revokes the previous one.
 */
function PayLinkQr({ invoiceId }: { invoiceId: NonNullable<OrderView["invoice"]>["id"] }) {
  const t = useT();
  const mint = useCreateInvoicePaymentLink();
  const { toastError } = useCommerceToasts();
  const [link, setLink] = useState<PayLink | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!link) return;
    let live = true;
    void QRCode.toDataURL(link.url, { margin: 1, width: 192 }).then((u) => live && setSrc(u));
    return () => {
      live = false;
    };
  }, [link]);
  const show = async () => {
    try {
      setSrc(null);
      setLink(await mint.mutateAsync({ idempotencyKey: newIdempotencyKey(), invoiceId }));
    } catch (err) {
      toastError(err, t("console.commerce.takePayment.payLink.failed"));
    }
  };
  return (
    <section className="mt-6 space-y-3 border-t border-separator pt-4">
      <div className="space-y-1">
        <p className="type-body font-medium">{t("console.commerce.takePayment.payLink.title")}</p>
        <p className="type-small text-muted">{t("console.commerce.takePayment.payLink.intro")}</p>
      </div>
      {link ? (
        <div className="space-y-3 text-center">
          {src ? (
            <img
              alt={t("console.commerce.takePayment.payLink.qrAlt")}
              className="mx-auto size-48 rounded-surface bg-white p-2"
              src={src}
            />
          ) : (
            <Skeleton className="mx-auto size-48 rounded-lg" />
          )}
          <p className="type-small text-muted">
            {t("console.commerce.takePayment.payLink.expires", {
              date: formatDate(link.expiresAt.slice(0, 10)),
            })}
          </p>
          <CopyValue label={t("console.commerce.takePayment.payLink.address")} value={link.url} />
        </div>
      ) : null}
      <Button isPending={mint.isPending} variant="secondary" onPress={() => void show()}>
        <QrCode aria-hidden className="size-4" />
        {link
          ? t("console.commerce.takePayment.payLink.renew")
          : t("console.commerce.takePayment.payLink.show")}
      </Button>
    </section>
  );
}
