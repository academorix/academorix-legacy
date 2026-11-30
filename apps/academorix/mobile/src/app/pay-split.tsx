import {
  useFlag,
  useLoadedMemberConfig,
  usePaymentQuote,
  usePayWithSplit,
} from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  addMoney,
  describeMethod,
  formatMoney,
  money,
  type Money,
  toIsoDate,
  type Id,
  type OrderId,
} from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Radio } from "heroui-native";
import { Clock } from "lucide-react-native";
import { RadioButtonGroup } from "heroui-native-pro";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, I18nManager, ScrollView, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { halfOf, minorToInput, parseMinor } from "@/src/components/commerce/amount";
import { outcomeOfError } from "@/src/components/shop/checkout-attempt";
import { cardToday, usableMethods } from "@/src/components/commerce/card-expiry-model";
import {
  CONFIRM_POLL_MAX,
  CONFIRM_POLL_MS,
  receiptStatus,
  type ReceiptStatus,
} from "@/src/components/commerce/receipt-status-model";
import { ChoiceChip } from "@/src/components/commerce/choice-chip";
import { serviceCode, toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import {
  afterOutcome,
  attemptFor,
  FIRST_ATTEMPT,
  type PayAttempt,
  type PayOutcome,
} from "@/src/functions/pay-attempt.function";
import { newIdempotencyKey } from "@academorix/api";
import { HoldToPayButton } from "@/src/components/commerce/hold-to-pay-button";
import { canHoldToPay, canSlideToPay } from "@/src/components/commerce/slide-to-pay";
import { SlideToPayButton, useScreenReader } from "@/src/components/commerce/slide-to-pay-button";
import { PaymentMethodRow } from "@/src/components/family/payment-method-row";
import { PayLinkButton } from "@/src/components/commerce/pay-link-button";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Illustration } from "@/src/components/brand/illustration";
import { Icon } from "@/src/components/ui/icon";
import { FormScreen } from "@/src/components/ui/form-screen";
import { Empty } from "@/src/components/ui/empty";
import { QueryPending } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { DisplayNum, Eyebrow } from "@/src/components/ui/typography";
import { KeyValue } from "@/src/components/commerce/rows";
import { Callout } from "@/src/components/safety/callout";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { shortDate } from "@/src/functions/format.function";
import { confirmWithBiometrics } from "@/src/components/biometrics/biometrics";
import { finishCardAction, payWithSheet } from "@/src/functions/stripe.function";
import { useCardPayments } from "@/src/components/stripe-provider/stripe-provider";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { FormField } from "@/src/components/ui/form-field";

const NEW_CARD = "__new";

/** What the receipt shows once the payment went through: integer money from the server's answer. */
interface Receipt {
  total: Money;
  fromWallet: Money;
  byCard: Money;
  walletBalance: Money;
  number: string;
  method: string | null;
  on: string;
}

/**
 * Pay an order or invoice with wallet credit first and the rest on a saved card (payer only;
 * the server re-checks). The wallet amount is integer minor units in state — quick picks or a
 * typed amount parsed with integer math. A native formSheet route.
 */
