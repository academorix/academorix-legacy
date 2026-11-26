import type { AdminInvoiceRow, AdminOrderRow, PayerOption } from "@academorix/api";
import {
  useAdminInvoices,
  useAdminOrders,
  useAdminPayers,
  useAdminProducts,
  useCreateOrder,
  useFlag,
  useRecordDeskPayment,
} from "@academorix/api/react";
import {
  formatMoney,
  type DeskPaymentMethod,
  type Id,
  type Money,
  type Product,
} from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Skeleton } from "heroui-native";
import { Banknote, ChevronRight, CloudOff, CreditCard, Plus } from "lucide-react-native";
import { useRef, useState } from "react";
import { Text, View } from "react-native";

import { ChoiceChip } from "@/components/commerce/choice-chip";
import { toastFailure } from "@/components/commerce/feedback";
import { DeskPayLink } from "@/components/front-desk/desk-pay-link";
import { DeskReceipt, type DeskReceiptData } from "@/components/front-desk/desk-receipt";
import {
  resolveDeskPayer,
  routeParam,
  type PayerChoice,
} from "@/components/front-desk/desk-payer-resolve";
import { splitName } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Empty } from "@/components/ui/empty";
import { ERROR_COPY, errorKind } from "@/components/ui/error-kind";
import { FormScreen } from "@/components/ui/form-screen";
import { Icon } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import { Pill } from "@/components/ui/pill";
import { ProductLockup } from "@/components/ui/product-lockup";
import { Rise } from "@/components/ui/rise";
import { Section } from "@/components/ui/section";
import { Face } from "@/components/ui/staff-avatar";
import { StripeRow } from "@/components/ui/stripe-row";
import { BigNum, Eyebrow } from "@/components/ui/typography";
import { confirmWithBiometrics } from "@/lib/biometrics";
import { useIsOnline } from "@/lib/connectivity";
import { buildDeskReceipt } from "@/lib/desk-receipt";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useSharedDesk } from "@/lib/shared-desk";
import { useStaffTaskDone } from "@/lib/staff-task";
import { deskActionAllowed } from "@/lib/shared-desk-policy";
import { useToast } from "@/lib/toast";
import { FormField } from "@/components/ui/form-field";

/*
 * Take payment at the desk (spec 054 wave 2; board MobileStaffDesk frames 6 and 9). Pick a payer,
 * see their open invoices, then record a cash or card-terminal reference payment against the
 * invoice's order, show the payer a pay link or QR, or start a product order for them. The server
 * decides: it needs `payments.record_desk` and the cashier's open till, and its message is shown as
 * it is. A payment confirms with Face ID / passcode first (when the member keeps payment re-auth
 * on). Payments are never queued offline. Money is integer minor units through `formatMoney`; no
 * amount counts or animates. Pay by Academorix shows once, at the foot of the screen.
 *
 * Tap to Pay on iPhone (frames 7 and 8) is not on this screen: it needs Apple's entitlement and a
 * native module, and stays off behind `frontDesk.mobilePayments` until the owner signs it off.
 */

/**
 * A failed load in place of an empty state: the shared description for the kind of failure and, when
 * trying again can help, "Try again". Not allowed / gone: the description alone (no retry).
 */
function LoadFailed({
  query,
  online,
  title,
  testID,
}: {
  query: { error: unknown; refetch: () => unknown };
  online: boolean;
  title: string;
  testID: string;
}) {
  const { t } = useI18n();
  const copy = ERROR_COPY[errorKind(query.error, online)];
  const retry = copy.action === "retry";
  return (
    <Empty
      compact
      icon={CloudOff}
      testID={testID}
      actionTestID={`${testID}.retry`}
      title={title}
      description={t(copy.descriptionKey)}
      {...(retry
        ? { actionLabel: t("mobile.queryState.retry"), onAction: () => void query.refetch() }
        : {})}
    />
  );
}

/** Open invoices: issued, partly paid or overdue, with something still due. */
const OPEN = new Set(["issued", "partially_paid", "overdue"]);

const STATUS_LABEL = {
  issued: "mobile.desk.payment.status.issued",
  partially_paid: "mobile.desk.payment.status.partiallyPaid",
  overdue: "mobile.desk.payment.status.overdue",
} as const;

