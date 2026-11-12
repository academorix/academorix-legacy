import { formatMoney, type ApprovalKind } from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { router } from "expo-router";
import { Button, TextArea } from "heroui-native";
import { ExternalLink, Lock, WifiOff } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Alert, Text, View } from "react-native";

import { errorText } from "@/components/safety/labels";
import { Icon } from "@/components/ui/icon";
import { Card } from "@/components/ui/section";
import { useIsOnline } from "@/lib/connectivity";
import { relativeFromNow } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import type { ConsoleTarget } from "@/lib/console-url";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { decisionStep, type NeedsActionItem } from "@/lib/needs-action";
import { openInConsole } from "@/lib/open-in-console";
import { useToast } from "@/lib/toast";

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
}: {
  item: NeedsActionItem;
  target: ConsoleTarget;
  decide: (approve: boolean, reason: string) => Promise<Result>;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const online = useIsOnline();
  const slug = useTenant().tenant?.slug ?? "";
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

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
          onPress={() => void openInConsole(target, slug)}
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
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({ variant: "danger", label: failed.message });
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: t(approve ? "mobile.staff.decide.approved" : "mobile.staff.decide.rejected"),
      });
      router.back();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({ variant: "danger", label: errorText(t, e) });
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
        <View className="flex-row items-start gap-2 rounded-md bg-surface-secondary p-3">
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
          variant="danger"
          isDisabled={!online || busy || (rejecting && !reason.trim())}
          accessibilityLabel={t("mobile.staff.decide.reject")}
          onPress={() => press(false)}
          testID="decision-reject"
        >
          <Button.Label>{t("mobile.staff.decide.reject")}</Button.Label>
        </Button>
        {rejecting ? null : (
          <Button
            className="flex-1"
            isDisabled={!online || busy}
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

/** The detail sheet body: what is asked, by whom, how much, then the decision. */
export function NeedsActionDetail({
  item,
  kindLabel,
  target,
  decide,
  children,
}: {
  item: NeedsActionItem;
  kindLabel: string;
  target: ConsoleTarget;
  decide: (approve: boolean, reason: string) => Promise<Result>;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <View className="gap-4">
      <Card className="gap-1">
        <Text className="font-body text-xs uppercase text-muted">{kindLabel}</Text>
        <Text className="font-heading-semibold text-xl text-foreground">{item.title}</Text>
        {item.summary ? (
          <Text className="font-body text-sm text-foreground">{item.summary}</Text>
        ) : null}
        {item.amount ? (
          <Text className="font-body-semibold text-lg text-foreground">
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
      <DecisionBar item={item} target={target} decide={decide} />
    </View>
  );
}