export default function PaySplit() {
  const { t } = useI18n();
  const { state: cardPayments, key: publishableKey, wallet, academyTakesCards } = useCardPayments();
  // Until the academy's Payment Config has loaded, "not set up" only means "not known yet": the
  // sheet says it is checking, never "pay the academy directly" (ACA-676).
  const cardsUnknown = useLoadedMemberConfig() === undefined && cardPayments !== "ready";
  const params = useLocalSearchParams<{ orderId?: string; invoiceId?: string }>();
  const target = params.orderId
    ? { orderId: params.orderId as OrderId }
    : params.invoiceId
      ? { invoiceId: params.invoiceId as Id<"invoice"> }
      : null;
  const quote = usePaymentQuote(target);
  const pay = usePayWithSplit();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [sheetBusy, setSheetBusy] = useState(false);
  // One request key per attempt, tied to its body (`src/functions/pay-attempt.function.ts`): kept only to repeat the
  // same request after `payment_unconfirmed` or a cancel, new after any final answer or change.
  const [attempt, setAttempt] = useState<PayAttempt>(FIRST_ATTEMPT);
  const [unconfirmedKey, setUnconfirmedKey] = useState<string | null>(null);
  // The provider did not answer: the first charge may still be open, so the choice is frozen
  // until the person repeats the same request (or leaves).
  const unconfirmed = attempt.reusable && unconfirmedKey === attempt.key;
  // The last final answer that was not a payment: shown on the sheet as well as the toast.
  const [lastFailure, setLastFailure] = useState<"failed" | "declined" | "cancelled" | null>(null);
  // Set once paid: the sheet turns into the receipt and "Done" closes it.
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [walletMinor, setWalletMinor] = useState<number | null>(null);
  const [walletText, setWalletText] = useState("");
  const [methodId, setMethodId] = useState("");
  const slideFlag = useFlag("earlyAccess");
  const screenReader = useScreenReader();
  const online = useIsOnline();
  const reduceMotion = useReducedMotion();

  const qd = quote.data;
  // The day the sheet opened: the date cards are checked against and the receipt is dated.
  const [today] = useState(() => cardToday(new Date()));
  // The saved cards still in date, and how many the filter left out, so the list never looks shorter without a reason.
  const { methods, expiredHidden } = usableMethods(qd?.methods, today);

  // Default: use as much credit as possible; the default card for the rest. Set once, while
  // rendering, the moment the quote arrives and only while the person has not chosen (state is
  // still empty): the guarded "adjust state during render" pattern, not an effect.
  if (qd && walletMinor === null) {
    setWalletMinor(qd.maxFromWallet.amountMinor);
    setWalletText(minorToInput(qd.maxFromWallet.amountMinor, qd.amountDue.currency));
  }
  // After a refresh the credit that may be used can be smaller (a declined card payment keeps the credit
  // it already applied to the invoice): the sheet never keeps more credit than the server now allows.
  // Only when the allowed amount changed, so a too-large amount typed by hand still shows its own error.
  const [maxSeen, setMaxSeen] = useState<number | null>(null);
  if (qd && walletMinor !== null && maxSeen !== qd.maxFromWallet.amountMinor) {
    const nowMax = qd.maxFromWallet.amountMinor;
    setMaxSeen(nowMax);
    if (maxSeen !== null && nowMax < maxSeen) {
      setWalletMinor(Math.min(walletMinor, nowMax));
      const typedNow = parseMinor(walletText, qd.amountDue.currency);
      if (typedNow === null || typedNow > nowMax)
        setWalletText(minorToInput(nowMax, qd.amountDue.currency));
    }
  }
  if (qd && !methodId && methods.length) {
    const def = methods.find((m) => m.id === qd.defaultMethodId) ?? methods[0]!;
    setMethodId(def.id);
  }

  // The card part settles by the provider's webhook: the receipt says "Paid" only when the refreshed
  // invoice reads nothing due, and refreshes the money reads meanwhile (two minutes at most).
  const [pollsExhausted, setPollsExhausted] = useState(false);
  const status = receipt
    ? receiptStatus(
        receipt.byCard.amountMinor,
        quote.data?.amountDue.amountMinor ?? null,
        pollsExhausted,
      )
    : "paid";
  // The webhook settles asynchronously: the money reads are refreshed after every attempt (and
  // while the receipt confirms). One place, so the query keys are written once.
  const refresh = useCallback(
    () =>
      Promise.all(
        ["commerce", "invoices", "invoice", "family", "notifications"].map((k) =>
          qc.invalidateQueries({ queryKey: [k] }),
        ),
      ),
    [qc],
  );
  useEffect(() => {
    if (!receipt || status !== "confirming") return;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      void refresh();
      if (tries >= CONFIRM_POLL_MAX) {
        clearInterval(timer);
        // Only after the last refresh answered, so the receipt never flashes "not confirmed" while
        // that read is still in flight.
        void refresh().then(() => setPollsExhausted(true));
      }
    }, CONFIRM_POLL_MS);
    return () => clearInterval(timer);
  }, [receipt, status, refresh]);

  // The receipt outlives any cache reset: it is local state, shown before the pending checks.
  if (receipt)
    return <PaidReceipt receipt={receipt} status={status} onDone={() => router.back()} />;
  if (!target)
    return (
      <Empty
        testID="state.notFound"
        illustration="payment"
        title={t("mobile.queryState.notFound.title")}
        description={t("mobile.queryState.notFound.description")}
        actionLabel={t("mobile.queryState.back")}
        actionTestID="state.back"
        onAction={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      />
    );
  if (!qd || walletMinor === null)
    return <QueryPending query={quote} rows={3} title={t("mobile.queryState.title.payment")} />;

  const currency = qd.amountDue.currency;
  const max = qd.maxFromWallet.amountMinor;
  const due = qd.amountDue.amountMinor;
  const typed = parseMinor(walletText, currency);
  const inputProblem =
    typed === null
      ? t("mobile.pay.split.enterAmount")
      : typed > max
        ? t("mobile.pay.split.upTo", { amount: formatMoney(qd.maxFromWallet) })
        : null;
  const fromWallet = inputProblem ? walletMinor : (typed ?? 0);
  const onCard = due - fromWallet;
  const method = methods.find((m) => m.id === methodId) ?? null;
  const needsCard = onCard > 0;
  // Stripe ready: a card can always be entered in the sheet (no saved card needed). Not set up
  // (a live backend without a Stripe test key): the card part can't be paid at all.
  const sheet = cardPayments === "ready" && (!method || methodId === NEW_CARD);
  const cardOff = !cardsUnknown && cardPayments === "not_set_up" && needsCard;
  const blocked =
    !!inputProblem || (needsCard && !method && cardPayments !== "ready") || cardOff || due <= 0;

  const pick = (minor: number) => {
    setWalletMinor(minor);
    setWalletText(minorToInput(minor, currency));
  };

  const walletStr = formatMoney(money(fromWallet, currency));
  const cardStr = formatMoney(money(onCard, currency));
  const breakdown = [
    fromWallet > 0 ? t("mobile.pay.split.fromWallet", { amount: walletStr }) : null,
    needsCard
      ? method
        ? t("mobile.pay.split.onMethod", { amount: cardStr, method: describeMethod(method) })
        : t("mobile.pay.split.onCard", { amount: cardStr })
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const submit = async () => {
    if (blocked) return;
    const auth = await confirmWithBiometrics(
      "payment",
      t("mobile.pay.split.confirmPayment", { breakdown }),
    );
    if (!auth.ok) {
      if (auth.reason !== "cancelled") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({
          variant: "danger",
          label: t("mobile.pay.split.couldntConfirm"),
          description: t("mobile.pay.split.tryAgainPasscode"),
        });
      }
      return;
    }
    const paymentMethodId = needsCard && !sheet ? (method?.id ?? null) : null;
    const a = attemptFor(
      attempt,
      { walletMinor: fromWallet, methodId: paymentMethodId, sheet: needsCard && sheet },
      newIdempotencyKey,
    );
    const settle = (o: PayOutcome) => {
      setLastFailure(o === "failed" || o === "declined" || o === "cancelled" ? o : null);
      setAttempt(afterOutcome(a, o));
      setUnconfirmedKey(o === "unconfirmed" ? a.key : null);
    };
    setAttempt(a);
    setLastFailure(null);
    try {
      const r = await pay.mutateAsync({
        ...target,
        idempotencyKey: a.key,
        walletMinor: fromWallet,
        paymentMethodId,
      });
      // The card part with no saved card: Stripe's PaymentSheet confirms the PaymentIntent the
      // server created; the signed webhook then settles the invoice (test mode).
      const secret = r.paymentIntent?.clientSecret;
      // A saved card the bank wants to check (3-D Secure): Stripe's own screen finishes it.
      if (!sheet && r.paymentIntent?.status === "requires_action") {
        if (!secret || cardPayments !== "ready") {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.pay.split.actionNeeded"),
            description: t("mobile.pay.split.actionNeededBody"),
          });
          settle("failed");
          return;
        }
        setSheetBusy(true);
        const checked = await finishCardAction(secret, {
          publishableKey,
          stripeAccountId: r.paymentIntent.stripeAccountId,
        });
        setSheetBusy(false);
        if (!checked.ok) {
          settle(checked.cancelled ? "cancelled" : "failed");
          if (!checked.cancelled)
            toastFailure(toast, t("mobile.pay.split.cardFailed"), new Error(checked.message));
          else {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            toast.show({
              variant: "danger",
              label: t("mobile.pay.split.notCompleted"),
              description: t("mobile.pay.split.stillDue"),
            });
          }
          void refresh();
          return;
        }
        void refresh();
        setTimeout(() => void refresh(), 2500);
      } else if (
        !sheet &&
        r.paymentIntent &&
        r.paymentIntent.status !== "succeeded" &&
        r.paymentIntent.status !== "processing"
      ) {
        // The saved card was not charged (declined, or it needs another card).
        settle("declined");
        toastFailure(
          toast,
          t("mobile.pay.split.cardFailed"),
          new Error(t("mobile.pay.split.stillDue")),
        );
        void refresh();
        return;
      } else if (secret && sheet && cardPayments === "ready") {
        setSheetBusy(true);
        const done = await payWithSheet(secret, {
          publishableKey,
          wallet,
          stripeAccountId: r.paymentIntent?.stripeAccountId,
        });
        setSheetBusy(false);
        if (!done.ok) {
          settle(done.cancelled ? "cancelled" : "failed");
          if (!done.cancelled)
            toastFailure(toast, t("mobile.pay.split.cardFailed"), new Error(done.message));
          else {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            toast.show({
              variant: "danger",
              label: t("mobile.pay.split.notCompleted"),
              description: t("mobile.pay.split.stillDue"),
            });
          }
          return;
        }
        // The webhook settles asynchronously: refresh now and again shortly.
        void refresh();
        setTimeout(() => void refresh(), 2500);
      }
      // A card part settles later (webhook): until the refreshed invoice reads paid, the words are
      // "Payment received, confirming", not "Paid".
      toastSuccess(
        toast,
        r.byCard.amountMinor > 0
          ? t("mobile.pay.receipt.confirming")
          : t("mobile.pay.split.paid", { amount: formatMoney(qd.amountDue) }),
        t("mobile.pay.split.paidDetail", { breakdown, balance: formatMoney(r.walletBalance) }),
      );
      // The receipt is built from the server's answer (its own split, so "Paid" equals its rows) and
      // before the attempt is settled: nothing here may throw into the failure path after money moved.
      let paid: Receipt | null = null;
      try {
        paid = {
          total: addMoney(r.fromWallet, r.byCard),
          fromWallet: r.fromWallet,
          byCard: r.byCard,
          walletBalance: r.walletBalance,
          number: r.invoice?.number ?? "",
          method: needsCard && method ? describeMethod(method) : null,
          on: shortDate(toIsoDate(new Date())),
        };
      } catch {
        paid = null;
      }
      settle("paid");
      if (paid) setReceipt(paid);
      else router.back();
    } catch (e) {
      if (serviceCode(e) === "payment_unconfirmed" || outcomeOfError(e) === "unknown") {
        // Not a decline: keep the key, refresh the invoice, offer the same request again. A request
        // that got no answer at all (a lost connection, a timeout, a 5xx) is the same: the payment may
        // have gone through, so the sheet never says "didn't go through".
        settle("unconfirmed");
        void refresh();
        toastFailure(toast, t("mobile.pay.split.unconfirmedTitle"), e);
        return;
      }
      // Any other answer is final for this attempt: the next press is a new request.
      settle("failed");
      toastFailure(toast, t("mobile.pay.split.failed"), e);
    }
  };

  return (
    <FormScreen glow={{ height: 220, testID: "pay.glow" }}>
      <Rise index={0}>
        <View className="gap-1" accessibilityRole="header">
          <Eyebrow>{t("mobile.invoice.amountDue")}</Eyebrow>
          <DisplayNum
            testID="pay.amount"
            className="text-5xl leading-[48px]"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
          >
            {formatMoney(qd.amountDue)}
          </DisplayNum>
          <Text className="font-body text-sm text-muted">
            {max > 0
              ? t("mobile.pay.split.walletHave", { amount: formatMoney(qd.walletUsable) })
              : t("mobile.pay.split.walletNone")}
          </Text>
        </View>
      </Rise>

      {max > 0 ? (
        <View className="gap-3">
          <View
            className="flex-row flex-wrap gap-2"
            accessibilityRole="radiogroup"
            accessibilityLabel={t("mobile.pay.split.walletGroup")}
          >
            <ChoiceChip
              label={t("mobile.pay.split.noCredit")}
              selected={fromWallet === 0}
              onPress={() => pick(0)}
              disabled={unconfirmed}
            />
            {halfOf(max) > 0 && halfOf(max) !== max ? (
              <ChoiceChip
                label={t("mobile.pay.split.half", {
                  amount: formatMoney(money(halfOf(max), currency)),
                })}
                selected={fromWallet === halfOf(max)}
                onPress={() => pick(halfOf(max))}
                disabled={unconfirmed}
              />
            ) : null}
            <ChoiceChip
              label={t(max === due ? "mobile.pay.split.allOfIt" : "mobile.pay.split.allCredit", {
                amount: formatMoney(qd.maxFromWallet),
              })}
              selected={fromWallet === max}
              onPress={() => pick(max)}
              disabled={unconfirmed}
            />
          </View>
          <FormField
            label={t("mobile.pay.split.fromWalletLabel", { currency })}
            error={inputProblem}
            // The amount as the phone read it, before anything is sent (F58): the same integer minor
            // units the request carries, through formatMoney.
            description={t("mobile.pay.split.walletRead", { amount: walletStr })}
            replaceDescription
            value={walletText}
            onChangeText={(text) => {
              setWalletText(text);
              const v = parseMinor(text, currency);
              if (v !== null && v <= max) setWalletMinor(v);
            }}
            accessibilityLabel={t("mobile.pay.split.walletA11y", {
              amount: formatMoney(qd.maxFromWallet),
            })}
            inputProps={{ editable: !unconfirmed, keyboardType: "decimal-pad" }}
          />
        </View>
      ) : null}

      {lastFailure ? (
        <Callout
          testID="pay.failed"
          tone="danger"
          title={
            lastFailure === "cancelled"
              ? t("mobile.pay.split.notCompleted")
              : t("mobile.pay.split.failed")
          }
        >
          {t("mobile.pay.split.stillDue")}
        </Callout>
      ) : null}

      {unconfirmed ? (
        <Callout tone="warning" title={t("mobile.pay.split.unconfirmedTitle")}>
          {t("mobile.money.paymentUnconfirmed")}
        </Callout>
      ) : null}

      {cardOff && academyTakesCards && params.invoiceId ? (
        <View className="gap-2">
          {/* The payment page takes the whole amount due by card: the wallet split isn't used there. */}
          <Text className="font-body text-sm text-muted">
            {t("mobile.pay.link.fullAmount", { amount: formatMoney(qd.amountDue) })}
          </Text>
          <PayLinkButton
            amount={qd.amountDue}
            invoiceId={params.invoiceId as Id<"invoice">}
            isPaid={async () => (await quote.refetch()).data?.amountDue.amountMinor === 0}
          />
        </View>
      ) : cardOff ? (
        <Callout tone="info" title={t("mobile.pay.split.cardsOffTitle")}>
          {t("mobile.pay.split.cardsOffBody")}
        </Callout>
      ) : needsCard && cardsUnknown && methods.length === 0 ? (
        <View
          testID="pay.checkingCards"
          className="flex-row items-center gap-2 px-1"
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t("mobile.pay.split.checkingCards")}
        >
          <ActivityIndicator />
          <Text className="font-body text-sm text-muted">
            {t("mobile.pay.split.checkingCards")}
          </Text>
        </View>
      ) : needsCard ? (
        methods.length === 0 && cardPayments !== "ready" ? (
          <Card className="gap-2">
            <Text className="font-body text-sm text-foreground">
              {t("mobile.pay.split.addCardPrompt", { amount: cardStr })}
            </Text>
            <Button
              testID="pay.addCard"
              variant="secondary"
              onPress={() => router.push("/payment-methods/new")}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.header.addCard")}
              </Button.Label>
            </Button>
          </Card>
        ) : (
          <View className="gap-2">
            <Text className="font-body-semibold text-sm text-foreground">
              {t("mobile.pay.split.cardForRest")}
            </Text>
            <RadioButtonGroup
              isDisabled={unconfirmed}
              value={methodId}
              onValueChange={(v: string) => setMethodId(v)}
              className="gap-2"
            >
              {methods.map((m) => (
                <RadioButtonGroup.Item
                  key={m.id}
                  value={m.id}
                  accessibilityLabel={describeMethod(m)}
                >
                  <RadioButtonGroup.ItemContent>
                    <PaymentMethodRow method={m} />
                  </RadioButtonGroup.ItemContent>
                  <Radio />
                </RadioButtonGroup.Item>
              ))}
              {cardPayments === "ready" ? (
                <RadioButtonGroup.Item
                  value={NEW_CARD}
                  accessibilityLabel={t("mobile.pay.split.useNewCard")}
                >
                  <RadioButtonGroup.ItemContent>
                    <Text className="font-body-medium text-sm text-foreground">
                      {t("mobile.pay.split.useNewCard")}
                    </Text>
                    <Text className="font-body text-xs text-muted">
                      {t("mobile.pay.split.newCardHint")}
                    </Text>
                  </RadioButtonGroup.ItemContent>
                  <Radio />
                </RadioButtonGroup.Item>
              ) : null}
            </RadioButtonGroup>
          </View>
        )
      ) : null}

      {needsCard && !cardOff && expiredHidden > 0 ? (
        <Text testID="pay.expiredHidden" className="px-1 font-body text-xs text-muted">
          {t("mobile.payments.state.expiredHidden", { count: expiredHidden })}
        </Text>
      ) : null}

      <Card className="gap-2">
        {fromWallet > 0 ? (
          <KeyValue label={t("mobile.pay.summary.wallet")} value={walletStr} />
        ) : null}
        {needsCard ? (
          <KeyValue
            label={method ? describeMethod(method) : t("mobile.pay.summary.card")}
            value={cardStr}
          />
        ) : null}
        <View className="h-px bg-border" />
        <KeyValue label={t("mobile.invoice.total")} value={formatMoney(qd.amountDue)} strong />
        {/* Spoken once, politely, whenever the split changes. */}
        <Text
          className="font-body text-xs text-muted"
          accessibilityLiveRegion="polite"
          testID="pay.breakdown"
        >
          {breakdown || t("mobile.pay.split.nothingShort")}
        </Text>
      </Card>

      {online ? null : (
        <Text
          testID="pay.offline"
          accessibilityLiveRegion="polite"
          className="px-1 font-body text-sm text-muted"
        >
          {t("mobile.offline.payNeedsConnection")}
        </Text>
      )}

      {canHoldToPay({
        flagOn: slideFlag,
        isRTL: I18nManager.isRTL,
        screenReader,
        reduceMotion,
      }) ? (
        <HoldToPayButton
          label={t("mobile.pay.split.hold", { amount: formatMoney(qd.amountDue) })}
          hint={t("mobile.pay.split.holdHint")}
          disabled={blocked || pay.isPending || sheetBusy || !online}
          onConfirm={() => void submit()}
        />
      ) : canSlideToPay({ flagOn: slideFlag, isRTL: I18nManager.isRTL, screenReader }) ? (
        <SlideToPayButton
          label={t("mobile.pay.split.slide", { amount: formatMoney(qd.amountDue) })}
          disabled={blocked || pay.isPending || sheetBusy || !online}
          onConfirm={() => void submit()}
        />
      ) : (
        <Button
          testID="pay.submit"
          size="lg"
          isDisabled={blocked || pay.isPending || sheetBusy || !online}
          onPress={() => void submit()}
          accessibilityLabel={t("mobile.pay.split.payA11y", {
            amount: formatMoney(qd.amountDue),
            breakdown,
          })}
        >
          {pay.isPending || sheetBusy ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {pay.isPending || sheetBusy
              ? t("mobile.pay.split.paying")
              : t("mobile.pay.split.title", { amount: formatMoney(qd.amountDue) })}
          </Button.Label>
        </Button>
      )}
      <ProductLockup product="pay" testID="pay.lockup" />
    </FormScreen>
  );
}

