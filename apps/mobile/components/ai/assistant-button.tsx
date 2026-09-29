import * as Haptics from "expo-haptics";
import { Sparkles } from "lucide-react-native";
import { Pressable } from "react-native";

import { Icon } from "@/components/ui/icon";

import { useAssistant } from "./assistant";

/** Header ✨ — opens the Academorix AI sheet on the current screen. */
export function AssistantButton() {
  const { open, available } = useAssistant();
  if (!available) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Ask Academorix AI (coming soon)"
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
