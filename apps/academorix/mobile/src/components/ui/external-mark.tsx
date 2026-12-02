import { SquareArrowOutUpRight } from "lucide-react-native";
import { LinkButton } from "heroui-native";
import { Linking, View } from "react-native";

import { FallbackText } from "@/src/components/ui/fallback-text";
import { Icon } from "@/src/components/ui/icon";
import { heroPressAnimation } from "@/src/components/ui/press";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";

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
  labelKey,
  url,
  onPress,
  testID,
  className = "",
}: {
  /** The words of the link, as shown. */
  label: string;
  /** The catalogue key `label` came from: the words are marked when they show the approved English (ACA-3020). */
  labelKey?: string;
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
    <LinkButton
      size="sm"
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
      className={`h-auto min-h-11 gap-1 self-start px-0 ${className}`}
      animation={heroPressAnimation(reduced)}
    >
      <LinkButton.Label
        className="font-body-semibold text-sm text-link"
        maxFontSizeMultiplier={1.4}
      >
        {labelKey ? <FallbackText k={labelKey} text={label} /> : label}
      </LinkButton.Label>
      <ExternalMark />
    </LinkButton>
  );
}
