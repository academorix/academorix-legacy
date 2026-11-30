import * as Haptics from "@/src/functions/haptics.function";
import type { LucideIcon } from "lucide-react-native";

import { GlassSurface } from "./glass";
import { Icon } from "./icon";
import { PressableScale } from "./press";

/*
 * Floating action button on glass (row 4.23): a round `GlassSurface` control pinned to the end
 * corner above the content. iOS 26+ draws liquid glass; elsewhere a plain surface circle.
 */
export function GlassFab({
  icon,
  label,
  onPress,
  testID,
}: {
  icon: LucideIcon;
  /** Accessible name; the glyph alone says nothing to a screen reader. */
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <GlassSurface
      interactive
      className="size-14 items-center justify-center overflow-hidden rounded-full"
      style={{ position: "absolute", bottom: 24, end: 16, borderRadius: 28 }}
    >
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={label}
        testID={testID}
        onPress={() => {
          void Haptics.selectionAsync();
          onPress();
        }}
        className="size-14 items-center justify-center"
      >
        <Icon as={icon} size={22} />
      </PressableScale>
    </GlassSurface>
  );
}
