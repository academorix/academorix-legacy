import type { AdminInvoiceRow, AdminOrderRow, DeskSavedCard, PayerOption } from "@academorix/api";
import {
  useAdminInvoices,
  useAdminOrders,
  useAdminPayers,
  useAdminProducts,
  useChargeDeskCardOnFile,
  useCreateOrder,
  useDeskSavedCards,
  useFlag,
  useOpenTill,
  useOrder,
  useRecordDeskPayment,
  useTakeTillPayment,
  useTerminalStatus,
  useTillState,
} from "@academorix/api/react";
import {
  BRAND_LABELS,
  cashChangeMinor,
  formatMoney,
  type Id,
  type Money,
  type OrderId,
  type PaymentMethodBrand,
  type Product,
  type TillPaymentMethod,
} from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Skeleton } from "heroui-native";
import { Banknote, ChevronRight, CloudOff, CreditCard, Plus, Wallet } from "lucide-react-native";
import { useRef, useState } from "react";
import { Alert, Platform, Text, View } from "react-native";

import { parseMinor } from "@/src/components/commerce/amount";
import { ChoiceChip, ChoiceGroup } from "@/src/components/commerce/choice-chip";
import { toastFailure } from "@/src/components/commerce/feedback";
import { DeskPayLink } from "@/src/components/front-desk/desk-pay-link";
import { DeskReceipt, type DeskReceiptData } from "@/src/components/front-desk/desk-receipt";
import { DeskTapToPay } from "@/src/components/front-desk/desk-tap-to-pay";
import {
  resolveDeskPayer,
  routeParam,
  type PayerChoice,
} from "@/src/components/front-desk/desk-payer-resolve";
import { splitName } from "@/src/components/safety/labels";
import { BusyButton } from "@/src/components/ui/busy-button";
import { CheckField } from "@/src/components/ui/check-field";
import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { FormScreen } from "@/src/components/ui/form-screen";
import { PermissionGateState, usePermissionGate } from "@/src/components/ui/permission-gate";
import { gateWaits } from "@/src/components/ui/permission-gate-model";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { Pill } from "@/src/components/ui/pill";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { BigNum, Eyebrow } from "@/src/components/ui/typography";
import { confirmWithBiometrics } from "@/src/components/biometrics/biometrics";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { buildDeskReceipt, recordedAmount } from "@/src/functions/desk-receipt.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { useSharedDesk } from "@/src/components/shared-desk/shared-desk";
import { useStaffTaskDone } from "@/src/functions/staff-task.function";
import { useDeskPeripherals } from "@/src/hooks/use-desk-peripherals";
import { deskActionAllowed } from "@/src/functions/shared-desk-policy.function";
import { useToast } from "@/src/functions/toast.function";
import { FormField } from "@/src/components/ui/form-field";

/*
 * Take payment at the desk (spec 054 wave 2; console parity ACA-2442; board MobileStaffDesk frames 6
 * and 9). Pick a payer, see their open invoices, then settle one: cash (with the change worked out),
 * a card-terminal reference, or the payer's saved card ("Card on file", after they agree and the
 * amount is confirmed), or show the payer the invoice's pay link or QR, or start a product order for
 * them. Cash and terminal go through the cashier's open till (opened here with a float when there is
 * none), which keeps the receipt number; card on file uses the till when it is open. The server
 * decides: it needs `payments.record_desk`, and its message is shown as it is. A payment confirms
 * with Face ID / passcode first (when the member keeps payment re-auth on). Payments are never queued
 * offline. Money is integer minor units through `formatMoney`; no amount counts or animates. Pay by
 * Academorix shows once, at the foot of the screen.
 *
 * Tap to Pay (frames 6 to 9, ACA-2792 wave h5, `DeskTapToPay`) is offered only while the server says the
 * academy's card terminal is ready (`useTerminalStatus`: the Ops switch `peripherals.cardTerminal`, Stripe
 * Terminal offered in the academy's Stripe account country, an active account, a reader location); it
 * never shows in the UAE or Qatar today, where Stripe does not offer Terminal. The card stays inside
 * Stripe Terminal; the payment is started by the server and settles when the provider confirms.
 */