export default function DeskPaymentScreen() {
  const { t } = useI18n();
  const params = useLocalSearchParams<{
    payerUserId?: string | string[];
    name?: string | string[];
  }>();
  const policy = useSharedDesk();
  const payPerm = useCan("payments.record_desk");
  const online = useIsOnline();
  // Off in staging / production until the desk payment flow is signed off (capability flag).
  const paymentsOn = useFlag("frontDesk.mobilePayments");
  const allowed = paymentsOn && payPerm && deskActionAllowed(policy, "payments");
  const [search, setSearch] = useState("");
  // The payer chosen on this screen (null = cleared). A payer named by the route (from the walk-in screen)
  // is shown only once the server's own payer search lists that id, and with the server's name: a link
  // cannot put a made-up name on the card. While that lookup runs the screen says so, and when it cannot
  // find the payer it says that too (M17): never a silent empty picker. See desk-payer-resolve.ts.
  const [picked, setPicked] = useState<PayerChoice | null | undefined>(undefined);
  const routePayerId = routeParam(params.payerUserId);
  const routeName = routeParam(params.name);
  const routePayerQ = useAdminPayers(
    routePayerId
      ? routeName
        ? { q: routeName, limit: 100 }
        : { limit: 500 }
      : { q: undefined, limit: 20 },
  );
  const resolved = resolveDeskPayer({
    routePayerId,
    picked,
    lookup: { data: routePayerQ.data, isError: routePayerQ.isError },
  });
  const payer = resolved.state === "selected" ? resolved.payer : null;
  const payers = useAdminPayers({ q: search.trim() || undefined, limit: 20 });
  if (!allowed)
    return (
      <View className="flex-1 bg-background">
        <Empty
          illustration="primer-kiosk"
          testID="desk.payment.noAccess"
          title={t("mobile.desk.payment.noAccessTitle")}
          description={t("mobile.desk.payment.noAccessDescription")}
        />
      </View>
    );
  return (
    <FormScreen
      background
      contentClassName="gap-5 px-5 pb-10 pt-4"
      glow={{ height: 240, testID: "desk.payment.glow" }}
    >
      {!online ? (
        <Notice
          tone="warning"
          icon={CloudOff}
          align="center"
          role="alert"
          testID="desk.payment.offline"
        >
          {t("mobile.desk.payment.offline")}
        </Notice>
      ) : null}
      {payer ? (
        <Rise index={0}>
          <StripeRow
            testID="desk.payment.payerCard"
            stripe={false}
            title={payer.name || t("mobile.desk.payment.payerSelected")}
            subtitle={t("mobile.desk.payment.payer")}
            leading={
              <Face kind="guardian" size="base" seed={payer.id} {...splitName(payer.name)} />
            }
            trailing={
              <Button
                size="sm"
                className="min-h-11"
                variant="secondary"
                accessibilityLabel={t("mobile.desk.payment.changePayer")}
                testID="desk.payment.changePayer"
                onPress={() => setPicked(null)}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.desk.payment.changePayer")}
                </Button.Label>
              </Button>
            }
          />
        </Rise>
      ) : resolved.state === "loading" ? (
        <View
          className="gap-3"
          testID="desk.payment.payerLoading"
          accessible
          accessibilityLabel={t("mobile.desk.payment.payerLoading")}
        >
          <Skeleton className="h-16 rounded-lg" />
        </View>
      ) : (
        <>
          {resolved.state === "notice" ? (
            <Notice tone="warning" icon={CloudOff} role="alert" testID="desk.payment.payerNotice">
              {t(
                resolved.reason === "not-listed"
                  ? "mobile.desk.payment.payerNotListed"
                  : "mobile.desk.payment.payerLookupFailed",
              )}
            </Notice>
          ) : null}
          <PayerPicker
            search={search}
            onSearch={setSearch}
            rows={payers.data ?? []}
            loading={payers.isPending}
            failed={payers.isError && !payers.data ? payers : null}
            online={online}
            onPick={(p) => setPicked({ id: p.userId, name: p.name })}
          />
        </>
      )}
      {payer ? (
        <>
          <OpenInvoices payerUserId={payer.id} online={online} />
          <ProductOrder payerUserId={payer.id} online={online} />
        </>
      ) : null}
      {/* Pay by Academorix: once on this screen, where money is paid and a receipt is shown. */}
      <ProductLockup product="pay" testID="desk.payment.lockup" />
    </FormScreen>
  );
}

