import { formatMoney, type ApprovalKind } from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { router } from "expo-router";
import { Button, TextArea } from "heroui-native";
import { ExternalLink, Lock, WifiOff } from "lucide-react-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { InboxKindTile } from "@/src/components/staff/inbox-kind-tile";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { Card } from "@/src/components/ui/section";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { relativeFromNow } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import type { ConsoleTarget } from "@/src/functions/console-url.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { decisionStep, type NeedsActionItem } from "@/src/functions/needs-action.function";
import { openInConsole } from "@/src/functions/open-in-console.function";
import { useStaffTaskDone } from "@/src/functions/staff-task.function";
import { useToast } from "@/src/functions/toast.function";

export const KIND_LABEL: Record<ApprovalKind, AcademorixMessageKey> = {
  refund: "mobile.staff.kind.refund",
  transfer: "mobile.staff.kind.transfer",
  playing_up: "mobile.staff.kind.playingUp",
  discount: "mobile.staff.kind.discount",
  document: "mobile.staff.kind.document",
  leave: "mobile.staff.kind.leave",
  schedule_conflict: "mobile.staff.kind.scheduleConflict",
  extra_session: "mobile.staff.kind.extraSession",
};

type Result = { failed: readonly { id: string; message: string }[] };

/**
 * Approve / reject one Needs-action item (spec 054 Requirement 5). The server decides whether the
 * caller may (`decide` / `blocker`); a no shows its reason and "Open in console" instead. Reject
 * needs a reason; approving over the academy threshold confirms the amount (OD-12). Never offline
 * and never queued (D9). No bulk decisions.
 */
export function DecisionBar({
  item,
  target,
  decide,
  onDecided,
}: {
  item: NeedsActionItem;
  target: ConsoleTarget;
  decide: (approve: boolean, reason: string) => Promise<Result>;
  /**
   * Called after an approval went through, in place of closing the sheet at once: the screen
   * shows its settled "Approved" state (the success tick) and closes itself. A rejection always
   * closes the sheet as before.
   */
  onDecided?: (approved: boolean) => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const online = useIsOnline();
  const taskDone = useStaffTaskDone();
  // When the bar opened: a decision's duration is how long the approver took to settle it.
  const [openedAt] = useState(() => Date.now());
  const slug = useTenant().tenant?.slug ?? "";
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  // Once a decision went through, the bar stays shut: a screen that keeps it beside the settled state
  // must not let the approver decide the same item again.
  const [decided, setDecided] = useState(false);

  if (!item.decide)
    return (
      <Card className="gap-3">
        <View className="flex-row items-start gap-2">
          <Icon as={Lock} size={16} color="muted" />
          <Text className="flex-1 font-body text-sm text-foreground">
            {item.blocker ?? t("mobile.staff.decide.cantDecide")}
          </Text>
        </View>
        <Button
          variant="secondary"
          accessibilityLabel={t("mobile.staff.decide.openInConsole")}
          onPress={() =>
            void openInConsole(target, slug).then((opened) => {
              if (!opened)
                toastFailure(toast, t("mobile.staff.openInConsoleFailed"), null, {
                  fallback: t("mobile.staff.openInConsoleFailedBody"),
                });
            })
          }
        >
          <Icon as={ExternalLink} size={16} />
          <Button.Label>{t("mobile.staff.decide.openInConsole")}</Button.Label>
        </Button>
      </Card>
    );

  const send = async (approve: boolean) => {
    setBusy(true);
    try {
      const failed = (await decide(approve, reason.trim())).failed[0];
      if (failed) {
        // A refusal for this item, as the server worded it (no error object): its message is the description.
        toastFailure(toast, t("mobile.feedback.wentWrong"), new Error(failed.message));
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: t(approve ? "mobile.staff.decide.approved" : "mobile.staff.decide.rejected"),
      });
      setDecided(true);
      taskDone(target.kind === "expense" ? "expense_decided" : "approval_decided", openedAt);
      if (approve && onDecided) onDecided(true);
      else router.back();
    } catch (e) {
      toastFailure(toast, t("mobile.feedback.wentWrong"), e);
    } finally {
      setBusy(false);
    }
  };

  const press = (approve: boolean) => {
    const step = decisionStep(item, approve, reason);
    if (step === "reason_required") return setRejecting(true);
    if (step === "confirm_amount" && item.amount)
      return Alert.alert(
        t("mobile.staff.decide.confirmTitle"),
        t("mobile.staff.decide.confirmBody", { amount: formatMoney(item.amount) }),
        [
          { text: t("mobile.staff.decide.cancel"), style: "cancel" },
          { text: t("mobile.staff.decide.approve"), onPress: () => void send(true) },
        ],
      );
    void send(approve);
  };

  return (
    <View className="gap-3">
      {!online ? (
        <View className="flex-row items-start gap-2 rounded-md border border-border bg-surface p-3">
          <Icon as={WifiOff} size={16} color="muted" />
          <Text className="flex-1 font-body text-sm text-foreground">
            {t("mobile.staff.decide.offline")}
          </Text>
        </View>
      ) : null}
      {rejecting ? (
        <TextArea
          value={reason}
          onChangeText={setReason}
          placeholder={t("mobile.staff.decide.reasonPlaceholder")}
          accessibilityLabel={t("mobile.staff.decide.reason")}
          numberOfLines={3}
          autoFocus
          className="font-body"
          testID="decision-reason"
        />
      ) : null}
      <View className="flex-row gap-3">
        <Button
          className="flex-1"
          variant={rejecting ? "danger" : "danger-soft"}
          isDisabled={!online || busy || decided || (rejecting && !reason.trim())}
          accessibilityLabel={t("mobile.staff.decide.reject")}
          onPress={() => press(false)}
          testID="decision-reject"
        >
          <Button.Label>{t("mobile.staff.decide.reject")}</Button.Label>
        </Button>
        {rejecting ? null : (
          <Button
            className="flex-1"
            isDisabled={!online || busy || decided}
            accessibilityLabel={t("mobile.staff.decide.approve")}
            onPress={() => press(true)}
            testID="decision-approve"
          >
            <Button.Label>{t("mobile.staff.decide.approve")}</Button.Label>
          </Button>
        )}
      </View>
    </View>
  );
}