/** How the desk takes this payment: a till method, or Tap to Pay on this phone. */
type DeskMethod = TillPaymentMethod | "tap_to_pay";

/** A saved card the way a statement names it: "Visa •••• 4242". */
const cardName = (c: { brand: string; last4: string | null }) =>
  `${BRAND_LABELS[c.brand as PaymentMethodBrand] ?? c.brand}${c.last4 ? ` •••• ${c.last4}` : ""}`;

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
  // A permission read that failed is "can't reach", never "your role can't" (ACA-2933).
  const gate = usePermissionGate(payPerm);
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
  // Only the permission part waits; the flag and the desk policy are already known here.
  if (paymentsOn && deskActionAllowed(policy, "payments") && gateWaits(gate.view))
    return <PermissionGateState gate={gate} title={t("mobile.queryState.title.desk")} />;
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
          <TillStrip online={online} />
          <OpenInvoices payerUserId={payer.id} payerName={payer.name} online={online} />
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

/**
 * The cashier's till: open (cash and terminal payments land on it with a receipt number) or, when
 * there is none, opened here with the float counted into the drawer.
 */
function TillStrip({ online }: { online: boolean }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const state = useTillState();
  const open = useOpenTill();
  const [floatText, setFloatText] = useState("");
  const session = state.data?.session ?? null;
  const currency = state.data?.reviewThreshold.currency ?? "";
  if (state.isPending) return <Skeleton className="h-16 rounded-md" />;
  // A till that couldn't load says so, with Try again when it can help (board MobileStaffDesk error
  // frame). It never just vanishes: the cashier would read that as "no till" and open a second one.
  if (!state.data)
    return state.isError ? (
      <LoadFailed
        query={state}
        online={online}
        title={t("mobile.queryState.title.desk")}
        testID="desk.payment.till.error"
      />
    ) : null;
  if (session?.status === "open" && session.mine)
    return (
      <View
        className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-4"
        testID="desk.payment.till.open"
        accessible
        accessibilityLabel={t("mobile.desk.payment.till.openA11y", {
          count: session.totals.payments,
          cash: formatMoney(session.totals.expectedCash),
        })}
      >
        <Icon as={Wallet} size={20} />
        <View className="flex-1 gap-0.5">
          <Text className="font-body-semibold text-base text-foreground">
            {t("mobile.desk.payment.till.open")}
          </Text>
          <Text className="font-body text-sm text-muted">
            {t("mobile.desk.payment.till.summary", {
              count: session.totals.payments,
              cash: formatMoney(session.totals.expectedCash),
            })}
          </Text>
        </View>
        <Pill label={t("mobile.desk.payment.till.openPill")} tone="success" />
      </View>
    );
  if (session?.status === "pending_review" && session.mine)
    return (
      <Notice tone="warning" role="alert" testID="desk.payment.till.review">
        {t("mobile.desk.payment.till.inReview")}
      </Notice>
    );
  if (!state.data.can.run) return null;
  const floatMinor = floatText.trim() === "" ? 0 : parseMinor(floatText, currency);
  const submit = () => {
    if (floatMinor == null) return;
    open.mutate(
      { floatMinor },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({ variant: "success", label: t("mobile.desk.payment.till.opened") });
          setFloatText("");
        },
        onError: (e) => toastFailure(toast, t("mobile.desk.payment.till.openFailed"), e),
      },
    );
  };
  return (
    <View
      className="gap-3 rounded-md border border-border bg-surface p-4"
      testID="desk.payment.till.closed"
    >
      <View className="gap-0.5">
        <Text className="font-body-semibold text-base text-foreground">
          {t("mobile.desk.payment.till.closedTitle")}
        </Text>
        <Text className="font-body text-sm text-muted">
          {t("mobile.desk.payment.till.closedHint")}
        </Text>
      </View>
      <FormField
        label={t("mobile.desk.payment.till.float", { currency })}
        invalid={floatMinor == null}
        testID="desk.payment.till.float"
        value={floatText}
        onChangeText={setFloatText}
        placeholder="0"
        accessibilityLabel={t("mobile.desk.payment.till.float", { currency })}
        inputClassName="font-body"
        inputProps={{ keyboardType: "decimal-pad", style: { minHeight: 48 } }}
      />
      <BusyButton
        busy={open.isPending}
        variant="secondary"
        isDisabled={floatMinor == null || open.isPending || !online}
        accessibilityLabel={t("mobile.desk.payment.till.openAction")}
        testID="desk.payment.till.openAction"
        onPress={submit}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.desk.payment.till.openAction")}
        </Button.Label>
      </BusyButton>
    </View>
  );
}

