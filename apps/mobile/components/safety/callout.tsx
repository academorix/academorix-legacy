import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";

import { Notice, type NoticeProps } from "@/components/ui/notice";

/**
 * A tinted banner with an icon + heading (colour never the only signal); tappable when `onPress`.
 * A thin delegate to the shared `Notice` (components/ui/notice.tsx): the props and the defaults here
 * are the ones its importers always had (role only when passed, no live region).
 */
export function Callout({
  tone,
  title,
  children,
  icon,
  onPress,
  accessibilityHint,
  role,
  testID,
}: {
  tone: NoticeProps["tone"];
  title: string;
  children?: ReactNode;
  icon?: LucideIcon;
  onPress?: () => void;
  accessibilityHint?: string;
  /** `alert` for live safety banners. */
  role?: "alert";
  /** Maestro selector; a pressable callout defaults to `safety.callout.<tone>`. */
  testID?: string;
}) {
  return (
    <Notice
      tone={tone}
      title={title}
      icon={icon}
      onPress={onPress}
      accessibilityHint={accessibilityHint}
      role={role ?? "none"}
      testID={testID ?? (onPress ? `safety.callout.${tone}` : undefined)}
    >
      {children}
    </Notice>
  );
}
