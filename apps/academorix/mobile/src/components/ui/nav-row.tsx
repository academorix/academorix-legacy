import { router, type Href } from "expo-router";
import { ListGroup } from "heroui-native";
import { ChevronRight, type LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";

import { ExternalMark } from "@/src/components/ui/external-mark";
import { FallbackText } from "@/src/components/ui/fallback-text";
import { Icon } from "@/src/components/ui/icon";

import { linkPressKind, linkSpokenLabel, type LinkLabelJoin } from "./link-card-model";
import { navRowState } from "./nav-row-model";

export type NavRowProps = {
  title: string;
  /** The catalogue key `title` came from: drawn marked when it shows the approved English (ACA-3020). */
  titleKey?: string;
  /** A line under the title. Left out when empty. */
  description?: string | null;
  /** The catalogue key `description` came from (marked like `titleKey`). */
  descriptionKey?: string;
  /** Something that leads the row: a face, a ring, a custom icon. Wins over `icon`. */
  leading?: ReactNode;
  /** A muted 20 pt icon in the prefix slot. */
  icon?: LucideIcon;
  /** A pill or a count before the chevron. */
  trailing?: ReactNode;
  /** Replaces the end slot whole (a spinner while it loads). Wins over the chevron and `external`. */
  suffix?: ReactNode;
  /**
   * The end mark: "mirrored" (default) is an 18 pt chevron flipped right to left; "heroui" is the
   * list's own 16 pt chevron (and no `trailing`); "none" leaves the end empty (a finished step).
   */
  chevron?: "mirrored" | "heroui" | "none";
  /** The row leaves the app: role "link" and the external mark in place of the chevron. */
  external?: boolean;
  /** The screen's own press handler (haptics, tracking, then navigate). Wins over `href`. */
  onPress?: () => void;
  /** Where a press goes (`router.push`) when there is no handler. */
  href?: Href;
  disabled?: boolean;
  /** Spoken label. Without it, the title and the description joined by `labelJoin`. */
  accessibilityLabel?: string;
  labelJoin?: LinkLabelJoin;
  accessibilityHint?: string;
  testID?: string;
  /** Extra classes of the title (a destructive row, a finished step). */
  titleClassName?: string;
};

/**
 * One navigation row of a grouped list: it goes inside a `ListGroup` (HeroUI `ListGroup.Item`) and
 * carries an optional leading mark, a title, a description and, on the trailing side, an optional
 * pill and a chevron (or the external mark for a link that leaves the app). Outside a list, use
 * `LinkCard`. The decisions are in nav-row-model.ts and link-card-model.ts; side effects stay in the
 * screen's `onPress`.
 */
export function NavRow({
  title,
  titleKey,
  description,
  descriptionKey,
  leading,
  icon,
  trailing,
  suffix,
  chevron,
  external,
  onPress,
  href,
  disabled,
  accessibilityLabel,
  labelJoin = "comma",
  accessibilityHint,
  testID,
  titleClassName = "",
}: NavRowProps) {
  const s = navRowState({
    ...(external !== undefined ? { external } : {}),
    ...(disabled !== undefined ? { disabled } : {}),
    ...(chevron !== undefined ? { chevron } : {}),
    hasSuffix: suffix !== undefined,
  });
  const press = linkPressKind({ hasHandler: onPress !== undefined, hasHref: href !== undefined });
  const mark =
    suffix !== undefined ? (
      suffix
    ) : s.end === "external" ? (
      <ExternalMark size={16} />
    ) : s.end === "mirrored" ? (
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    ) : null;
  const face = leading ?? (icon ? <Icon as={icon} size={20} color="muted" /> : null);
  return (
    <ListGroup.Item
      {...(testID ? { testID } : {})}
      accessibilityRole={s.role}
      accessibilityLabel={linkSpokenLabel(title, description, labelJoin, accessibilityLabel)}
      {...(accessibilityHint ? { accessibilityHint } : {})}
      {...(s.disabled !== undefined ? { disabled: s.disabled } : {})}
      onPress={
        press === "handler" ? onPress : press === "push" ? () => router.push(href!) : undefined
      }
    >
      {face ? <ListGroup.ItemPrefix>{face}</ListGroup.ItemPrefix> : null}
      <ListGroup.ItemContent>
        <ListGroup.ItemTitle className={`font-body-semibold ${titleClassName}`.trim()}>
          {titleKey ? <FallbackText k={titleKey} text={title} /> : title}
        </ListGroup.ItemTitle>
        {description ? (
          <ListGroup.ItemDescription className="font-body">
            {descriptionKey ? <FallbackText k={descriptionKey} text={description} /> : description}
          </ListGroup.ItemDescription>
        ) : null}
      </ListGroup.ItemContent>
      {s.end === "heroui" ? (
        <ListGroup.ItemSuffix />
      ) : s.end === "none" && trailing === undefined ? null : (
        <ListGroup.ItemSuffix>
          {trailing === undefined || trailing === null ? (
            mark
          ) : (
            <View className="flex-row items-center gap-2">
              {trailing}
              {mark}
            </View>
          )}
        </ListGroup.ItemSuffix>
      )}
    </ListGroup.Item>
  );
}
