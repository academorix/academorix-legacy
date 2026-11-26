import type { AdminInvoiceRow, AdminOrderRow, DeskSavedCard, PayerOption } from "@academorix/api";
import {
  useAdminInvoices,
  useAdminOrders,
  useAdminPayers,
  useAdminProducts,
  useChargeDeskCardOnFile,
  useCreateInvoicePaymentLink,
  useCreateOrder,
  useDeskSavedCards,
  useFlag,
  useOpenTill,
  useOrder,
  useRecordDeskPayment,
  useTakeTillPayment,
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
import { useLocalSearchParams } from "expo-router";
import { Button, Description, Input, Label, Skeleton, TextField } from "heroui-native";
import { Banknote, CreditCard, DoorOpen, Plus, QrCode, Share2, Wallet } from "lucide-react-native";
import { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, ScrollView, Share, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { FilterChip } from "@/components/coach/filter-chip";
import { parseMinor } from "@/components/commerce/amount";
import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import {
  resolveDeskPayer,
  routeParam,
  type PayerChoice,
} from "@/components/front-desk/desk-payer-resolve";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { CheckField } from "@/components/ui/check-field";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Section } from "@/components/ui/section";
import { Eyebrow } from "@/components/ui/typography";
import { confirmWithBiometrics } from "@/lib/biometrics";
import { shortDate } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useSharedDesk } from "@/lib/shared-desk";
import { deskActionAllowed } from "@/lib/shared-desk-policy";
import { useToast } from "@/lib/toast";

/*
 * Take payment at the desk (spec 054 wave 2; console parity ACA-2442). Pick a payer, see their
 * open invoices, then settle one: cash (with the change worked out), a card-terminal reference, or
 * the payer's saved card ("Card on file", after they agree and the amount is confirmed), or show
 * the invoice's pay link as a QR for the payer to pay on their own phone. Cash and terminal go
 * through the cashier's open till (opened here with a float when there is none), which keeps the
 * receipt number; card on file uses the till when it is open. The server decides: it needs
 * `payments.record_desk`, and its message is shown as it is. A payment confirms with Face ID /
 * passcode first (when the member keeps payment re-auth on). Payments are never queued offline.
 */

/** A saved card the way a statement names it: "Visa •••• 4242". */
const cardName = (c: { brand: string; last4: string | null }) =>
  `${BRAND_LABELS[c.brand as PaymentMethodBrand] ?? c.brand}${c.last4 ? ` •••• ${c.last4}` : ""}`;

