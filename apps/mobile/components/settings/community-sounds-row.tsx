import { ListGroup } from "heroui-native";

import * as Haptics from "@/lib/haptics";
import { setCommunitySoundsEnabled, useCommunitySoundsEnabled } from "@/lib/community-sound";
import { useI18n } from "@/lib/i18n";
import { useModuleOn } from "@/lib/modules";
import { SwitchRow } from "@/components/ui/switch-row";

/**
 * "Community sounds" (spec 055): the blip, send and live chime. Shown while the community module
 * is on. Default on for adults, off for under-18 athletes (`lib/community-sound`); the device's
 * silent switch always wins.
 */
export function CommunitySoundsRow() {
  const { t } = useI18n();
  const on = useModuleOn("community");
  const enabled = useCommunitySoundsEnabled();
  if (!on) return null;
  return (
    <ListGroup className="rounded-md">
      <SwitchRow
        title={t("mobile.settings.communitySounds")}
        description={t("mobile.settings.communitySoundsDescription")}
        switchTestID="settings.communitySounds"
        selected={enabled}
        onSelectedChange={(v) => {
          void Haptics.selectionAsync();
          void setCommunitySoundsEnabled(v);
        }}
        accessibilityLabel={t("mobile.settings.communitySounds")}
      />
    </ListGroup>
  );
}