function OpenInvoices({
  payerUserId,
  payerName,
  online,
}: {
  payerUserId: Id<"user">;
  payerName: string;
  online: boolean;
}) {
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
                      payerName={payerName}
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

const METHOD_CHIPS = [
  {
    method: "cash",
    labelKey: "mobile.desk.payment.method.cash",
    testID: "desk.payment.method.cash",
  },
  {
    method: "card_terminal",
    labelKey: "mobile.desk.payment.method.card",
    testID: "desk.payment.method.card",
  },
  {
    method: "card_on_file",
    labelKey: "mobile.desk.payment.method.cardOnFile",
    testID: "desk.payment.method.cardOnFile",
  },
] as const;

function PayForm({
  order,
  invoiceNumber,
  due,
  payerName,
  online,
  onCancel,
  onPaid,
}: {
  order: AdminOrderRow;
  invoiceNumber: string;
  due: Money;
  payerName: string;
  online: boolean;
  onCancel: () => void;
  onPaid: (receipt: DeskReceiptData) => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const record = useRecordDeskPayment();
  const viaTill = useTakeTillPayment();
  const chargeCard = useChargeDeskCardOnFile();
  const taskDone = useStaffTaskDone();
  const till = useTillState().data?.session;
  const onTill = till?.status === "open" && till.mine;
  // When this form opened: the event reports how long the payment took.
  const [openedAt] = useState(() => Date.now());
  // The server's cash figure (rounded to the branch's step) when this order can be read.
  const full = useOrder(order.id as OrderId);
  const serverCash = full.data?.cashDue ?? null;
  const [method, setMethod] = useState<DeskMethod>("cash");
  // Tap to Pay: only on the server's word that the academy's card terminal is ready (never recomputed here).
  const cardTerminalOn = useFlag("peripherals.cardTerminal");
  const terminal = useTerminalStatus(cardTerminalOn === true);
  const tapReady = terminal.data?.ready === true;
  const peripherals = useDeskPeripherals();
  const [reference, setReference] = useState("");
  const [tenderedText, setTenderedText] = useState("");
  const [cardId, setCardId] = useState<string | null>(null);
  const [consented, setConsented] = useState(false);
  const cards = useDeskSavedCards(method === "card_on_file" ? (order.id as OrderId) : null);
  const card = cards.data?.cards.find((c) => c.id === cardId && !c.blocked) ?? null;
  const collect = method === "cash" ? (serverCash ?? due) : due;
  const tendered = tenderedText.trim() ? parseMinor(tenderedText, due.currency) : null;
  const change =
    method === "cash" && tendered != null ? cashChangeMinor(collect.amountMinor, tendered) : null;
  const short = method === "cash" && tendered != null && change == null;
  const tenderedBad = tenderedText.trim() !== "" && tendered == null;
  const pending = record.isPending || viaTill.isPending || chargeCard.isPending;
  const ready =
    method === "card_on_file"
      ? !!card && consented && !cards.data?.blocker
      : method === "cash"
        ? (onTill || reference.trim().length >= 2) && !short && !tenderedBad
        : reference.trim().length >= 4;
  // Cash is rounded by the till (the server's rule): the button names a cash figure only once the
  // server's own rounded figure is known, never the amount due in its place. A card payment is exact.
  const confirmLabel =
    method === "card_on_file"
      ? t("mobile.desk.payment.cardOnFile.review", { amount: formatMoney(due) })
      : method === "cash" && !serverCash
        ? t("mobile.desk.payment.confirmCash")
        : t("mobile.desk.payment.confirm", { amount: formatMoney(collect) });

  // One attempt at a time: the biometric prompt is open before the mutation starts, so a second press
  // must not begin a second payment. `mutateAsync` (not callbacks) so the receipt and the toast still
  // happen if the invoice leaves the open list, and this form unmounts, while the payment settles.
  const inFlight = useRef(false);

  const recordCashOrTerminal = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const ok = await confirmWithBiometrics("payment", t("mobile.desk.payment.biometricPrompt"));
      if (!ok.ok) return;
      const typed = reference.trim();
      const deskMethod = method as "cash" | "card_terminal";
      let receipt: DeskReceiptData;
      let receiptNumber: string | null = null;
      try {
        if (onTill) {
          // On the open till the payment gets its receipt number there.
          const taken = await viaTill.mutateAsync({
            orderId: order.id as OrderId,
            method: deskMethod,
            reference: typed,
          });
          receiptNumber = taken.receiptNumber;
          // The receipt reads the till's own movement: its amount (rounding included) and the
          // reference it stored; never the amount asked (`due`).
          receipt = {
            orderNumber: taken.orderNumber ?? order.number,
            invoiceNumber,
            amount: recordedAmount({ deskTaken: taken.amount }),
            method: deskMethod,
            reference: taken.reference ?? typed,
            paidOn: null,
          };
        } else {
          // Without an open till the server refuses and says so.
          const recorded = await record.mutateAsync({
            orderId: order.id,
            method: deskMethod,
            reference: typed,
          });
          receipt = buildDeskReceipt(recorded, {
            invoiceNumber,
            method: deskMethod,
            reference: typed,
          });
        }
      } catch (e) {
        toastFailure(toast, t("mobile.desk.payment.failed"), e);
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: t("mobile.desk.payment.recorded"),
        description: `${receiptNumber ? `${receiptNumber} · ` : ""}${order.number}`,
      });
      taskDone("payment_recorded", openedAt);
      onPaid(receipt);
    } finally {
      inFlight.current = false;
    }
  };

  const chargeSavedCard = async () => {
    if (!card || inFlight.current) return;
    inFlight.current = true;
    try {
      const ok = await confirmWithBiometrics(
        "payment",
        t("mobile.desk.payment.cardOnFile.biometric"),
      );
      if (!ok.ok) return;
      let receiptNumber: string | null = null;
      try {
        if (onTill) {
          const taken = await viaTill.mutateAsync({
            orderId: order.id,
            method: "card_on_file",
            reference: "",
            paymentMethodId: card.id,
            payerConsented: true,
          });
          receiptNumber = taken.receiptNumber;
        } else {
          await chargeCard.mutateAsync({
            orderId: order.id as OrderId,
            paymentMethodId: card.id,
            payerConsented: true,
          });
        }
      } catch (e) {
        toastFailure(toast, t("mobile.desk.payment.failed"), e);
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: t("mobile.desk.payment.cardOnFile.charged"),
        description: `${receiptNumber ? `${receiptNumber} · ` : ""}${order.number}`,
      });
      taskDone("payment_recorded", openedAt);
      onCancel();
    } finally {
      inFlight.current = false;
    }
  };

  const submit = () => {
    if (method !== "card_on_file") return void recordCashOrTerminal();
    if (!card) return;
    // Money: a native confirmation naming the amount, the card and the payer before anything moves.
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      t("mobile.desk.payment.cardOnFile.confirmTitle", {
        amount: formatMoney(due),
        card: cardName(card),
      }),
      t("mobile.desk.payment.cardOnFile.confirmBody", {
        amount: formatMoney(due),
        card: cardName(card),
        payer: payerName,
      }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("mobile.desk.payment.cardOnFile.charge", { amount: formatMoney(due) }),
          onPress: () => void chargeSavedCard(),
        },
      ],
    );
  };

  return (
    <View className="gap-3" testID={`desk.payment.form.${order.id}`}>
      <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
        {tapReady ? (
          <ChoiceChip
            testID="desk.payment.method.tapToPay"
            label={t(
              Platform.OS === "ios"
                ? "mobile.desk.tapToPay.titleIphone"
                : "mobile.desk.tapToPay.title",
            )}
            selected={method === "tap_to_pay"}
            onPress={() => setMethod("tap_to_pay")}
          />
        ) : null}
        {METHOD_CHIPS.map((c) => (
          <ChoiceChip
            key={c.method}
            testID={c.testID}
            label={t(c.labelKey)}
            selected={method === c.method}
            onPress={() => setMethod(c.method)}
          />
        ))}
      </View>
      {method === "tap_to_pay" ? (
        <DeskTapToPay
          peripherals={peripherals}
          order={{ id: order.id, number: order.number }}
          invoiceNumber={invoiceNumber}
          due={due}
          online={online}
          onCancel={onCancel}
          onCash={() => setMethod("cash")}
          onPaid={onPaid}
          onTaskDone={() => taskDone("payment_recorded", openedAt)}
        />
      ) : null}
      {method === "tap_to_pay" ? null : method === "card_on_file" ? (
        <CardOnFilePicker
          cards={cards}
          cardId={cardId}
          consented={consented}
          due={due}
          payerName={payerName}
          onCard={setCardId}
          onConsent={setConsented}
        />
      ) : (
        <FormField
          label={t(
            method === "cash"
              ? onTill
                ? "mobile.desk.payment.referenceCashOptional"
                : "mobile.desk.payment.referenceCash"
              : "mobile.desk.payment.referenceCard",
          )}
          required={!(onTill && method === "cash")}
          testID="desk.payment.reference"
          value={reference}
          onChangeText={setReference}
          accessibilityLabel={t("mobile.desk.payment.referenceLabel")}
          inputClassName="font-body"
          inputProps={{
            autoCapitalize: "characters",
            autoCorrect: false,
            maxLength: 64,
            style: { minHeight: 48 },
          }}
        />
      )}
      {method === "cash" ? (
        <View className="gap-2">
          {serverCash && serverCash.amountMinor !== due.amountMinor ? (
            <Text className="px-1 font-body text-sm text-muted">
              {t("mobile.desk.payment.cashRounded", {
                amount: formatMoney(serverCash),
                due: formatMoney(due),
              })}
            </Text>
          ) : !serverCash ? (
            <Text testID="desk.payment.cashRounding" className="px-1 font-body text-xs text-muted">
              {t("mobile.desk.payment.cashRounding")}
            </Text>
          ) : null}
          <FormField
            label={t("mobile.desk.payment.tendered", { currency: due.currency })}
            invalid={short || tenderedBad}
            error={
              short
                ? t("mobile.desk.payment.tenderedShort", { amount: formatMoney(collect) })
                : null
            }
            testID="desk.payment.tendered"
            value={tenderedText}
            onChangeText={setTenderedText}
            accessibilityLabel={t("mobile.desk.payment.tendered", { currency: due.currency })}
            inputClassName="font-body"
            inputProps={{ keyboardType: "decimal-pad", style: { minHeight: 48 } }}
          />
          {change != null ? (
            <Text
              accessibilityLiveRegion="polite"
              className="font-body-bold text-lg text-foreground"
              testID="desk.payment.change"
            >
              {t("mobile.desk.payment.change", {
                amount: formatMoney({ amountMinor: change, currency: due.currency }),
              })}
            </Text>
          ) : null}
        </View>
      ) : null}
      {method === "tap_to_pay" ? null : (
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
          <BusyButton
            busy={pending}
            className="flex-1"
            isDisabled={!ready || pending || !online}
            accessibilityLabel={confirmLabel}
            testID="desk.payment.confirm"
            onPress={submit}
          >
            <Icon
              as={method === "cash" ? Banknote : CreditCard}
              size={16}
              color="accent-foreground"
            />
            <Button.Label className="font-body-semibold">{confirmLabel}</Button.Label>
          </BusyButton>
        </View>
      )}
    </View>
  );
}

