import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";

import { FeedbackAlert, type FeedbackStatus } from "@/src/components/ui/feedback-alert";
import type { NoticeTone } from "@/src/components/ui/notice-model";

/** The callout's tones onto the feedback family's statuses: info is the neutral status. */
const STATUS: Readonly<Record<NoticeTone, FeedbackStatus>> = {
  info: "neutral",
  success: "success",
  warning: "warning",
  danger: "danger",
};

/**
 * A tinted banner with an icon + heading (colour never the only signal); tappable when `onPress`.
 * A thin delegate to the family's `FeedbackAlert` (src/components/ui/feedback-alert.tsx, ui.md 5g.8): the
 * props here are the ones its importers always had; only danger (or a caller's `role="alert"`, a live
 * safety banner) interrupts a screen reader.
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
  tone: NoticeTone;
  /** A string, or a legal title marked in the approved English (`useTn`, ACA-3020). */
  title: ReactNode;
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
    <FeedbackAlert
      status={STATUS[tone]}
      title={title}
      icon={icon}
      onPress={onPress}
      accessibilityHint={accessibilityHint}
      role={role}
      testID={testID ?? (onPress ? `safety.callout.${tone}` : undefined)}
    >
      {children}
    </FeedbackAlert>
  );
}
