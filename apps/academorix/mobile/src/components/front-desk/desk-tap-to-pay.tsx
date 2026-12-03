import type { CapabilityRefusal, Peripherals } from "@academorix/peripherals";
import { formatMoney, type Money } from "@academorix/domain";
import { Button } from "heroui-native";
import { Banknote, CircleCheck, CircleDashed, CircleX, SmartphoneNfc } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Platform, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import type { DeskReceiptData } from "@/src/components/front-desk/desk-receipt";
import { BusyButton } from "@/src/components/ui/busy-button";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { BigNum, Eyebrow } from "@/src/components/ui/typography";
import { confirmWithBiometrics } from "@/src/components/biometrics/biometrics";
import { saveDeskDevice } from "@/src/functions/desk-devices.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/*
 * Tap to Pay at the desk (ACA-2792 wave h5; board MobileStaffDesk frames 6 to 9): the payer taps their card or phone on
 * this phone and the card stays inside Stripe Terminal. Shown by the take-payment form only while the server says the
 * academy's card terminal is ready (`useTerminalStatus`: the Ops switch on, Stripe offers Terminal in the academy's
 * country, an active account and a reader location) — never in the UAE or Qatar today.
 *
 *   - Set-up (frame 7): three steps with a word and an icon each (colour is never the only signal): Apple's terms
 *     (iPhone: the academy's Stripe account admin accepts them once, on the first set-up), this phone checked
 *     (`supportsTapToPay`), ready to take cards. "Set up Tap to Pay on this phone" turns this phone's card terminal
 *     on (its own setting) and connects it (location permission first); "Take cash instead" goes back to cash.
 *   - Ready (frame 6): the one accent action "Tap to Pay <amount>", after Face ID / passcode when the member keeps
 *     payment re-auth on.
 *   - Hold here (frame 8): the amount and the invoice, "the payer taps, you do not touch their card", and Cancel.
 *   - The outcome: taken (success haptic, the receipt of frame 9 with the server's amount), confirming (the receipt
 *     without an amount until the provider confirms), declined, cancelled, or the amount changed (nothing taken).
 *
 * Everything goes through the ports of `useDeskPeripherals` (`cardTerminal`, `cardPayment`); the payment itself is
 * started by our server and the invoice settles when the provider confirms. Payments are never queued offline.
 */

/** Where the set-up stands. */
type Phase = "checking" | "setup" | "ready" | "holding";

/** A refusal's words: a refused permission names Settings; anything else says the terminal is not answering. */
const REFUSAL_KEY = {
  permission_denied: "mobile.desk.tapToPay.refused.permission",
  unavailable: "mobile.desk.tapToPay.refused.unavailable",
} as const satisfies Record<CapabilityRefusal["code"], string>;

/** The word of each step state, so colour is never the only signal. */
const STEP_KEY = {
  done: "mobile.desk.tapToPay.step.done",
  waiting: "mobile.desk.tapToPay.step.waiting",
  failed: "mobile.desk.tapToPay.step.failed",
} as const;

/** The heading of each outcome that took nothing. */
const OUTCOME_KEY = {
  declined: "mobile.desk.tapToPay.outcome.declined",
  canceled: "mobile.desk.tapToPay.outcome.canceled",
  amount_changed: "mobile.desk.tapToPay.outcome.amountChanged",
} as const;

/** One set-up step: its words and its state, shown as an icon and a word. */
function Step({
  index,
  title,
  detail,
  state,
  testID,
}: {
  index: number;
  title: string;
  detail: string;
  state: "done" | "waiting" | "failed";
  testID: string;
}) {
  const { t } = useI18n();
  const word = t(STEP_KEY[state]);
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={t("mobile.desk.tapToPay.step.a11y", { index, title, state: word })}
      className="flex-row items-start gap-3 py-2"
    >
      <Icon
        as={state === "done" ? CircleCheck : state === "failed" ? CircleX : CircleDashed}
        size={20}
        color={state === "done" ? "success" : state === "failed" ? "danger" : "muted"}
      />
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-base text-foreground">
          {t("mobile.desk.tapToPay.step.title", { index, title })}
        </Text>
        <Text className="font-body text-sm text-muted">{detail}</Text>
      </View>
      <Text className="font-body-medium text-sm text-muted">{word}</Text>
    </View>
  );
}

