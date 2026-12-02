import { useTrack } from "@academorix/analytics/react";
import { newIdempotencyKey, type OrderView, type PayLink } from "@academorix/api";
import { CopyValue, notify } from "@/components/platform";
import {
  useChargeDeskCardOnFile,
  useCreateInvoicePaymentLink,
  useDeskSavedCards,
  useRecordDeskPayment,
  useTakeTillPayment,
  useTillState,
} from "@academorix/api/react";
import {
  BRAND_LABELS,
  cashChangeMinor,
  TILL_PAYMENT_METHODS,
  type PaymentMethodBrand,
  type TillPaymentMethod,
} from "@academorix/domain";
import { QrCode } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  Description,
  FieldError,
  Label,
  Radio,
  RadioGroup,
  Skeleton,
} from "@heroui/react";
import QRCode from "qrcode";
import { useEffect, useId, useState } from "react";

import { useT, useTn } from "@/components/i18n/i18n";

import { useDeskCan } from "../front-desk/kit";

import { ConfirmDialog } from "../crud";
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
 * "Card on file" (ACA-2442) charges one of the payer's saved cards (brand + last 4 only) once the
 * payer agrees: staff tick the consent, then confirm the amount and the card in a dialog. On the
 * open till it is the till's card line; the invoice is marked paid when the provider confirms.
 */

/** A saved card the way a statement names it: "Visa •••• 4242". */
const cardName = (c: { brand: string; last4: string | null }) =>
  `${BRAND_LABELS[c.brand as PaymentMethodBrand] ?? c.brand}${c.last4 ? ` •••• ${c.last4}` : ""}`;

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
  const chargeCard = useChargeDeskCardOnFile();
  const till = useTillState(useDeskCan("payments.record_desk").can).data?.session;
  const onTill = till?.status === "open" && till.mine;
  const pending = direct.isPending || viaTill.isPending || chargeCard.isPending;
  const [method, setMethod] = useState<TillPaymentMethod>("card_terminal");
  const [reference, setReference] = useState("");
  const [tendered, setTendered] = useState<number | null>(null);
  const [cardId, setCardId] = useState<string | null>(null);
  const [consented, setConsented] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key] = useState(newIdempotencyKey);
  const cards = useDeskSavedCards(method === "card_on_file" ? order.id : null);
  const card = cards.data?.cards.find((c) => c.id === cardId && !c.blocked) ?? null;
  const due = order.invoice?.amountDue ?? order.total;
  // Cash is collected rounded to the branch's step (the server's figure); the terminal takes `due`.
  const collect = method === "cash" ? (order.cashDue ?? due) : due;
  const rounded = collect.amountMinor !== due.amountMinor;
  const change =
    method === "cash" && tendered != null ? cashChangeMinor(collect.amountMinor, tendered) : null;
  // Closing (×, Cancel, Esc, backdrop) asks first once a method or reference is entered.
  const isDirty =
    method !== "card_terminal" || reference.trim() !== "" || tendered != null || consented;

  const methodLower = (m: TillPaymentMethod) =>
    m === "cash"
      ? t("console.commerce.takePayment.cashLower")
      : m === "card_on_file"
        ? t("console.commerce.takePayment.cardOnFile.lower")
        : t("console.commerce.takePayment.terminalLower");

  /** Card on file: checked here, charged only after the confirmation dialog. */
  const reviewCharge = () => {
    const e: Record<string, string> = {};
    if (!card) e.card = t("console.commerce.takePayment.cardOnFile.error.card");
    else if (!consented) e.consent = t("console.commerce.takePayment.cardOnFile.error.consent");
    setErrors(e);
    if (!Object.keys(e).length) setConfirming(true);
  };

  const charge = async () => {
    if (!card) return;
    try {
      // No fixed key: a declined card may be followed by another card; the server refuses a second
      // charge while one for this invoice is still going through.
      const taken = onTill
        ? await viaTill.mutateAsync({
            orderId: order.id,
            method: "card_on_file",
            reference: "",
            paymentMethodId: card.id,
            payerConsented: true,
          })
        : null;
      if (!onTill)
        await chargeCard.mutateAsync({
          orderId: order.id,
          paymentMethodId: card.id,
          payerConsented: true,
        });
      if (order.invoice)
        track("invoice_paid", {
          invoice_id: order.invoice.id,
          currency: due.currency,
          amount_minor: due.amountMinor,
          method: "card",
        });
      notify.success(t("console.commerce.takePayment.cardOnFile.toast", { amount: money(due) }), {
        description: `${taken?.receiptNumber ? `${taken.receiptNumber} · ` : ""}${
          order.number
        } · ${cardName(card)}`,
      });
      setConfirming(false);
      layer.forceClose();
    } catch (err) {
      setConfirming(false);
      setErrors(fieldErrors(err));
      toastError(err, t("console.commerce.takePayment.cardOnFile.failed"));
    }
  };

  const submit = async () => {
    if (method === "card_on_file") return reviewCharge();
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
          description: `${receipt ? `${receipt} · ` : ""}${order.number} · ${methodLower(method)}`,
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
        label:
          method === "card_on_file"
            ? t("console.commerce.takePayment.cardOnFile.review", { amount: money(due) })
            : t("console.commerce.takePayment.record", { amount: money(collect) }),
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
            options: TILL_PAYMENT_METHODS.map((m) => ({
              id: m,
              label:
                m === "cash"
                  ? t("console.commerce.takePayment.cash")
                  : m === "card_on_file"
                    ? t("console.commerce.takePayment.cardOnFile.method")
                    : t("console.commerce.takePayment.terminal"),
            })),
          }}
          value={method}
          onChange={(v) => {
            setMethod((v as TillPaymentMethod) ?? "card_terminal");
            setErrors({});
          }}
        />
        {method === "card_on_file" ? (
          <CardOnFile
            cardId={cardId}
            cards={cards}
            consented={consented}
            due={due}
            errors={errors}
            payer={order.payer.name}
            onCard={setCardId}
            onConsent={setConsented}
          />
        ) : (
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
        )}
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
      <ConfirmDialog
        isOpen={confirming}
        spec={
          card
            ? {
                title: t("console.commerce.takePayment.cardOnFile.confirmTitle", {
                  amount: money(due),
                  card: cardName(card),
                }),
                body: t("console.commerce.takePayment.cardOnFile.confirmBody", {
                  amount: money(due),
                  card: cardName(card),
                  payer: order.payer.name,
                }),
                confirmLabel: t("console.commerce.takePayment.cardOnFile.charge", {
                  amount: money(due),
                }),
                tone: "default",
              }
            : null
        }
        onConfirm={charge}
        onOpenChange={(open) => {
          if (!open && !pending) setConfirming(false);
        }}
      />
    </ResourceDrawer>
  );
}

