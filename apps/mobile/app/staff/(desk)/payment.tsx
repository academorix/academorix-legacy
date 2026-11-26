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
import { useLocalSearchParams } from "expo-router";
import { Button, Description, Input, Label, Skeleton, TextField } from "heroui-native";
import { Banknote, CreditCard, DoorOpen, Plus } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import {
  resolveDeskPayer,
  routeParam,
  type PayerChoice,
} from "@/components/front-desk/desk-payer-resolve";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Section } from "@/components/ui/section";
import { Eyebrow } from "@/components/ui/typography";
import { confirmWithBiometrics } from "@/lib/biometrics";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useSharedDesk } from "@/lib/shared-desk";
import { deskActionAllowed } from "@/lib/shared-desk-policy";
import { useToast } from "@/lib/toast";

/*
 * Take payment at the desk (spec 054 wave 2). Pick a payer, see their open invoices, then record
 * a cash or card-terminal reference payment against the invoice's order, or start a product order
 * for them. The server decides: it needs `payments.record_desk` and the cashier's open till, and
 * its message is shown as it is. A payment confirms with Face ID / passcode first (when the
 * member keeps payment re-auth on). Payments are never queued offline.
 */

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
            <OpenInvoices payerUserId={payer.id} />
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

function OpenInvoices({ payerUserId }: { payerUserId: Id<"user"> }) {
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
                    <PayForm order={order} due={i.amountDue} onDone={() => setPaying(null)} />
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

function PayForm({ order, due, onDone }: { order: AdminOrderRow; due: Money; onDone: () => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const record = useRecordDeskPayment();
  const [method, setMethod] = useState<DeskPaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const ready = reference.trim().length >= 2;

  const submit = async () => {
    const ok = await confirmWithBiometrics("payment", t("mobile.desk.payment.biometricPrompt"));
    if (!ok.ok) return;
    record.mutate(
      { orderId: order.id, method, reference: reference.trim() },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: t("mobile.desk.payment.recorded"),
            description: order.number,
          });
          onDone();
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.desk.payment.failed"),
            description: e instanceof Error ? e.message : undefined,
          });
        },
      },
    );
  };

  return (
    <View className="gap-3" testID={`desk.payment.form.${order.id}`}>
      <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
        <FilterChip
          label={t("mobile.desk.payment.method.cash")}
          selected={method === "cash"}
          onPress={() => setMethod("cash")}
        />
        <FilterChip
          label={t("mobile.desk.payment.method.card")}
          selected={method === "card_terminal"}
          onPress={() => setMethod("card_terminal")}
        />
      </View>
      <TextField isRequired>
        <Label>
          {t(
            method === "cash"
              ? "mobile.desk.payment.referenceCash"
              : "mobile.desk.payment.referenceCard",
          )}
        </Label>
        <Input
          testID="desk.payment.reference"
          value={reference}
          onChangeText={setReference}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={80}
          accessibilityLabel={t("mobile.desk.payment.referenceLabel")}
          className="font-body"
          style={{ minHeight: 48 }}
        />
      </TextField>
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
          isDisabled={!ready || record.isPending}
          accessibilityLabel={t("mobile.desk.payment.confirm", { amount: formatMoney(due) })}
          testID="desk.payment.confirm"
          onPress={() => void submit()}
        >
          {record.isPending ? <ButtonSpinner /> : null}
          <Icon
            as={method === "cash" ? Banknote : CreditCard}
            size={16}
            color="accent-foreground"
          />
          <Button.Label className="font-body-semibold">
            {t("mobile.desk.payment.confirm", { amount: formatMoney(due) })}
          </Button.Label>
        </Button>
      </View>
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