const METHOD_LABEL = {
  cash: "mobile.desk.payment.method.cash",
  card_terminal: "mobile.desk.payment.method.card",
  card_on_file: "mobile.desk.payment.method.cardOnFile",
} as const;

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
  // Off in staging / production until the desk payment flow is signed off (capability flag).
  const paymentsOn = useFlag("frontDesk.mobilePayments");
  const allowed = paymentsOn && payPerm && deskActionAllowed(policy, "payments");
  const [search, setSearch] = useState("");
  // The walk-in screen hands the payer over as route params. The id is checked against the server's own
  // payer list (a link cannot put a made-up name on the card): while that runs the screen says so, and when
  // the payer is not found it says that too, never a silent empty picker or a nameless card (M17).
  const [picked, setPicked] = useState<PayerChoice | null | undefined>(undefined);
  const routePayerId = routeParam(params.payerUserId);
  const routeName = routeParam(params.name);
  const payers = useAdminPayers(
    routePayerId && picked === undefined
      ? routeName
        ? { q: routeName, limit: 100 }
        : { limit: 500 }
      : { q: search.trim() || undefined, limit: 20 },
  );
  const resolved = resolveDeskPayer({
    routePayerId,
    picked,
    lookup: { data: payers.data, isError: payers.isError },
  });
  const payer = resolved.state === "selected" ? resolved.payer : null;
  if (!allowed)
    return (
      <Empty
        icon={DoorOpen}
        title={t("mobile.desk.payment.noAccessTitle")}
        description={t("mobile.desk.payment.noAccessDescription")}
      />
    );
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-background"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-4"
        keyboardShouldPersistTaps="handled"
      >
        {payer ? (
          <View className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-4">
            <View className="flex-1 gap-0.5">
              <Eyebrow>{t("mobile.desk.payment.payer")}</Eyebrow>
              <Text className="font-body-semibold text-lg text-foreground">
                {payer.name || t("mobile.desk.payment.payerSelected")}
              </Text>
            </View>
            <Button
              size="sm"
              variant="secondary"
              accessibilityLabel={t("mobile.desk.payment.changePayer")}
              testID="desk.payment.changePayer"
              onPress={() => setPicked(null)}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.desk.payment.changePayer")}
              </Button.Label>
            </Button>
          </View>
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
              <View
                accessibilityRole="alert"
                testID="desk.payment.payerNotice"
                className="rounded-md border border-warning bg-warning-soft p-4"
              >
                <Text className="font-body text-sm text-warning-soft-foreground">
                  {t(
                    resolved.reason === "not-listed"
                      ? "mobile.desk.payment.payerNotListed"
                      : "mobile.desk.payment.payerLookupFailed",
                  )}
                </Text>
              </View>
            ) : null}
            <PayerPicker
              search={search}
              onSearch={setSearch}
              rows={payers.data ?? []}
              loading={payers.isPending}
              onPick={(p) => setPicked({ id: p.userId, name: p.name })}
            />
          </>
        )}
        {payer ? (
          <>
            <TillStrip />
            <OpenInvoices payerUserId={payer.id} payerName={payer.name} />
            <ProductOrder payerUserId={payer.id} />
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function PayerPicker({
  search,
  onSearch,
  rows,
  loading,
  onPick,
}: {
  search: string;
  onSearch: (v: string) => void;
  rows: readonly PayerOption[];
  loading: boolean;
  onPick: (p: PayerOption) => void;
}) {
  const { t } = useI18n();
  return (
    <View className="gap-3">
      <TextField>
        <Label>{t("mobile.desk.payment.searchLabel")}</Label>
        <Input
          testID="desk.payment.search"
          value={search}
          onChangeText={onSearch}
          autoCorrect={false}
          placeholder={t("mobile.desk.payment.searchPlaceholder")}
          accessibilityLabel={t("mobile.desk.payment.searchLabel")}
          className="font-body text-lg"
          style={{ minHeight: 52 }}
        />
        <Description>{t("mobile.desk.payment.searchHint")}</Description>
      </TextField>
      {!loading && rows.length === 0 ? (
        <Empty compact icon={Banknote} title={t("mobile.desk.payment.noPayers")} />
      ) : (
        <View className="overflow-hidden rounded-md border border-border bg-surface">
          {rows.map((p, i) => (
            <View key={p.userId} className={i ? "border-t border-border" : ""}>
              <Button
                variant="ghost"
                className="min-h-14 justify-start"
                accessibilityLabel={t("mobile.desk.payment.pickPayer", { name: p.name })}
                testID={`desk.payment.payer.${p.userId}`}
                onPress={() => {
                  void Haptics.selectionAsync();
                  onPick(p);
                }}
              >
                <View className="flex-1 items-start">
                  <Text className="font-body-semibold text-base text-foreground">{p.name}</Text>
                  <Text className="font-body text-xs text-muted" numberOfLines={1}>
                    {p.children.map((c) => c.name).join(", ") || p.email}
                  </Text>
                </View>
              </Button>
            </View>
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
function TillStrip() {
  const { t } = useI18n();
  const { toast } = useToast();
  const state = useTillState();
  const open = useOpenTill();
  const [floatText, setFloatText] = useState("");
  const session = state.data?.session ?? null;
  const currency = state.data?.reviewThreshold.currency ?? "";
  if (state.isPending) return <Skeleton className="h-16 rounded-md" />;
  if (!state.data) return null;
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
      <View
        accessibilityRole="alert"
        className="rounded-md border border-warning bg-warning-soft p-4"
        testID="desk.payment.till.review"
      >
        <Text className="font-body text-sm text-warning-soft-foreground">
          {t("mobile.desk.payment.till.inReview")}
        </Text>
      </View>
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
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.desk.payment.till.openFailed"),
            description: e instanceof Error ? e.message : undefined,
          });
        },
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
      <TextField isInvalid={floatMinor == null}>
        <Label>{t("mobile.desk.payment.till.float", { currency })}</Label>
        <Input
          testID="desk.payment.till.float"
          value={floatText}
          onChangeText={setFloatText}
          keyboardType="decimal-pad"
          placeholder="0"
          accessibilityLabel={t("mobile.desk.payment.till.float", { currency })}
          className="font-body"
          style={{ minHeight: 48 }}
        />
      </TextField>
      <Button
        variant="secondary"
        isDisabled={floatMinor == null || open.isPending}
        accessibilityLabel={t("mobile.desk.payment.till.openAction")}
        testID="desk.payment.till.openAction"
        onPress={submit}
      >
        {open.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {t("mobile.desk.payment.till.openAction")}
        </Button.Label>
      </Button>
    </View>
  );
}

function OpenInvoices({ payerUserId, payerName }: { payerUserId: Id<"user">; payerName: string }) {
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
  return (
    <Section title={t("mobile.desk.payment.openInvoices")}>
      {invoices.isPending ? (
        <Text className="font-body text-sm text-muted">{t("mobile.desk.payment.loading")}</Text>
      ) : open.length === 0 ? (
        <Empty compact icon={Banknote} title={t("mobile.desk.payment.noOpen")} />
      ) : (
        <View className="gap-3" testID="desk.payment.invoices">
          {open.map((i) => {
            const order = orderOf(i);
            return (
              <View
                key={i.id}
                className="gap-3 rounded-md border border-border bg-surface p-4"
                testID={`desk.payment.invoice.${i.id}`}
              >
                <View className="flex-row items-start justify-between gap-3">
                  <View className="flex-1 gap-0.5">
                    <Text className="font-body-semibold text-base text-foreground">{i.number}</Text>
                    <Text className="font-body text-sm text-muted">{i.athleteName}</Text>
                  </View>
                  <Text className="font-body-bold text-lg text-foreground">
                    {formatMoney(i.amountDue)}
                  </Text>
                </View>
                <View className="flex-row flex-wrap gap-2">
                  <Pill
                    label={t(STATUS_LABEL[i.status as keyof typeof STATUS_LABEL])}
                    tone={i.status === "overdue" ? "danger" : "warning"}
                  />
                </View>
                {order ? (
                  paying === i.id ? (
                    <PayForm
                      order={order}
                      invoiceId={i.id}
                      due={i.amountDue}
                      payerName={payerName}
                      onDone={() => setPaying(null)}
                    />
                  ) : (
                    <Button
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
                  )
                ) : (
                  <Text className="font-body text-sm text-muted">
                    {orders.isPending
                      ? t("mobile.desk.payment.loading")
                      : t("mobile.desk.payment.noOrder")}
                  </Text>
                )}
              </View>
            );
          })}
        </View>
      )}
    </Section>
  );
}

function PayForm({
  order,
  invoiceId,
  due,
  payerName,
  onDone,
}: {
  order: AdminOrderRow;
  invoiceId: AdminInvoiceRow["id"];
  due: Money;
  payerName: string;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const record = useRecordDeskPayment();
  const viaTill = useTakeTillPayment();
  const chargeCard = useChargeDeskCardOnFile();
  const till = useTillState().data?.session;
  const onTill = till?.status === "open" && till.mine;
  // The server's cash figure (rounded to the branch's step) when this order can be read; else `due`.
  const full = useOrder(order.id as OrderId);
  const [method, setMethod] = useState<TillPaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const [tenderedText, setTenderedText] = useState("");
  const [cardId, setCardId] = useState<string | null>(null);
  const [consented, setConsented] = useState(false);
  const cards = useDeskSavedCards(method === "card_on_file" ? (order.id as OrderId) : null);
  const card = cards.data?.cards.find((c) => c.id === cardId && !c.blocked) ?? null;
  const collect = method === "cash" ? (full.data?.cashDue ?? due) : due;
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

  const done = (receipt: string | null, label: string) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast.show({
      variant: "success",
      label,
      description: `${receipt ? `${receipt} · ` : ""}${order.number}`,
    });
    onDone();
  };
  const failed = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    toast.show({
      variant: "danger",
      label: t("mobile.desk.payment.failed"),
      description: e instanceof Error ? e.message : undefined,
    });
  };

  const recordCashOrTerminal = async () => {
    const ok = await confirmWithBiometrics("payment", t("mobile.desk.payment.biometricPrompt"));
    if (!ok.ok) return;
    try {
      const input = { orderId: order.id as OrderId, method, reference: reference.trim() };
      // On the open till the payment gets its receipt number there; without one the server says so.
      const taken = onTill ? await viaTill.mutateAsync(input) : null;
      if (!onTill)
        await record.mutateAsync({ ...input, method: method as "cash" | "card_terminal" });
      done(taken?.receiptNumber ?? null, t("mobile.desk.payment.recorded"));
    } catch (e) {
      failed(e);
    }
  };

  const chargeSavedCard = async () => {
    if (!card) return;
    const ok = await confirmWithBiometrics(
      "payment",
      t("mobile.desk.payment.cardOnFile.biometric"),
    );
    if (!ok.ok) return;
    try {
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
          orderId: order.id as OrderId,
          paymentMethodId: card.id,
          payerConsented: true,
        });
      done(taken?.receiptNumber ?? null, t("mobile.desk.payment.cardOnFile.charged"));
    } catch (e) {
      failed(e);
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
        {(["cash", "card_terminal", "card_on_file"] as const).map((m) => (
          <FilterChip
            key={m}
            label={t(METHOD_LABEL[m])}
            selected={method === m}
            onPress={() => setMethod(m)}
          />
        ))}
      </View>
      {method === "card_on_file" ? (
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
        <TextField isRequired={!(onTill && method === "cash")}>
          <Label>
            {t(
              method === "cash"
                ? onTill
                  ? "mobile.desk.payment.referenceCashOptional"
                  : "mobile.desk.payment.referenceCash"
                : "mobile.desk.payment.referenceCard",
            )}
          </Label>
          <Input
            testID="desk.payment.reference"
            value={reference}
            onChangeText={setReference}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={64}
            accessibilityLabel={t("mobile.desk.payment.referenceLabel")}
            className="font-body"
            style={{ minHeight: 48 }}
          />
        </TextField>
      )}
      {method === "cash" ? (
        <View className="gap-2">
          {collect.amountMinor !== due.amountMinor ? (
            <Text className="font-body text-sm text-muted">
              {t("mobile.desk.payment.cashRounded", {
                amount: formatMoney(collect),
                due: formatMoney(due),
              })}
            </Text>
          ) : null}
          <TextField isInvalid={short || tenderedBad}>
            <Label>{t("mobile.desk.payment.tendered", { currency: due.currency })}</Label>
            <Input
              testID="desk.payment.tendered"
              value={tenderedText}
              onChangeText={setTenderedText}
              keyboardType="decimal-pad"
              accessibilityLabel={t("mobile.desk.payment.tendered", { currency: due.currency })}
              className="font-body"
              style={{ minHeight: 48 }}
            />
            {short ? (
              <Description>
                {t("mobile.desk.payment.tenderedShort", { amount: formatMoney(collect) })}
              </Description>
            ) : null}
          </TextField>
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
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          variant="secondary"
          accessibilityLabel={t("common.cancel")}
          testID="desk.payment.cancel"
          onPress={onDone}
        >
          <Button.Label className="font-body-semibold">{t("common.cancel")}</Button.Label>
        </Button>
        <Button
          className="flex-1"
          isDisabled={!ready || pending}
          accessibilityLabel={
            method === "card_on_file"
              ? t("mobile.desk.payment.cardOnFile.review", { amount: formatMoney(due) })
              : t("mobile.desk.payment.confirm", { amount: formatMoney(collect) })
          }
          testID="desk.payment.confirm"
          onPress={submit}
        >
          {pending ? <ButtonSpinner /> : null}
          <Icon
            as={method === "cash" ? Banknote : CreditCard}
            size={16}
            color="accent-foreground"
          />
          <Button.Label className="font-body-semibold">
            {method === "card_on_file"
              ? t("mobile.desk.payment.cardOnFile.review", { amount: formatMoney(due) })
              : t("mobile.desk.payment.confirm", { amount: formatMoney(collect) })}
          </Button.Label>
        </Button>
      </View>
      <PayLinkQr invoiceId={invoiceId} />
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
      <Text accessibilityRole="alert" className="font-body text-sm text-danger">
        {t("mobile.desk.payment.cardOnFile.loadFailed")}
      </Text>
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
              {t("mobile.desk.payment.cardOnFile.consent", {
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

/**
 * The invoice's hosted pay link as a QR: the payer scans it and pays by card on their own phone;
 * the provider's confirmation marks the invoice paid. Each press mints a new link (the older one
 * stops working); the address can be shared to the payer too.
 */
function PayLinkQr({ invoiceId }: { invoiceId: AdminInvoiceRow["id"] }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const mint = useCreateInvoicePaymentLink();
  const link = mint.data ?? null;
  const show = () =>
    mint.mutate(
      { invoiceId },
      {
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.desk.payment.payLink.failed"),
            description: e instanceof Error ? e.message : undefined,
          });
        },
      },
    );
  return (
    <View className="gap-3 border-t border-border pt-3" testID="desk.payment.payLink">
      <View className="gap-0.5">
        <Text className="font-body-semibold text-base text-foreground">
          {t("mobile.desk.payment.payLink.title")}
        </Text>
        <Text className="font-body text-sm text-muted">
          {t("mobile.desk.payment.payLink.intro")}
        </Text>
      </View>
      {link ? (
        <View className="items-center gap-2">
          <View
            accessible
            accessibilityLabel={t("mobile.desk.payment.payLink.qrA11y")}
            className="rounded-md bg-white p-4"
          >
            <QRCode value={link.url} size={184} color="#000000" backgroundColor="#FFFFFF" ecl="M" />
          </View>
          <Text className="font-body text-xs text-muted">
            {t("mobile.desk.payment.payLink.expires", {
              date: shortDate(link.expiresAt.slice(0, 10)),
            })}
          </Text>
          <Button
            size="sm"
            variant="ghost"
            accessibilityLabel={t("mobile.desk.payment.payLink.share")}
            testID="desk.payment.payLink.share"
            onPress={() => void Share.share({ message: link.url, url: link.url })}
          >
            <Icon as={Share2} size={16} />
            <Button.Label className="font-body-semibold">
              {t("mobile.desk.payment.payLink.share")}
            </Button.Label>
          </Button>
        </View>
      ) : null}
      <Button
        variant="secondary"
        isDisabled={mint.isPending}
        accessibilityLabel={
          link ? t("mobile.desk.payment.payLink.renew") : t("mobile.desk.payment.payLink.show")
        }
        testID="desk.payment.payLink.show"
        onPress={show}
      >
        {mint.isPending ? <ButtonSpinner /> : <Icon as={QrCode} size={16} />}
        <Button.Label className="font-body-semibold">
          {link ? t("mobile.desk.payment.payLink.renew") : t("mobile.desk.payment.payLink.show")}
        </Button.Label>
      </Button>
    </View>
  );
}

/** Start a product order (kit, water, a day's extras) for the payer: one of each tap, then create. */
function ProductOrder({ payerUserId }: { payerUserId: Id<"user"> }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const products = useAdminProducts();
  const create = useCreateOrder();
  const [qty, setQty] = useState<Record<string, number>>({});
  const [variant, setVariant] = useState<Record<string, string>>({});
  const list = (products.data ?? []).filter((p) => p.active);
  const chosen = list.filter((p) => (qty[p.id] ?? 0) > 0);
  const needsVariant = chosen.some((p) => p.variants.length > 0 && !variant[p.id]);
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
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.desk.payment.orderFailed"),
            description: e instanceof Error ? e.message : undefined,
          });
        },
      },
    );

  return (
    <Section title={t("mobile.desk.payment.productOrder")}>
      <View className="overflow-hidden rounded-md border border-border bg-surface">
        {list.map((p: Product, i) => (
          <View
            key={p.id}
            className={`gap-2 px-4 py-3 ${i ? "border-t border-border" : ""}`}
            testID={`desk.payment.product.${p.id}`}
          >
            <View className="flex-row items-center gap-3">
              <View className="flex-1 gap-0.5">
                <Text className="font-body-semibold text-base text-foreground">{p.name}</Text>
                <Text className="font-body text-sm text-muted">{formatMoney(p.price)}</Text>
              </View>
              {(qty[p.id] ?? 0) > 0 ? (
                <Text className="font-body-bold text-base text-foreground">×{qty[p.id]}</Text>
              ) : null}
              <Button
                size="sm"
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
            {p.variants.length && (qty[p.id] ?? 0) > 0 ? (
              <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
                {p.variants.map((v) => (
                  <FilterChip
                    key={v}
                    label={v}
                    selected={variant[p.id] === v}
                    onPress={() => setVariant((m) => ({ ...m, [p.id]: v }))}
                  />
                ))}
              </View>
            ) : null}
          </View>
        ))}
      </View>
      <Button
        size="lg"
        isDisabled={!chosen.length || needsVariant || create.isPending}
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
    </Section>
  );
}
