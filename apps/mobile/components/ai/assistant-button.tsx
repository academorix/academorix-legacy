import * as Haptics from "@/lib/haptics";
import { Sparkles } from "lucide-react-native";
import { Pressable } from "react-native";

import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";

import { useAssistant } from "./assistant";

/** Header ✨ — opens the Academorix AI sheet on the current screen. */
export function AssistantButton() {
  const { t } = useI18n();
  const { open, available } = useAssistant();
  if (!available) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("mobile.ai.button.label")}
      hitSlop={8}
      className="size-9 items-center justify-center"
      onPress={() => {
        void Haptics.selectionAsync();
        open();
      }}
    >
      <Icon as={Sparkles} size={22} color="foreground" />
    </Pressable>
  );
}