export function DeskTapToPay({
  peripherals,
  order,
  invoiceNumber,
  due,
  online,
  onCancel,
  onCash,
  onPaid,
  onTaskDone,
}: {
  peripherals: Peripherals;
  order: { id: string; number: string };
  invoiceNumber: string;
  due: Money;
  online: boolean;
  /** Close the form. */
  onCancel: () => void;
  /** Switch the form to cash. */
  onCash: () => void;
  /** Show the receipt. */
  onPaid: (receipt: DeskReceiptData) => void;
  /** Report the desk task done (how long the payment took). */
  onTaskDone: () => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const [phase, setPhase] = useState<Phase>("checking");
  const [supported, setSupported] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const isIphone = Platform.OS === "ios";
  const deviceOn = peripherals.status.cardTerminal === "on";

  // Is this phone already the connected reader? Then the form opens ready; else the set-up shows.
  useEffect(() => {
    let live = true;
    void (async () => {
      if (!deviceOn) {
        if (live) setPhase("setup");
        return;
      }
      const [support, status] = await Promise.all([
        peripherals.cardPayment.supportsTapToPay(),
        peripherals.cardTerminal.status(),
      ]);
      if (!live) return;
      setSupported(support.ok ? support.data : null);
      setPhase(status.ok && status.data.state === "ready" ? "ready" : "setup");
    })();
    return () => {
      live = false;
    };
  }, [deviceOn, peripherals]);

  const refused = (error: CapabilityRefusal) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    toast.show({
      variant: "danger",
      label: t("mobile.desk.tapToPay.title"),
      description: t(REFUSAL_KEY[error.code]),
    });
  };

  const setUp = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      if (!deviceOn) {
        // This phone's own setting; the factory rebuilds the ports and the effect above checks again.
        await saveDeskDevice("cardTerminal", { enabled: true, driver: "stripe_terminal" });
        return;
      }
      const paired = await peripherals.cardTerminal.pair({
        terminalId: "tap_to_pay",
        provider: "stripe_terminal",
        address: null,
      });
      if (!paired.ok) return refused(paired.error);
      toastSuccess(toast, t("mobile.desk.tapToPay.readyToast"));
      setPhase("ready");
    } catch (e) {
      toastFailure(toast, t("mobile.desk.tapToPay.title"), e);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const take = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const ok = await confirmWithBiometrics("payment", t("mobile.desk.tapToPay.biometric"));
      if (!ok.ok) return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setPhase("holding");
      const taken = await peripherals.cardPayment.collect({ orderId: order.id, amount: due });
      setPhase("ready");
      if (!taken.ok) return refused(taken.error);
      const { outcome, amount, paymentId } = taken.data;
      if (outcome === "succeeded" || outcome === "processing") {
        toastSuccess(
          toast,
          t(
            outcome === "succeeded"
              ? "mobile.desk.tapToPay.taken"
              : "mobile.desk.tapToPay.confirming",
          ),
          order.number,
        );
        onTaskDone();
        onPaid({
          orderNumber: order.number,
          invoiceNumber,
          amount: outcome === "succeeded" ? amount : null,
          method: "card_terminal",
          reference: paymentId,
          paidOn: null,
        });
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      toast.show({
        variant: "danger",
        label: t(OUTCOME_KEY[outcome]),
        description:
          outcome === "amount_changed"
            ? t("mobile.desk.tapToPay.amountChanged", { amount: formatMoney(amount) })
            : t("mobile.desk.tapToPay.tryAgain"),
      });
    } finally {
      inFlight.current = false;
    }
  };

  const cancel = async () => {
    const stopped = await peripherals.cardPayment.cancel();
    if (!stopped.ok) refused(stopped.error);
  };

  if (phase === "checking")
    return (
      <View
        testID="desk.tapToPay.checking"
        accessible
        accessibilityLabel={t("mobile.desk.tapToPay.checking")}
      >
        <ButtonSpinner />
      </View>
    );

  if (phase === "holding")
    return (
      <View
        testID="desk.tapToPay.hold"
        accessibilityLiveRegion="polite"
        className="items-center gap-4 rounded-lg border border-border bg-surface p-6"
      >
        <Eyebrow>{t("mobile.desk.tapToPay.holdTitle")}</Eyebrow>
        <Icon as={SmartphoneNfc} size={56} color="accent" />
        <BigNum testID="desk.tapToPay.amount" className="text-4xl leading-[48px]">
          {formatMoney(due)}
        </BigNum>
        <Text className="font-body text-sm text-muted">{invoiceNumber}</Text>
        <Text className="text-center font-body text-base text-foreground">
          {t(isIphone ? "mobile.desk.tapToPay.holdIphone" : "mobile.desk.tapToPay.holdPhone")}
        </Text>
        <Button
          variant="secondary"
          className="self-stretch"
          accessibilityLabel={t("common.cancel")}
          testID="desk.tapToPay.cancel"
          onPress={() => void cancel()}
        >
          <Button.Label className="font-body-semibold">{t("common.cancel")}</Button.Label>
        </Button>
      </View>
    );

  if (phase === "setup")
    return (
      <View
        testID="desk.tapToPay.setup"
        className="gap-3 rounded-lg border border-border bg-surface p-4"
      >
        <View className="gap-1">
          <Text className="font-body-semibold text-base text-foreground">
            {t(isIphone ? "mobile.desk.tapToPay.titleIphone" : "mobile.desk.tapToPay.title")}
          </Text>
          <Text className="font-body text-sm text-muted">{t("mobile.desk.tapToPay.intro")}</Text>
        </View>
        {isIphone ? (
          <Step
            index={1}
            testID="desk.tapToPay.step.terms"
            title={t("mobile.desk.tapToPay.terms")}
            detail={t("mobile.desk.tapToPay.termsDetail")}
            state="waiting"
          />
        ) : null}
        <Step
          index={isIphone ? 2 : 1}
          testID="desk.tapToPay.step.device"
          title={t("mobile.desk.tapToPay.device")}
          detail={t(
            isIphone ? "mobile.desk.tapToPay.deviceIphone" : "mobile.desk.tapToPay.devicePhone",
          )}
          state={supported === true ? "done" : supported === false ? "failed" : "waiting"}
        />
        <Step
          index={isIphone ? 3 : 2}
          testID="desk.tapToPay.step.ready"
          title={t("mobile.desk.tapToPay.ready")}
          detail={t("mobile.desk.tapToPay.readyDetail")}
          state="waiting"
        />
        <Notice tone="info" icon={Banknote} compact testID="desk.tapToPay.meanwhile">
          {t("mobile.desk.tapToPay.meanwhile")}
        </Notice>
        <View className="flex-row gap-2">
          <Button
            className="flex-1"
            variant="secondary"
            accessibilityLabel={t("mobile.desk.tapToPay.cash")}
            testID="desk.tapToPay.cash"
            onPress={onCash}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.desk.tapToPay.cash")}
            </Button.Label>
          </Button>
          <BusyButton
            busy={busy}
            className="flex-1"
            isDisabled={busy || !online || supported === false}
            accessibilityLabel={t("mobile.desk.tapToPay.setUp")}
            testID="desk.tapToPay.setUp"
            onPress={() => void setUp()}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.desk.tapToPay.setUp")}
            </Button.Label>
          </BusyButton>
        </View>
      </View>
    );

  const label = t("mobile.desk.tapToPay.take", { amount: formatMoney(due) });
  return (
    <View className="gap-3" testID="desk.tapToPay.ready">
      <Text className="font-body text-sm text-muted">
        {t(isIphone ? "mobile.desk.tapToPay.readyIphone" : "mobile.desk.tapToPay.readyPhone")}
      </Text>
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          variant="secondary"
          accessibilityLabel={t("common.cancel")}
          testID="desk.tapToPay.close"
          onPress={onCancel}
        >
          <Button.Label className="font-body-semibold">{t("common.cancel")}</Button.Label>
        </Button>
        <Button
          className="flex-1"
          isDisabled={!online}
          accessibilityLabel={label}
          testID="desk.tapToPay.take"
          onPress={() => void take()}
        >
          <Icon as={SmartphoneNfc} size={16} color="accent-foreground" />
          <Button.Label className="font-body-semibold">{label}</Button.Label>
        </Button>
      </View>
    </View>
  );
}
