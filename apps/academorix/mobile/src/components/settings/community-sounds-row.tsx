import { ListGroup } from "heroui-native";

import * as Haptics from "@/src/functions/haptics.function";
import {
  setCommunitySoundsEnabled,
  useCommunitySoundsEnabled,
} from "@/src/functions/community-sound.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";
import { SwitchRow } from "@/src/components/ui/switch-row";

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