function PayerPicker({
  search,
  onSearch,
  rows,
  loading,
  failed,
  online,
  onPick,
}: {
  search: string;
  onSearch: (v: string) => void;
  rows: readonly PayerOption[];
  loading: boolean;
  /** The payers query when it failed (never a normal "No payers"). */
  failed: { error: unknown; refetch: () => unknown } | null;
  online: boolean;
  onPick: (p: PayerOption) => void;
}) {
  const { t } = useI18n();
  return (
    <View className="gap-3">
      <FormField
        label={t("mobile.desk.payment.searchLabel")}
        description={t("mobile.desk.payment.searchHint")}
        testID="desk.payment.search"
        value={search}
        onChangeText={onSearch}
        placeholder={t("mobile.desk.payment.searchPlaceholder")}
        accessibilityLabel={t("mobile.desk.payment.searchLabel")}
        inputClassName="font-body text-lg"
        inputProps={{ autoCorrect: false, style: { minHeight: 52 } }}
      />
      {loading ? (
        <View className="gap-3" testID="desk.payment.payersLoading">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 rounded-lg" />
          ))}
        </View>
      ) : failed ? (
        <LoadFailed
          query={failed}
          online={online}
          title={t("mobile.queryState.error.title")}
          testID="desk.payment.payersError"
        />
      ) : rows.length === 0 ? (
        <Empty
          compact
          pictogram="payment"
          title={t("mobile.desk.payment.noPayers")}
          description={t("mobile.desk.state.noPayersBody")}
        />
      ) : (
        <View className="gap-3">
          {rows.map((p) => (
            <StripeRow
              key={p.userId}
              testID={`desk.payment.payer.${p.userId}`}
              stripe={false}
              title={p.name}
              subtitle={p.children.map((c) => c.name).join(", ") || p.email}
              leading={<Face kind="guardian" size="base" seed={p.userId} {...splitName(p.name)} />}
              trailing={<Icon as={ChevronRight} mirror size={16} color="muted" />}
              accessibilityLabel={t("mobile.desk.payment.pickPayer", { name: p.name })}
              onPress={() => {
                void Haptics.selectionAsync();
                onPick(p);
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function OpenInvoices({ payerUserId, online }: { payerUserId: Id<"user">; online: boolean }) {
  const { t } = useI18n();
  const invoices = useAdminInvoices(undefined, payerUserId);
  const orders = useAdminOrders({ payerUserId });
  const open = (invoices.data ?? []).filter(
    (i) => OPEN.has(i.status) && i.amountDue.amountMinor > 0,
  );
  // The desk payment is recorded against the invoice's order; they share the invoice number.
  const orderOf = (i: AdminInvoiceRow): AdminOrderRow | undefined =>
    (orders.data ?? []).find((o) => o.invoiceNumber === i.number);
  const [paying, setPaying] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<DeskReceiptData | null>(null);

  // A recorded payment is shown as its receipt on its own: the other invoices wait behind it.
  if (receipt)
    return (
      <Rise index={0}>
        <DeskReceipt data={receipt} onDone={() => router.back()} onBack={() => setReceipt(null)} />
      </Rise>
    );

  return (
    <Section title={t("mobile.desk.payment.openInvoices")}>
      {invoices.isPending ? (
        <View className="gap-3" testID="desk.payment.invoicesLoading">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-28 rounded-lg" />
          ))}
        </View>
      ) : invoices.isError && !invoices.data ? (
        <LoadFailed
          query={invoices}
          online={online}
          title={t("mobile.queryState.title.payments")}
          testID="desk.payment.invoicesError"
        />
      ) : open.length === 0 ? (
        <Empty
          compact
          pictogram="invoice"
          title={t("mobile.desk.payment.noOpen")}
          description={t("mobile.desk.state.noOpenBody")}
        />
      ) : (
        <View className="gap-3" testID="desk.payment.invoices">
          {open.map((i) => {
            const order = orderOf(i);
            return (
              <StripeRow
                key={i.id}
                testID={`desk.payment.invoice.${i.id}`}
                stripe={false}
                title={i.number}
                subtitle={i.athleteName}
                trailing={
                  <Pill
                    label={t(STATUS_LABEL[i.status as keyof typeof STATUS_LABEL])}
                    tone={i.status === "overdue" ? "danger" : "warning"}
                  />
                }
              >
                <BigNum testID={`desk.payment.due.${i.id}`} className="text-3xl leading-9">
                  {formatMoney(i.amountDue)}
                </BigNum>
                {order ? (
                  paying === i.id ? (
                    <PayForm
                      order={order}
                      invoiceNumber={i.number}
                      due={i.amountDue}
                      online={online}
                      onCancel={() => setPaying(null)}
                      onPaid={(data) => {
                        setPaying(null);
                        setReceipt(data);
                      }}
                    />
                  ) : (
                    <View className="gap-2">
                      <Button
                        isDisabled={!online}
                        accessibilityLabel={t("mobile.desk.payment.takeFor", { number: i.number })}
                        testID={`desk.payment.take.${i.id}`}
                        onPress={() => {
                          void Haptics.selectionAsync();
                          setPaying(i.id);
                        }}
                      >
                        <Button.Label className="font-body-semibold">
                          {t("mobile.desk.payment.take")}
                        </Button.Label>
                      </Button>
                      <DeskPayLink invoiceId={i.id} invoiceNumber={i.number} online={online} />
                    </View>
                  )
                ) : orders.isError && !orders.data ? (
                  <LoadFailed
                    query={orders}
                    online={online}
                    title={t("mobile.queryState.title.payments")}
                    testID={`desk.payment.ordersError.${i.id}`}
                  />
                ) : (
                  <Text className="font-body text-sm text-muted">
                    {orders.isPending
                      ? t("mobile.desk.payment.loading")
                      : t("mobile.desk.payment.noOrder")}
                  </Text>
                )}
              </StripeRow>
            );
          })}
        </View>
      )}
    </Section>
  );
}

function PayForm({
  order,
  invoiceNumber,
  due,
  online,
  onCancel,
  onPaid,
}: {
  order: AdminOrderRow;
  invoiceNumber: string;
  due: Money;
  online: boolean;
  onCancel: () => void;
  onPaid: (receipt: DeskReceiptData) => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const record = useRecordDeskPayment();
  const taskDone = useStaffTaskDone();
  // When this form opened: the event reports how long the payment took.
  const [openedAt] = useState(() => Date.now());
  const [method, setMethod] = useState<DeskPaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const ready = reference.trim().length >= 2;
  // Cash is rounded by the till (the server's rule), so before the payment is recorded the button
  // names no figure for cash: the amount due is not what will be taken. The receipt shows what the
  // server settled (`deskTaken`). A card payment is exact.
  const confirmLabel =
    method === "cash"
      ? t("mobile.desk.payment.confirmCash")
      : t("mobile.desk.payment.confirm", { amount: formatMoney(due) });

  // One attempt at a time: the biometric prompt is open before the mutation starts, so a second press
  // must not begin a second payment. `mutateAsync` (not callbacks) so the receipt and the toast still
  // happen if the invoice leaves the open list, and this form unmounts, while the payment settles.
  const inFlight = useRef(false);
  const submit = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const ok = await confirmWithBiometrics("payment", t("mobile.desk.payment.biometricPrompt"));
      if (!ok.ok) return;
      const typed = reference.trim();
      let recorded;
      try {
        recorded = await record.mutateAsync({ orderId: order.id, method, reference: typed });
      } catch (e) {
        toastFailure(toast, t("mobile.desk.payment.failed"), e);
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: t("mobile.desk.payment.recorded"),
        description: order.number,
      });
      // The receipt reads the server's own record only: with no recorded figure it says "confirming",
      // never the amount asked (`due`).
      taskDone("payment_recorded", openedAt);
      onPaid(buildDeskReceipt(recorded, { invoiceNumber, method, reference: typed }));
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <View className="gap-3" testID={`desk.payment.form.${order.id}`}>
      <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
        <ChoiceChip
          testID="desk.payment.method.cash"
          label={t("mobile.desk.payment.method.cash")}
          selected={method === "cash"}
          onPress={() => setMethod("cash")}
        />
        <ChoiceChip
          testID="desk.payment.method.card"
          label={t("mobile.desk.payment.method.card")}
          selected={method === "card_terminal"}
          onPress={() => setMethod("card_terminal")}
        />
      </View>
      <FormField
        label={t(
          method === "cash"
            ? "mobile.desk.payment.referenceCash"
            : "mobile.desk.payment.referenceCard",
        )}
        required
        testID="desk.payment.reference"
        value={reference}
        onChangeText={setReference}
        accessibilityLabel={t("mobile.desk.payment.referenceLabel")}
        inputClassName="font-body"
        inputProps={{
          autoCapitalize: "characters",
          autoCorrect: false,
          maxLength: 80,
          style: { minHeight: 48 },
        }}
      />
      {method === "cash" ? (
        <Text testID="desk.payment.cashRounding" className="px-1 font-body text-xs text-muted">
          {t("mobile.desk.payment.cashRounding")}
        </Text>
      ) : null}
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          variant="secondary"
          accessibilityLabel={t("common.cancel")}
          testID="desk.payment.cancel"
          onPress={onCancel}
        >
          <Button.Label className="font-body-semibold">{t("common.cancel")}</Button.Label>
        </Button>
        <Button
          className="flex-1"
          isDisabled={!ready || record.isPending || !online}
          accessibilityLabel={confirmLabel}
          testID="desk.payment.confirm"
          onPress={() => void submit()}
        >
          {record.isPending ? <ButtonSpinner /> : null}
          <Icon
            as={method === "cash" ? Banknote : CreditCard}
            size={16}
            color="accent-foreground"
          />
          <Button.Label className="font-body-semibold">{confirmLabel}</Button.Label>
        </Button>
      </View>
    </View>
  );
}

/** Start a product order (kit, water, a day's extras) for the payer: one of each tap, then create. */
function ProductOrder({ payerUserId, online }: { payerUserId: Id<"user">; online: boolean }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const products = useAdminProducts();
  const create = useCreateOrder();
  // One main action per view: while the payer has an open invoice, "Take payment" on it leads and
  // Create order is the flat secondary; with none, Create order is the main action. The same read as
  // the open invoices above (one cache entry, no extra request).
  const invoices = useAdminInvoices(undefined, payerUserId);
  const hasOpenInvoice = (invoices.data ?? []).some(
    (i) => OPEN.has(i.status) && i.amountDue.amountMinor > 0,
  );
  const [qty, setQty] = useState<Record<string, number>>({});
  const [variant, setVariant] = useState<Record<string, string>>({});
  const list = (products.data ?? []).filter((p) => p.active);
  const chosen = list.filter((p) => (qty[p.id] ?? 0) > 0);
  const needsVariant = chosen.some((p) => p.variants.length > 0 && !variant[p.id]);
  if (products.isError && !products.data)
    return (
      <Section title={t("mobile.desk.payment.productOrder")}>
        <LoadFailed
          query={products}
          online={online}
          title={t("mobile.queryState.error.title")}
          testID="desk.payment.productsError"
        />
      </Section>
    );
  if (!list.length) return null;

  const submit = () =>
    create.mutate(
      {
        payerUserId,
        submit: true,
        lines: chosen.map((p) => ({
          productId: p.id,
          quantity: qty[p.id]!,
          variant: p.variants.length ? (variant[p.id] ?? null) : null,
        })),
      },
      {
        onSuccess: (o) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: t("mobile.desk.payment.orderCreated"),
            description: o.number,
          });
          setQty({});
          setVariant({});
        },
        onError: (e) => {
          toastFailure(toast, t("mobile.desk.payment.orderFailed"), e);
        },
      },
    );

  return (
    <Section title={t("mobile.desk.payment.productOrder")}>
      <View className="gap-3">
        {list.map((p: Product) => (
          <StripeRow
            key={p.id}
            testID={`desk.payment.product.${p.id}`}
            stripe={false}
            title={p.name}
            subtitle={formatMoney(p.price)}
            trailing={
              <View className="flex-row items-center gap-3">
                {(qty[p.id] ?? 0) > 0 ? (
                  <Eyebrow className="text-foreground">{`×${qty[p.id]}`}</Eyebrow>
                ) : null}
                <Button
                  size="sm"
                  className="min-h-11 min-w-11"
                  variant="secondary"
                  accessibilityLabel={t("mobile.desk.payment.addProduct", { name: p.name })}
                  testID={`desk.payment.add.${p.id}`}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setQty((q) => ({ ...q, [p.id]: (q[p.id] ?? 0) + 1 }));
                  }}
                >
                  <Icon as={Plus} size={16} />
                </Button>
              </View>
            }
          >
            {p.variants.length && (qty[p.id] ?? 0) > 0 ? (
              <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
                {p.variants.map((v) => (
                  <ChoiceChip
                    key={v}
                    testID={`desk.payment.variant.${p.id}.${v}`}
                    label={v}
                    selected={variant[p.id] === v}
                    onPress={() => setVariant((m) => ({ ...m, [p.id]: v }))}
                  />
                ))}
              </View>
            ) : null}
          </StripeRow>
        ))}
      </View>
      <Button
        size="lg"
        variant={hasOpenInvoice ? "secondary" : "primary"}
        isDisabled={!chosen.length || needsVariant || create.isPending || !online}
        accessibilityLabel={t("mobile.desk.payment.createOrder")}
        testID="desk.payment.createOrder"
        onPress={submit}
      >
        {create.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {needsVariant
            ? t("mobile.desk.payment.pickVariant")
            : t("mobile.desk.payment.createOrder")}
        </Button.Label>
      </Button>
      {!online ? (
        <Text className="font-body text-sm text-muted" testID="desk.payment.createOrder.offline">
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </Section>
  );
}
