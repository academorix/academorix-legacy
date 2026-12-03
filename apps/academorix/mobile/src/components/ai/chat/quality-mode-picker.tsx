import type { AssistantQualityMode, AssistantQualityModesView } from "@academorix/domain";
import { Lock } from "lucide-react-native";
import { View } from "react-native";

import { Pill } from "@/src/components/ui/pill";
import { SegmentedControl } from "@/src/components/ui/segmented-control";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * The Assistant's mode above the sheet's composer (AI-L7, ACA-1515; console-direction
 * SettingsAssistantModesPhone): Fast · Balanced · Smart as the shared `SegmentedControl` (selection
 * haptic, never a model name). Shown only while the server says `features.qualityModes`. While the
 * academy locks its mode, a pill names the academy's mode with a lock and "set by your academy"
 * (icon + words, never colour alone). The server decides the mode of every question again.
 */
export function QualityModePicker({
  view,
  value,
  isDisabled,
  onChange,
}: {
  view: AssistantQualityModesView;
  value: AssistantQualityMode;
  isDisabled?: boolean;
  onChange: (mode: AssistantQualityMode) => void;
}) {
  const { t } = useI18n();
  if (view.locked || !view.canChoose)
    return (
      <View className="self-start" testID="ai-quality-mode-locked">
        <Pill
          icon={Lock}
          label={t("mobile.ai.mode.locked", { mode: t(`mobile.ai.mode.${view.academyDefault}`) })}
        />
      </View>
    );
  return (
    <SegmentedControl<AssistantQualityMode>
      label={t("mobile.ai.mode.label")}
      disabledReason={t("mobile.ai.mode.busy")}
      isDisabled={isDisabled}
      items={view.modes.map((m) => ({
        id: m,
        label: t(`mobile.ai.mode.${m}`),
        testID: `ai-quality-mode-${m}`,
      }))}
      size="sm"
      testID="ai-quality-mode"
      selectedKey={value}
      onSelectionChange={onChange}
    />
  );
}
