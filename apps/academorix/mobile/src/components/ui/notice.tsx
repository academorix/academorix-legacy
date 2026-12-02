import { isFallbackMark, plainTextOf } from "@academorix/i18n/native";
import type { LucideIcon } from "lucide-react-native";
import { CircleAlert, Info, ShieldCheck, TriangleAlert } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";

import {
  noticeAccessibility,
  noticeBodyClass,
  noticeBoxClass,
  noticeColumnClass,
  noticeFontCap,
  noticeIconName,
  noticeIconSize,
  noticeIsGrouped,
  noticeRowClass,
  noticeSpokenLabel,
  noticeTitleClass,
  noticeTone,
  type NoticeIconName,
  type NoticeLiveRegion,
  type NoticeRole,
  type NoticeTone,
} from "./notice-model";

const ICON: Record<NoticeIconName, LucideIcon> = {
  info: Info,
  "shield-check": ShieldCheck,
  "triangle-alert": TriangleAlert,
  "circle-alert": CircleAlert,
};

export type NoticeProps = {
  tone: NoticeTone;
  /** A bold line above the words. Left out when empty. */
  title?: string;
  /** The words. A string is set in the body style; anything else is rendered as given. */
  children?: ReactNode;
  /** Replaces the tone's icon; `false` shows none (a pill or a heading leads instead). */
  icon?: LucideIcon | false;
  /** Something above the icon row, for example a pill. */
  header?: ReactNode;
  /** An action or a link under the row. A notice with one is not read out as a single element. */
  action?: ReactNode;
  /** `alert` interrupts (the default for danger); `status` is polite; `none` is plain. */
  role?: NoticeRole;
  /** Overrides the live region the role would give, for example `polite` on an alert. */
  liveRegion?: NoticeLiveRegion;
  testID?: string;
  /** Tighter padding, a 16 icon and a smaller title, for a note inside a card or a form. */
  compact?: boolean;
  /** Corner radius. Default xl, the feedback family's corner. */
  radius?: "md" | "lg" | "xl";
  /** A hairline in the tone colour. Default true. */
  bordered?: boolean;
  /** Where the icon sits against the words. Default start. */
  align?: "start" | "center";
  /** Closes the gap between title and words to 2. */
  tight?: boolean;
  /** The calm screens: looser line height and the text size capped at 1.4. */
  calm?: boolean;
  /** What the screen reader says; default is the title, then the words when they are plain text. */
  accessibilityLabel?: string;
  /** Reads the notice out as one element. Default: yes, unless an `action` sits inside. */
  accessible?: boolean;
  /** Makes the whole notice a button. */
  onPress?: () => void;
  accessibilityHint?: string;
  /** Extra classes on the box that do not clash with the tone (for example `items-start`). */
  className?: string;
};

/**
 * One notice box: a tone, an icon, an optional title and the words, with an optional action under them.
 * The icon and words carry the meaning; the soft fill only supports them (colour is never the only
 * signal). It decides markup and accessibility only: when it shows and what it says stay with the
 * screen. `src/components/safety/callout.tsx` is a thin delegate to this piece.
 */
export function Notice({
  tone,
  title,
  children,
  icon,
  header,
  action,
  role,
  liveRegion,
  testID,
  compact = false,
  radius = "xl",
  bordered = true,
  align = "start",
  tight = false,
  calm = false,
  accessibilityLabel,
  accessible,
  onPress,
  accessibilityHint,
  className = "",
}: NoticeProps) {
  const { iconColor } = noticeTone(tone);
  const glyph = icon === false ? null : (icon ?? ICON[noticeIconName(tone)]);
  const hasAction = action !== undefined && action !== null && action !== false;
  const hasHeader = header !== undefined && header !== null && header !== false;
  const hasTitle = title !== undefined && title !== "";
  // A body marked in the approved English (`useTn`, ACA-3020) keeps the plain body's place and words.
  const plain = typeof children === "string" || isFallbackMark(children);
  const label = accessibilityLabel ?? noticeSpokenLabel(title, plainTextOf(children) ?? children);
  const a11y = noticeAccessibility(tone, role, liveRegion);
  const box =
    `${noticeBoxClass({ tone, compact, radius, bordered, spaced: hasHeader || hasAction })} ${className}`.trim();

  const body = (
    <>
      {hasHeader ? header : null}
      <View className={noticeRowClass(compact, align)}>
        {glyph ? <Icon as={glyph} size={noticeIconSize(compact)} color={iconColor} /> : null}
        <View className={noticeColumnClass(tight)}>
          {hasTitle ? <Text className={noticeTitleClass(tone, compact)}>{title}</Text> : null}
          {plain ? (
            <Text
              maxFontSizeMultiplier={noticeFontCap(calm)}
              className={noticeBodyClass(tone, hasTitle, calm)}
            >
              {children}
            </Text>
          ) : (
            children
          )}
        </View>
      </View>
      {hasAction ? action : null}
    </>
  );

  if (onPress)
    return (
      <PressableScale
        testID={testID ?? `notice.${tone}`}
        accessibilityRole="button"
        accessibilityLabel={label ?? ""}
        accessibilityHint={accessibilityHint}
        onPress={onPress}
        className={box}
      >
        {body}
      </PressableScale>
    );

  const grouped = noticeIsGrouped(hasAction, accessible);
  return (
    <View
      testID={testID}
      {...(grouped ? { accessible: true, accessibilityLabel: label } : {})}
      accessibilityRole={a11y.accessibilityRole}
      accessibilityLiveRegion={a11y.accessibilityLiveRegion}
      className={box}
    >
      {body}
    </View>
  );
}
