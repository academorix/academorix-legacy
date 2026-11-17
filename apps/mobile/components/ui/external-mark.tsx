import { SquareArrowOutUpRight } from "lucide-react-native";
import { Linking, Pressable, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";
import { useReducedMotion } from "@/lib/motion";
import { PRESS_SCALE } from "@/lib/motion-tokens";

/*
 * The external mark (ui.md 5f "Every surface", MUST): an arrow leaving a box after the words of a link that
 * leaves the app, mirrored right to left. `ExternalMark` is the glyph alone (decorative, hidden from
 * screen readers); `ExternalLink` is a quiet link with the mark at the end, announced as "{label},
 * opens outside the app". A link that stays inside the app never carries the mark.
 */
/** The schemes an external link may open. */
const OPENABLE = /^(https:|mailto:|tel:)/i;

export function ExternalMark({ size = 14 }: { size?: number }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Icon as={SquareArrowOutUpRight} size={size} color="link" mirror />
    </View>
  );
}

export function ExternalLink({
  label,
  url,
  onPress,
  testID,
  className = "",
}: {
  /** The words of the link, as shown. */
  label: string;
  /** Opened outside the app. */
  url: string;
  /** Runs first (for a screen's own tracking); the link opens either way. */
  onPress?: () => void;
  testID?: string;
  /** Classes added to the pressable (spacing); the text colour stays the link colour. */
  className?: string;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={t("mobile.kit.external.opens", { label })}
      testID={testID}
      hitSlop={8}
      onPress={() => {
        onPress?.();
        // Only web, mail and phone links leave the app this way; anything else is dropped. A link that
        // cannot open (no handler) is a quiet no-op, not an error screen.
        if (!OPENABLE.test(url)) return;
        void Linking.openURL(url).catch(() => undefined);
      }}
      className={`min-h-11 flex-row items-center gap-1 self-start ${className}`}
      style={({ pressed }) =>
        pressed ? { opacity: 0.7, transform: reduced ? [] : [{ scale: PRESS_SCALE }] } : undefined
      }
    >
      <Text className="font-body-semibold text-sm text-link" maxFontSizeMultiplier={1.4}>
        {label}
      </Text>
      <ExternalMark />
    </Pressable>
  );
}
