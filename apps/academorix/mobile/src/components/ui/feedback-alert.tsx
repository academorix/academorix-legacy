import { isFallbackMark, plainTextOf } from "@academorix/i18n/native";
import { Alert, PressableFeedback, Spinner } from "heroui-native";
import type { LucideIcon } from "lucide-react-native";
import { CircleAlert, CircleCheck, Info, Sparkles, TriangleAlert } from "lucide-react-native";
import type { ReactNode } from "react";

import { Icon } from "@/src/components/ui/icon";

/*
 * The phone's one feedback alert (apps/academorix/docs/src/internal/standards/ui.md 5g.8 "Feedback"): HeroUI Native `Alert`, the same
 * recipe as the console's `Notice` and the web toast: a soft tint, ONE 1 px edge all round, the family
 * corner (xl), no bar, flat (no shadow), an icon at the start, the title in the normal weight pair and the
 * body. The six statuses of the family:
 *
 *   neutral   info and the tip: the quiet secondary surface, never accent-coloured
 *   success   it worked / it is on
 *   warning   needs attention soon (offline, a hold)
 *   danger    broken or blocked: the only status that interrupts a screen reader (`role="alert"`)
 *   ai        Academorix AI: the sparkle on the neutral surface, no colour of its own
 *   loading   work in progress: a spinner in place of the icon
 *
 * The icon and the title say the status, never the tint alone. `Callout` (src/components/safety/callout.tsx)
 * and `OfflineBanner` (src/components/ui/offline-banner.tsx) are built on it.
 */
export type FeedbackStatus = "neutral" | "success" | "warning" | "danger" | "ai" | "loading";

type IconColor =
  | "muted"
  | "success-soft-foreground"
  | "warning-soft-foreground"
  | "danger-soft-foreground";

const NEUTRAL_BOX = "border-border bg-surface-secondary";

export const FEEDBACK_ALERT: Readonly<
  Record<
    FeedbackStatus,
    {
      status: "default" | "success" | "warning" | "danger";
      box: string;
      /** Null draws a spinner (loading). */
      icon: LucideIcon | null;
      color: IconColor;
    }
  >
> = {
  neutral: { status: "default", box: NEUTRAL_BOX, icon: Info, color: "muted" },
  success: {
    status: "success",
    box: "border-success bg-success-soft",
    icon: CircleCheck,
    color: "success-soft-foreground",
  },
  warning: {
    status: "warning",
    box: "border-warning bg-warning-soft",
    icon: TriangleAlert,
    color: "warning-soft-foreground",
  },
  danger: {
    status: "danger",
    box: "border-danger bg-danger-soft",
    icon: CircleAlert,
    color: "danger-soft-foreground",
  },
  ai: { status: "default", box: NEUTRAL_BOX, icon: Sparkles, color: "muted" },
  loading: { status: "default", box: NEUTRAL_BOX, icon: null, color: "muted" },
};

/** One class string for every phone feedback alert: the edge, the corner, no shadow, the padding. */
export const feedbackAlertClass = (status: FeedbackStatus): string =>
  `rounded-xl border p-4 shadow-none ${FEEDBACK_ALERT[status].box}`;

/** Only danger interrupts a screen reader unless the caller asks for it (a live safety banner). */
export const feedbackAlertRole = (
  status: FeedbackStatus,
  role: "alert" | undefined,
): "alert" | undefined => role ?? (status === "danger" ? "alert" : undefined);

export function FeedbackAlert({
  status,
  title,
  children,
  icon,
  onPress,
  accessibilityHint,
  accessibilityLabel,
  role,
  liveRegion,
  testID,
}: {
  status: FeedbackStatus;
  /**
   * A string, or a legal title marked in the approved English (`useTn`, ACA-3020); a marked title is
   * read from the alert's own text, so its language is kept.
   */
  title: ReactNode;
  /**
   * A string (or a marked fallback text, `useTn`) becomes the description; anything else is
   * rendered as given (an action row, a count).
   */
  children?: ReactNode;
  icon?: LucideIcon;
  /** Makes the whole alert one button (its label is the title and the body). */
  onPress?: () => void;
  accessibilityHint?: string;
  /**
   * What a screen reader says. The default is the title and a string body; with any other body the
   * screen reader reads the alert's own text in order, so nothing in it is lost.
   */
  accessibilityLabel?: string;
  /** `alert` interrupts a screen reader; danger always does, the rest read in order (a live safety banner passes it). */
  role?: "alert";
  /** Android: announce a change of this alert while it is on screen (the offline banner's count). */
  liveRegion?: "polite" | "assertive";
  testID?: string;
}) {
  const spec = FEEDBACK_ALERT[status];
  const IconCmp = icon ?? spec.icon;
  const textBody = typeof children === "string" || isFallbackMark(children);
  // A title or body marked in the approved English (ACA-3020): a still alert is read from its own
  // text, so each part keeps its language; a pressable one is named by the plain words.
  const marked = isFallbackMark(title) || isFallbackMark(children);
  const titleText = plainTextOf(title);
  const bodyText = children === undefined ? "" : plainTextOf(children);
  const label =
    accessibilityLabel ??
    (titleText !== null && bodyText !== null && !(marked && !onPress)
      ? `${titleText}${bodyText ? `. ${bodyText}` : ""}`
      : undefined);
  const alert = (
    <Alert
      accessibilityLabel={onPress ? undefined : label}
      accessibilityLiveRegion={liveRegion}
      accessible
      className={feedbackAlertClass(status)}
      role={feedbackAlertRole(status, role)}
      status={spec.status}
      testID={testID}
    >
      <Alert.Indicator>
        {IconCmp ? <Icon as={IconCmp} size={20} color={spec.color} /> : <Spinner size="sm" />}
      </Alert.Indicator>
      <Alert.Content>
        <Alert.Title>{title}</Alert.Title>
        {textBody ? (
          <Alert.Description className="text-foreground">{children}</Alert.Description>
        ) : (
          children
        )}
      </Alert.Content>
    </Alert>
  );
  if (!onPress) return alert;
  return (
    <PressableFeedback
      accessibilityHint={accessibilityHint}
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
    >
      {alert}
    </PressableFeedback>
  );
}
