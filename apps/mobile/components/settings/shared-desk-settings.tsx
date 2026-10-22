import * as Haptics from "@/lib/haptics";
import { ListGroup, Switch } from "heroui-native";
import { Text, View } from "react-native";

import { Eyebrow } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import { useSharedDeskRegistration } from "@/lib/shared-desk";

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
        <ListGroup.Item accessible={false}>
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold">
              {t("mobile.sharedDesk.thisDevice")}
            </ListGroup.ItemTitle>
            <ListGroup.ItemDescription className="font-body">
              {editable
                ? t("mobile.sharedDesk.thisDeviceHint", { minutes })
                : t("mobile.sharedDesk.adminOnly")}
            </ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix>
            <Switch
              testID="settings.sharedDesk"
              isDisabled={!editable || saving}
              isSelected={policy.active}
              onSelectedChange={(on) => {
                void Haptics.selectionAsync();
                toggle(on);
              }}
              accessibilityLabel={t("mobile.sharedDesk.thisDevice")}
            />
          </ListGroup.ItemSuffix>
        </ListGroup.Item>
      </ListGroup>
      {policy.active && policy.guidedAccess ? (
        <Text className="px-1 font-body text-sm text-muted">
          {t("mobile.sharedDesk.guidedAccess")}
        </Text>
      ) : null}
    </View>
  );
}
