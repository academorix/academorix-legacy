import { useDecideModeration } from "@academorix/api/react";
import { Button } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";

import { ReasonPrompt } from "@/components/coach/reason-prompt";
import { errorText } from "@/components/safety/labels";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/**
 * Approve, remove (reason required) or escalate to the safeguarding lead (reason required). The
 * two that change what people see are confirmed in a dialog that asks for the reason.
 */
export function ModerationActions({
  targetType,
  targetId,
  onDone,
}: {
  targetType: "post" | "comment" | "live";
  targetId: string;
  onDone?: () => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const decide = useDecideModeration();
  const [asking, setAsking] = useState<"remove" | "escalate" | null>(null);
  const id = `community.moderate.${targetId}`;

  const run = (action: "approve" | "remove" | "escalate", reason?: string) =>
    decide
      .mutateAsync({ targetType, targetId, action, ...(reason ? { reason } : {}) })
      .then(() => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({ label: t(`mobile.community.moderation.done.${action}`) });
        onDone?.();
      })
      .catch((e: unknown) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({ variant: "danger", label: errorText(t, e) });
      });

  return (
    <View className="gap-2">
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          size="sm"
          isDisabled={decide.isPending}
          testID={`${id}.approve`}
          accessibilityLabel={t("mobile.community.moderation.approve")}
          onPress={() => void run("approve")}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.community.moderation.approve")}
          </Button.Label>
        </Button>
        <Button
          className="flex-1"
          size="sm"
          variant="danger"
          isDisabled={decide.isPending}
          testID={`${id}.remove`}
          accessibilityLabel={t("mobile.community.moderation.remove")}
          onPress={() => setAsking("remove")}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.community.moderation.remove")}
          </Button.Label>
        </Button>
      </View>
      <Button
        size="sm"
        variant="secondary"
        isDisabled={decide.isPending}
        testID={`${id}.escalate`}
        accessibilityLabel={t("mobile.community.moderation.escalate")}
        onPress={() => setAsking("escalate")}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.community.moderation.escalate")}
        </Button.Label>
      </Button>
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
