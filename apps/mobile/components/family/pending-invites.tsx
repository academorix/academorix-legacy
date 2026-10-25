import { useAcceptFamilyInvite, useMyFamilyInvites } from "@academorix/api/react";
import * as Haptics from "@/lib/haptics";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { useI18n } from "@/lib/i18n";

/**
 * F-9: the signed-in account's open family invites (`GET /people/invites/mine`), accepted here
 * without the emailed link. Renders nothing while loading, on error, or when there are none.
 */
export function PendingInvites() {
  const { t } = useI18n();
  const q = useMyFamilyInvites();
  const accept = useAcceptFamilyInvite();
  const invites = q.data?.invites ?? [];
  if (invites.length === 0) return null;
  return (
    <View className="gap-3" testID="home.pendingInvites">
      {invites.map((inv) => (
        <View key={inv.inviteId} className="gap-2 rounded-md border border-border bg-surface p-4">
          <Text accessibilityRole="header" className="font-heading text-lg text-foreground">
            {t("mobile.join.heading", { academy: inv.academyName })}
          </Text>
          <Text className="font-body text-sm text-muted">
            {t("mobile.join.for", { email: inv.maskedEmail })}
          </Text>
          <Button
            isDisabled={accept.isPending}
            onPress={() =>
              accept.mutate(
                { id: inv.inviteId },
                {
                  onSuccess: () =>
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
                },
              )
            }
          >
            <Button.Label>{t("mobile.join.accept")}</Button.Label>
          </Button>
        </View>
      ))}
      {accept.isError ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-danger">
          {t("mobile.join.failed")}
        </Text>
      ) : null}
    </View>
  );
}
