import { useCommunityHome } from "@academorix/api/react";
import { Alert } from "heroui-native";

import { useI18n } from "@/src/components/i18n/i18n";

/*
 * The academy hasn't met the community's release gate (`home.paused`, the server's answer):
 * members read, but nobody posts, comments, reacts or goes live. Says so, quietly, instead of
 * silently hiding the composer. The checklist of what is missing is on the console (settings).
 */
export function CommunityPausedNotice({ className }: { className?: string }) {
  const { t } = useI18n();
  const home = useCommunityHome();
  if (!home.data?.paused.length) return null;
  return (
    <Alert className={className} status="default" testID="community.paused">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{t("mobile.community.paused.title")}</Alert.Title>
        <Alert.Description>{t("mobile.community.paused.body")}</Alert.Description>
      </Alert.Content>
    </Alert>
  );
}
