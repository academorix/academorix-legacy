import { useDecideModeration } from "@academorix/api/react";
import { Button, Spinner } from "heroui-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { ReasonPrompt } from "@/src/components/coach/reason-prompt";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/**
 * Approve, close a review, remove (reason required) or escalate to the safeguarding lead (reason
 * required) — only the decisions the server says this member can make. The
 * two that change what people see are confirmed in a dialog that asks for the reason, and resuming
 * a paused live stream is confirmed too.
 */
export function ModerationActions({
  targetType,
  targetId,
  actions,
  onDone,
}: {
  targetType: "post" | "comment" | "live";
  targetId: string;
  /** The server's answer for this item; absent (opened from a post) = approve, remove, escalate. */
  actions?: readonly string[];
  onDone?: () => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const decide = useDecideModeration();
  const online = useIsOnline();
  const off = decide.isPending || !online;
  const doing = (a: string) => decide.isPending && decide.variables?.action === a;
  const [asking, setAsking] = useState<"remove" | "escalate" | null>(null);
  const id = `community.moderate.${targetId}`;

  // Approving a paused live stream resumes it.
  const approveLabel =
    targetType === "live"
      ? t("mobile.community.moderation.resume")
      : t("mobile.community.moderation.approve");
  const can = (a: string) => (actions ? actions.includes(a) : a !== "close" && a !== "restore");
  const run = (action: "approve" | "remove" | "escalate" | "close", reason?: string) =>
    decide
      .mutateAsync({ targetType, targetId, action, ...(reason ? { reason } : {}) })
      .then(() => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({
          label:
            action === "approve" && targetType === "live"
              ? t("mobile.community.moderation.done.resume")
              : t(`mobile.community.moderation.done.${action}`),
        });
        onDone?.();
      })
      .catch((e: unknown) => {
        toastFailure(toast, t("mobile.feedback.wentWrong"), e);
      });

  // A stream paused for a child's safety goes back in front of every viewer: never on one tap.
  const approve = () => {
    if (targetType !== "live") return void run("approve");
    Alert.alert(
      t("mobile.community.moderation.resumeTitle"),
      t("mobile.community.moderation.resumeBody"),
      [
        { text: t("mobile.community.cancel"), style: "cancel" },
        { text: t("mobile.community.moderation.resume"), onPress: () => void run("approve") },
      ],
    );
  };

  if (actions && actions.length === 0) return null;
  return (
    <View className="gap-2">
      <View className="flex-row gap-2">
        {can("approve") ? (
          <Button
            className="min-h-11 flex-1"
            size="sm"
            isDisabled={off}
            testID={`${id}.approve`}
            accessibilityLabel={approveLabel}
            onPress={approve}
          >
            {doing("approve") ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">{approveLabel}</Button.Label>
          </Button>
        ) : null}
        {can("close") ? (
          <Button
            className="min-h-11 flex-1"
            size="sm"
            variant="secondary"
            isDisabled={off}
            testID={`${id}.close`}
            accessibilityLabel={t("mobile.community.moderation.close")}
            onPress={() => void run("close")}
          >
            {doing("close") ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("mobile.community.moderation.close")}
            </Button.Label>
          </Button>
        ) : null}
        {can("remove") ? (
          <Button
            className="min-h-11 flex-1"
            size="sm"
            variant="danger-soft"
            isDisabled={off}
            testID={`${id}.remove`}
            accessibilityLabel={t("mobile.community.moderation.remove")}
            onPress={() => setAsking("remove")}
          >
            {doing("remove") ? <Spinner size="sm" /> : null}
            <Button.Label className="font-body-semibold">
              {t("mobile.community.moderation.remove")}
            </Button.Label>
          </Button>
        ) : null}
      </View>
      {can("escalate") ? (
        <Button
          className="min-h-11"
          size="sm"
          variant="secondary"
          isDisabled={off}
          testID={`${id}.escalate`}
          accessibilityLabel={t("mobile.community.moderation.escalate")}
          onPress={() => setAsking("escalate")}
        >
          {doing("escalate") ? <Spinner size="sm" /> : null}
          <Button.Label className="font-body-semibold">
            {t("mobile.community.moderation.escalate")}
          </Button.Label>
        </Button>
      ) : null}
      {!online ? (
        <Text testID={`${id}.offline`} className="px-1 font-body text-sm text-muted">
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
      <ReasonPrompt
        open={asking !== null}
        title={
          asking === "escalate"
            ? t("mobile.community.moderation.escalateTitle")
            : t("mobile.community.moderation.removeTitle")
        }
        message={
          asking === "escalate"
            ? t("mobile.community.moderation.escalateBody")
            : t("mobile.community.moderation.removeBody")
        }
        confirmLabel={
          asking === "escalate"
            ? t("mobile.community.moderation.escalate")
            : t("mobile.community.moderation.remove")
        }
        onCancel={() => setAsking(null)}
        onConfirm={(reason) => {
          const action = asking;
          setAsking(null);
          if (action) {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            void run(action, reason);
          }
        }}
      />
    </View>
  );
}