/**
 * The payer's saved cards (brand, last 4, expiry; one that can't be charged says why and can't be
 * picked) and the consent the payer gives at the desk before anything is charged.
 */
function CardOnFile({
  cards,
  cardId,
  consented,
  due,
  payer,
  errors,
  onCard,
  onConsent,
}: {
  cards: ReturnType<typeof useDeskSavedCards>;
  cardId: string | null;
  consented: boolean;
  due: OrderView["total"];
  payer: string;
  errors: Record<string, string>;
  onCard: (id: string | null) => void;
  onConsent: (v: boolean) => void;
}) {
  const t = useT();
  const tn = useTn();
  const id = useId();
  const list = cards.data?.cards ?? [];
  const blockedText = (b: NonNullable<(typeof list)[number]["blocked"]>) =>
    b === "expired"
      ? t("console.commerce.takePayment.cardOnFile.blocked.expired")
      : b === "saved_elsewhere"
        ? t("console.commerce.takePayment.cardOnFile.blocked.savedElsewhere")
        : t("console.commerce.takePayment.cardOnFile.blocked.off");
  if (cards.isPending) return <Skeleton className="h-24 w-full rounded-surface" />;
  if (cards.isError)
    return (
      <p className="type-small text-danger" role="alert">
        {t("console.commerce.takePayment.cardOnFile.loadFailed")}
      </p>
    );
  return (
    <div className="space-y-3">
      {cards.data?.blocker ? (
        <p className="type-small text-warning" role="status">
          {cards.data.blocker}
        </p>
      ) : null}
      {list.length === 0 ? (
        <p className="type-small text-muted">
          {t("console.commerce.takePayment.cardOnFile.none", { payer })}
        </p>
      ) : (
        <RadioGroup
          aria-labelledby={`${id}-cards`}
          isInvalid={!!errors.card}
          value={cardId}
          onChange={(v) => onCard(v || null)}
        >
          <Label id={`${id}-cards`}>{t("console.commerce.takePayment.cardOnFile.pick")}</Label>
          {list.map((c) => (
            <Radio key={c.id} isDisabled={!!c.blocked || !!cards.data?.blocker} value={c.id}>
              <Radio.Content className="min-h-11 sm:min-h-8">
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Label>
                  {cardName(c)}
                  {c.expMonth && c.expYear
                    ? ` · ${t("console.commerce.takePayment.cardOnFile.expires", {
                        date: `${String(c.expMonth).padStart(2, "0")}/${String(c.expYear).slice(-2)}`,
                      })}`
                    : ""}
                  {c.isDefault ? ` · ${t("console.commerce.takePayment.cardOnFile.default")}` : ""}
                </Label>
                {c.blocked ? <Description>{blockedText(c.blocked)}</Description> : null}
              </Radio.Content>
            </Radio>
          ))}
          {errors.card ? <FieldError>{errors.card}</FieldError> : null}
        </RadioGroup>
      )}
      {list.length > 0 ? (
        <div className="space-y-1">
          <Checkbox isSelected={consented} onChange={onConsent}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <span className="type-small">
                {tn("console.commerce.takePayment.cardOnFile.consent", {
                  payer,
                  amount: money(due),
                })}
              </span>
            </Checkbox.Content>
          </Checkbox>
          {errors.consent ? (
            <p className="type-small text-danger" role="alert">
              {errors.consent}
            </p>
          ) : null}
        </div>
      ) : null}
      <p className="type-small text-muted">{t("console.commerce.takePayment.cardOnFile.intro")}</p>
    </div>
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
            <Skeleton className="mx-auto size-48" />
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
