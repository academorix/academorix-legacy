import * as Haptics from "@/src/functions/haptics.function";
import { ListGroup } from "heroui-native";
import { Text, View } from "react-native";

import { Eyebrow } from "@/src/components/ui/typography";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSharedDeskRegistration } from "@/src/components/shared-desk/shared-desk";

/*
 * Settings → Shared desk (row 4.40, OD-7): "This is a shared desk device" adds this device to
 * the academy's registered list with its toggle. Only someone who may edit the academy's
 * settings can switch it (the server's `editable`); everyone else sees why it is off. The lock
 * time, unlock method, privacy cover, shift sign-out and allowed actions are edited in the
 * console's front-desk settings.
 */
export function SharedDeskSettings() {
  const { t } = useI18n();
  const { policy, relockMinutes: minutes, editable, toggle, saving } = useSharedDeskRegistration();
  return (
    <View className="gap-3">
      <Eyebrow className="px-1">{t("mobile.sharedDesk.title")}</Eyebrow>
      <ListGroup className="rounded-md">
        <SwitchRow
          title={t("mobile.sharedDesk.thisDevice")}
          description={
            editable
              ? t("mobile.sharedDesk.thisDeviceHint", { minutes })
              : t("mobile.sharedDesk.adminOnly")
          }
          switchTestID="settings.sharedDesk"
          disabled={!editable || saving}
          selected={policy.active}
          onSelectedChange={(on) => {
            void Haptics.selectionAsync();
            toggle(on);
          }}
          accessibilityLabel={t("mobile.sharedDesk.thisDevice")}
        />
      </ListGroup>
      {policy.active && policy.guidedAccess ? (
        <Text className="px-1 font-body text-sm text-muted">
          {t("mobile.sharedDesk.guidedAccess")}
        </Text>
      ) : null}
    </View>
  );
}
