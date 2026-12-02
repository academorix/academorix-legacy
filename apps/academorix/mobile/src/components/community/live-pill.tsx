import type { CommunityLive } from "@academorix/api";
import { Pause } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { LiveChip } from "@/src/components/ui/live-pulse";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The state pill of a live session. Live: the red "LIVE" chip (the word and the pulsing dot,
 * never colour alone; the pulse is the shared one in `components/ui/live-pulse`). Paused for review (the server's `paused`): a neutral pill with a pause
 * glyph that says so — a stream nobody can watch must not read as live. Anything else: the state
 * word on a dark pill.
 */
export function LiveStatePill({
  state,
  paused,
}: {
  state: CommunityLive["state"];
  paused: boolean;
}) {
  const { t } = useI18n();
  if (paused)
    return (
      <View
        testID="community.live.pill.paused"
        className="flex-row items-center gap-1 self-start rounded-full bg-black/70 px-2 py-0.5"
      >
        <Icon as={Pause} size={11} rawColor="white" />
        <Text className="font-body-bold text-[11px] uppercase text-white">
          {t("mobile.community.live.paused")}
        </Text>
      </View>
    );
  if (state === "live")
    return (
      <LiveChip testID="community.live.pill.live" label={t("mobile.community.live.state.live")} />
    );
  return (
    <View className="self-start rounded-full bg-black/55 px-2 py-0.5">
      <Text className="font-body-bold text-[11px] uppercase text-white">
        {t(`mobile.community.live.state.${state}`)}
      </Text>
    </View>
  );
}

/** The words a screen reader hears for the state (the pill's text). */
export function useLiveStateLabel() {
  const { t } = useI18n();
  return (s: Pick<CommunityLive, "state" | "paused">) =>
    s.paused ? t("mobile.community.live.paused") : t(`mobile.community.live.state.${s.state}`);
}
