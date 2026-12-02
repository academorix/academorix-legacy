import * as Haptics from "@/src/functions/haptics.function";
import { Stack } from "expo-router";
import type { LucideIcon } from "lucide-react-native";
import type { ComponentProps, ReactElement } from "react";
import { LinkButton } from "heroui-native";
import { Platform } from "react-native";

import { useI18n } from "@/src/components/i18n/i18n";

import { useAssistant } from "../ai/assistant";
import { ProfileAvatarButton } from "../tab-stack/tab-stack";
import { AiMark } from "../ui/ai-mark";
import { Icon } from "../ui/icon";
import { PressableScale } from "../ui/press";

/*
 * Native header chrome (row 4.23): every header action is a `Stack.Toolbar` item, never a
 * `headerRight` render prop. Stack.Toolbar matches its children by element type, so these
 * helpers return the toolbar elements themselves — call them, don't wrap them in a component.
 *
 * iOS gets a real UIBarButtonItem (SF Symbol, liquid-glass grouping on iOS 26). Android's
 * Compose toolbar takes raster icons only, so there the item is a `Stack.Toolbar.View`
 * holding the same pressable the header used before.
 */

type SFSymbol = Extract<ComponentProps<typeof Stack.Toolbar.Button>["icon"], string>;

export interface HeaderActionProps {
  /** The SF Symbol on iOS. */
  sf: SFSymbol;
  /** The same glyph for Android. */
  icon: LucideIcon;
  /** Accessible name — always set, the button has no visible text. */
  label: string;
  onPress: () => void;
  hidden?: boolean;
}

/** One icon action in a header toolbar. */
export function headerAction({
  sf,
  icon,
  label,
  onPress,
  hidden,
}: HeaderActionProps): ReactElement {
  if (Platform.OS === "ios") {
    return (
      <Stack.Toolbar.Button
        key={sf}
        icon={sf}
        accessibilityLabel={label}
        hidden={hidden}
        onPress={onPress}
      />
    );
  }
  return (
    <Stack.Toolbar.View key={sf} hidden={hidden}>
      <PressableScale
        testID={`header.action.${sf}`}
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={10}
        onPress={onPress}
      >
        <Icon as={icon} size={22} />
      </PressableScale>
    </Stack.Toolbar.View>
  );
}

/** One text action in a header toolbar ("Read all"). */
export function headerTextAction({
  text,
  label,
  onPress,
  hidden,
}: {
  text: string;
  label: string;
  onPress: () => void;
  hidden?: boolean;
}): ReactElement {
  if (Platform.OS === "ios") {
    return (
      <Stack.Toolbar.Button key={text} accessibilityLabel={label} hidden={hidden} onPress={onPress}>
        {text}
      </Stack.Toolbar.Button>
    );
  }
  return (
    <Stack.Toolbar.View key={text} hidden={hidden}>
      <LinkButton
        size="sm"
        testID="header.textAction"
        accessibilityLabel={label}
        hitSlop={8}
        className="h-auto min-h-11 px-0"
        onPress={onPress}
      >
        <LinkButton.Label className="font-body-semibold text-sm text-link">{text}</LinkButton.Label>
      </LinkButton>
    </Stack.Toolbar.View>
  );
}

/**
 * The Academorix AI action: the brand AI mark (never a stock sparkle, so a custom toolbar view on
 * both platforms rather than an SF Symbol); hidden where the assistant isn't available.
 */
export function useAssistantToolbarItem(): ReactElement {
  const { t } = useI18n();
  const { open, available } = useAssistant();
  return (
    <Stack.Toolbar.View key="academorix-ai" hidden={!available}>
      <PressableScale
        testID="header.assistant"
        accessibilityRole="button"
        accessibilityLabel={t("mobile.ai.button.label")}
        hitSlop={10}
        onPress={() => {
          void Haptics.selectionAsync();
          open();
        }}
      >
        <AiMark size={22} />
      </PressableScale>
    </Stack.Toolbar.View>
  );
}

/** Right header toolbar of a pushed detail screen: the assistant only. */
export function useAssistantToolbar(): ReactElement {
  const assistant = useAssistantToolbarItem();
  return <Stack.Toolbar placement="right">{assistant}</Stack.Toolbar>;
}

/** Right header toolbar of a persona tab page: assistant + avatar (→ profile switcher). */
export function useProfileToolbar(): ReactElement {
  const assistant = useAssistantToolbarItem();
  return (
    <Stack.Toolbar placement="right">
      {assistant}
      {/* The avatar is its own circle — no glass capsule behind it. */}
      <Stack.Toolbar.View hidesSharedBackground>
        <ProfileAvatarButton />
      </Stack.Toolbar.View>
    </Stack.Toolbar>
  );
}
