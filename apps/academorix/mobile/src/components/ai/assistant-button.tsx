import * as Haptics from "@/src/functions/haptics.function";
import { AiMark } from "@/src/components/ui/ai-mark";
import { PressableScale } from "@/src/components/ui/press";
import { useI18n } from "@/src/components/i18n/i18n";

import { useAssistant } from "./assistant";

/** Header ✨ — opens the Academorix AI sheet on the current screen. */
export function AssistantButton() {
  const { t } = useI18n();
  const { open, available } = useAssistant();
  if (!available) return null;
  return (
    <PressableScale
      testID="header.assistantButton"
      accessibilityRole="button"
      accessibilityLabel={t("mobile.ai.button.label")}
      hitSlop={8}
      className="size-9 items-center justify-center"
      onPress={() => {
        void Haptics.selectionAsync();
        open();
      }}
    >
      <AiMark size={22} />
    </PressableScale>
  );
}
