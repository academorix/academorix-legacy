import { CircleAlert, Info, ShieldCheck, type LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";

type Kind = "info" | "warning" | "danger";

const KIND: Record<
  Kind,
  {
    box: string;
    fg: string;
    icon: LucideIcon;
    iconColor: "muted" | "warning-soft-foreground" | "danger-soft-foreground";
  }
> = {
  info: { box: "bg-surface-secondary", fg: "text-foreground", icon: Info, iconColor: "muted" },
  warning: {
    box: "bg-warning-soft",
    fg: "text-warning-soft-foreground",
    icon: ShieldCheck,
    iconColor: "warning-soft-foreground",
  },
  danger: {
    box: "bg-danger-soft",
    fg: "text-danger-soft-foreground",
    icon: CircleAlert,
    iconColor: "danger-soft-foreground",
  },
};

/*
 * A quiet message block for the calm screens: an icon, the words and (optionally) one action under
 * them. The icon and the words carry the meaning, the soft fill only supports them. A danger or
 * warning block is read out when it appears (live region).
 */
export function CalmNotice({
  kind = "info",
  text,
  testID,
  children,
}: {
  kind?: Kind;
  text: string;
  testID?: string;
  /** An action or a link under the text. */
  children?: ReactNode;
}) {
  const k = KIND[kind];
  return (
    <View
      testID={testID}
      accessibilityRole={kind === "danger" ? "alert" : undefined}
      accessibilityLiveRegion={kind === "info" ? "none" : "polite"}
      className={`gap-2 rounded-lg p-4 ${k.box}`}
    >
      <View className="flex-row gap-3">
        <Icon as={k.icon} size={20} color={k.iconColor} />
        <Text
          maxFontSizeMultiplier={1.4}
          className={`min-w-0 flex-1 font-body text-sm leading-5 ${k.fg}`}
        >
          {text}
        </Text>
      </View>
      {children}
    </View>
  );
}