/** The payer's saved cards (brand + last 4 only) and the consent they give at the desk. */
function CardOnFilePicker({
  cards,
  cardId,
  consented,
  due,
  payerName,
  onCard,
  onConsent,
}: {
  cards: ReturnType<typeof useDeskSavedCards>;
  cardId: string | null;
  consented: boolean;
  due: Money;
  payerName: string;
  onCard: (id: string) => void;
  onConsent: (v: boolean) => void;
}) {
  const { t } = useI18n();
  const tn = useTn();
  const list = cards.data?.cards ?? [];
  const blockedKey = (b: NonNullable<DeskSavedCard["blocked"]>) =>
    b === "expired"
      ? "mobile.desk.payment.cardOnFile.blocked.expired"
      : b === "saved_elsewhere"
        ? "mobile.desk.payment.cardOnFile.blocked.savedElsewhere"
        : "mobile.desk.payment.cardOnFile.blocked.off";
  if (cards.isPending) return <Skeleton className="h-20 rounded-md" />;
  if (cards.isError)
    return (
      <View className="gap-2" testID="desk.payment.cards.error">
        <Text accessibilityRole="alert" className="font-body text-sm text-danger">
          {t("mobile.desk.payment.cardOnFile.loadFailed")}
        </Text>
        <View className="flex-row">
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11"
            testID="desk.payment.cards.retry"
            accessibilityLabel={t("mobile.queryState.retry")}
            onPress={() => void cards.refetch()}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.queryState.retry")}
            </Button.Label>
          </Button>
        </View>
      </View>
    );
  return (
    <View className="gap-3" testID="desk.payment.cards">
      {cards.data?.blocker ? (
        <Text accessibilityRole="alert" className="font-body text-sm text-warning">
          {cards.data.blocker}
        </Text>
      ) : null}
      {list.length === 0 ? (
        <Text className="font-body text-sm text-muted">
          {t("mobile.desk.payment.cardOnFile.none", { payer: payerName })}
        </Text>
      ) : (
        <>
          <ChoiceGroup label={t("mobile.desk.payment.cardOnFile.pick")}>
            {list.map((c) => (
              <ChoiceChip
                key={c.id}
                testID={`desk.payment.card.${c.id}`}
                label={`${cardName(c)}${
                  c.expMonth && c.expYear
                    ? ` · ${String(c.expMonth).padStart(2, "0")}/${String(c.expYear).slice(-2)}`
                    : ""
                }`}
                selected={cardId === c.id}
                disabled={!!c.blocked || !!cards.data?.blocker}
                onPress={() => onCard(c.id)}
              />
            ))}
          </ChoiceGroup>
          {list
            .filter((c) => c.blocked)
            .map((c) => (
              <Text key={c.id} className="font-body text-xs text-muted">
                {`${cardName(c)}: ${t(blockedKey(c.blocked!))}`}
              </Text>
            ))}
          <CheckField
            checked={consented}
            onCheckedChange={onConsent}
            accessibilityLabel={t("mobile.desk.payment.cardOnFile.consent", {
              payer: payerName,
              amount: formatMoney(due),
            })}
            className="flex-row items-center gap-3 py-1"
          >
            <Text className="flex-1 font-body text-sm text-foreground">
              {tn("mobile.desk.payment.cardOnFile.consent", {
                payer: payerName,
                amount: formatMoney(due),
              })}
            </Text>
          </CheckField>
        </>
      )}
      <Text className="font-body text-xs text-muted">
        {t("mobile.desk.payment.cardOnFile.intro")}
      </Text>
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
      <BusyButton
        busy={create.isPending}
        size="lg"
        variant={hasOpenInvoice ? "secondary" : "primary"}
        isDisabled={!chosen.length || needsVariant || create.isPending || !online}
        accessibilityLabel={t("mobile.desk.payment.createOrder")}
        testID="desk.payment.createOrder"
        onPress={submit}
      >
        <Button.Label className="font-body-semibold">
          {needsVariant
            ? t("mobile.desk.payment.pickVariant")
            : t("mobile.desk.payment.createOrder")}
        </Button.Label>
      </BusyButton>
      {!online ? (
        <Text className="font-body text-sm text-muted" testID="desk.payment.createOrder.offline">
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </Section>
  );
}