/**
 * The detail sheet body: what is asked, by whom, how much, then the decision. A tone pool sits
 * behind the top (the sheet opens a flow), the kind's pictogram leads the card, and `after` takes
 * what belongs between the card and the decision (an expense's receipt).
 */
export function NeedsActionDetail({
  item,
  kindLabel,
  target,
  decide,
  onDecided,
  children,
  after,
}: {
  item: NeedsActionItem;
  kindLabel: string;
  target: ConsoleTarget;
  decide: (approve: boolean, reason: string) => Promise<Result>;
  onDecided?: (approved: boolean) => void;
  children?: ReactNode;
  after?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <View className="-mx-4 gap-4 px-4" testID="staffInbox.detail">
      <ToneGlow height={220} />
      <Card className="gap-3">
        <View className="flex-row items-center gap-3">
          <InboxKindTile kind={item.kind} size={48} />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className="font-body-semibold text-xs uppercase tracking-wider text-muted">
              {kindLabel}
            </Text>
            <Text className="font-heading-semibold text-xl text-foreground">{item.title}</Text>
          </View>
        </View>
        {item.summary ? (
          <Text className="font-body text-sm text-foreground">{item.summary}</Text>
        ) : null}
        {item.amount ? (
          <Text
            className="font-display text-3xl text-foreground"
            style={{ fontVariant: ["tabular-nums"] }}
            accessibilityLabel={formatMoney(item.amount)}
          >
            {formatMoney(item.amount)}
          </Text>
        ) : null}
        <Text className="font-body text-sm text-muted">
          {t("mobile.staff.needsAction.requested", {
            name: item.requestedByName,
            when: relativeFromNow(item.requestedAt),
          })}
        </Text>
        {children}
      </Card>
      {after}
      <DecisionBar item={item} target={target} decide={decide} onDecided={onDecided} />
    </View>
  );
}

/**
 * The settled "Approved" state of a decision sheet: the success tick draws once, the words say
 * what happened, and the sheet closes itself after a moment (or at once from Done). The decision
 * itself already went through the server; this is only what the member sees afterwards.
 */
export function InboxDecided({ title }: { title: string }) {
  const { t } = useI18n();
  // Closing once only: the timer and Done can land together, and two back() calls would pop two screens.
  const closed = useRef(false);
  const close = () => {
    if (closed.current) return;
    closed.current = true;
    router.back();
  };
  useEffect(() => {
    const id = setTimeout(() => {
      if (closed.current) return;
      closed.current = true;
      router.back();
    }, 1600);
    return () => clearTimeout(id);
  }, []);
  return (
    <View className="items-center gap-4 px-6 py-12" testID="staffInbox.decided">
      <SuccessTick size={72} label={title} testID="staffInbox.decided.tick" />
      <Text
        accessibilityRole="header"
        className="text-center font-heading-semibold text-xl text-foreground"
      >
        {title}
      </Text>
      <Text className="text-center font-body text-sm text-muted">
        {t("mobile.staff.decide.decidedBody")}
      </Text>
      <PressableScale
        testID="decision-done"
        accessibilityRole="button"
        accessibilityLabel={t("mobile.staff.decide.done")}
        onPress={close}
        className="min-h-11 items-center justify-center rounded-full bg-surface-secondary px-6"
      >
        <Text className="font-body-semibold text-base text-foreground">
          {t("mobile.staff.decide.done")}
        </Text>
      </PressableScale>
    </View>
  );
}
