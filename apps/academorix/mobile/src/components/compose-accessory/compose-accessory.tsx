import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { SquarePen } from "lucide-react-native";
import { Pressable, Text } from "react-native";

import { useI18n } from "@/src/components/i18n/i18n";

import { GlassSurface } from "../ui/glass";
import { Icon } from "../ui/icon";

/*
 * Compose button in the tab bar's bottom accessory (row 4.23, iOS 26+ only — older iOS and
 * Android keep the "New message" header action on Messages). The server decides who may
 * compose (`canCompose` on the inbox); the layout passes that answer in and this only draws.
 */
function ComposeButton() {
  const { t } = useI18n();
  const inline = NativeTabs.BottomAccessory.usePlacement() === "inline";
  const label = t("mobile.messages.new");
  return (
    <GlassSurface interactive className="flex-1" style={{ flex: 1 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => {
          void Haptics.selectionAsync();
          router.push("/messages/new");
        }}
        className="flex-1 flex-row items-center justify-center gap-2 px-4"
      >
        <Icon as={SquarePen} size={20} />
        {/* Inline (tab bar minimised) leaves room for the glyph only. */}
        {inline ? null : (
          <Text className="font-body-semibold text-sm text-foreground">{label}</Text>
        )}
      </Pressable>
    </GlassSurface>
  );
}

/** Rendered as a direct child of `NativeTabs`; NativeTabs matches it by element type. */
export function composeAccessory(canCompose: boolean) {
  if (!canCompose) return null;
  return (
    <NativeTabs.BottomAccessory>
      <ComposeButton />
    </NativeTabs.BottomAccessory>
  );
}