/**
 * The receipt, shown in place of the sheet once the payment went through (frame 6): a drawn tick,
 * what was paid (integer money from the server's answer, never animated), how it was split, the
 * wallet balance left, and "Done". The "Pay by Academorix" lockup closes it.
 */
function PaidReceipt({
  receipt: r,
  status,
  onDone,
}: {
  receipt: Receipt;
  status: ReceiptStatus;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const title =
    status === "paid"
      ? t("mobile.pay.receipt.title")
      : status === "unconfirmed"
        ? t("mobile.pay.receipt.unconfirmed")
        : t("mobile.pay.receipt.confirming");
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="gap-5 px-5 pb-10 pt-6"
      testID="pay.receipt"
    >
      <ToneGlow testID="pay.receipt.glow" height={220} />
      <Rise index={0} className="items-center gap-3">
        {/* The receipt is a full-page state: the brand's payment drawing (decorative, mirrored in
            right-to-left), with the tick, clock or spinner under it still saying where it stands. */}
        <View testID="pay.receipt.illustration">
          <Illustration name="payment" width={168} />
        </View>
        {status === "paid" ? (
          <SuccessTick size={72} label={title} testID="pay.receipt.tick" />
        ) : status === "unconfirmed" ? (
          <View
            className="size-[72px] items-center justify-center"
            testID="pay.receipt.unconfirmed"
            accessible
            accessibilityLabel={title}
          >
            <Icon as={Clock} size={40} color="muted" />
          </View>
        ) : (
          <View className="size-[72px] items-center justify-center" testID="pay.receipt.confirming">
            <ActivityIndicator size="large" accessibilityLabel={title} />
          </View>
        )}
        <View className="items-center gap-1" accessibilityRole="header">
          <Eyebrow>{title}</Eyebrow>
          <DisplayNum
            testID="pay.receipt.amount"
            className="text-5xl leading-[48px]"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
          >
            {formatMoney(r.total)}
          </DisplayNum>
        </View>
      </Rise>
      <Rise index={1}>
        <Card className="gap-2">
          <KeyValue label={t("mobile.pay.receipt.invoice")} value={r.number} />
          <KeyValue label={t("mobile.pay.receipt.date")} value={r.on} />
          {r.fromWallet.amountMinor > 0 ? (
            <KeyValue label={t("mobile.pay.summary.wallet")} value={formatMoney(r.fromWallet)} />
          ) : null}
          {r.byCard.amountMinor > 0 ? (
            <KeyValue
              label={r.method ?? t("mobile.pay.summary.card")}
              value={formatMoney(r.byCard)}
            />
          ) : null}
          <View className="h-px bg-border" />
          <KeyValue
            label={
              status === "paid"
                ? t("mobile.pay.receipt.paid")
                : status === "unconfirmed"
                  ? t("mobile.pay.receipt.notConfirmed")
                  : t("mobile.pay.receipt.received")
            }
            value={formatMoney(r.total)}
            strong
          />
          <KeyValue
            label={t("mobile.pay.receipt.walletLeft")}
            value={formatMoney(r.walletBalance)}
            tone="muted"
          />
        </Card>
      </Rise>
      {status === "unconfirmed" ? (
        <Rise index={2}>
          <Text
            testID="pay.receipt.unconfirmedNote"
            accessibilityRole="alert"
            className="text-center font-body text-sm text-muted"
          >
            {t("mobile.pay.receipt.unconfirmedNote")}
          </Text>
        </Rise>
      ) : null}
      <Rise index={2} className="gap-3">
        <Button
          testID="pay.receipt.done"
          size="lg"
          onPress={onDone}
          accessibilityLabel={t("mobile.pay.receipt.done")}
        >
          <Button.Label className="font-body-semibold">{t("mobile.pay.receipt.done")}</Button.Label>
        </Button>
        <ProductLockup product="pay" testID="pay.receipt.lockup" />
      </Rise>
    </ScrollView>
  );
}
