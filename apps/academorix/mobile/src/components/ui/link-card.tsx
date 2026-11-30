import { router, type Href } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, type LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { ExternalMark } from "@/src/components/ui/external-mark";
import { Icon } from "@/src/components/ui/icon";
import { StripeRow } from "@/src/components/ui/stripe-row";
import type { Programme } from "@/src/functions/programme.function";

import {
  linkMetrics,
  linkPressKind,
  linkRole,
  linkRowDivider,
  linkSpokenLabel,
  type LinkLabelJoin,
  type LinkSize,
} from "./link-card-model";

/*
 * LinkCard: one pressable entry that goes somewhere: a leading mark (icon, pictogram or face), a
 * title, a line under it, an optional trailing pill and a chevron (mirrored right to left) or, for a
 * link that leaves the app, the external mark (ui.md 5f). It is the card the coach Today, the Me
 * tabs and the safety and commerce lists drew by hand. Inside a `ListGroup` use `NavRow` instead.
 *
 * Three draws, each kept exactly as the hand-written copies had them (decided in link-card-model.ts):
 * - "stripe" (default): a `StripeRow` card, with an optional programme stripe (`stripe`, `programme`);
 * - "row": a row inside a bordered card (`Card className="p-0"`), a hairline on top unless `first`;
 * - "card": a pressable card of its own, with the app's press scale.
 * `size` picks the regular or the compact metrics of "row" and "card".
 *
 * The screen keeps its own side effects (haptics, tracking) inside `onPress`; or it gives `href`
 * and the card runs `router.push`.
 */

type Common = {
  title: string;
  /** The line under the title. Left out when empty. */
  description?: string | null;
  /** A face, tile or pictogram. With "row" and "card", `icon` draws the tile instead. */
  leading?: ReactNode;
  /** "row" and "card": the icon inside the variant's tile. */
  icon?: LucideIcon;
  /** "stripe": wraps `leading` in the 44 pt tile (hidden from the screen reader). */
  tile?: boolean;
  /** A pill or a count before the chevron. */
  trailing?: ReactNode;
  /** The screen's own press handler (haptics, tracking, then navigate). Wins over `href`. */
  onPress?: () => void;
  /** Where a press goes (`router.push`) when there is no handler. */
  href?: Href;
  /** The link leaves the app: the external mark replaces the chevron and the role is "link". */
  external?: boolean;
  /** Spoken label. Without it, the title and the description joined by `labelJoin`. */
  accessibilityLabel?: string;
  labelJoin?: LinkLabelJoin;
  accessibilityHint?: string;
  size?: LinkSize;
  /** Chevron size of the "stripe" draw (default 18). */
  chevronSize?: number;
  /** "stripe": draw the programme stripe (default off). */
  stripe?: boolean;
  /** "stripe": the programme of the stripe; none is the academy accent. */
  programme?: Programme | undefined;
  /** "stripe": lines of the description (default 1). */
  descriptionLines?: number;
  /** "row": no hairline on top (the first row of its card). */
  first?: boolean;
  /** Layout classes added to the "stripe" and "card" shell. */
  className?: string;
};

type Props = Common &
  ({ variant?: "stripe" | "card"; testID: string } | { variant: "row"; testID?: string });

export function LinkCard(props: Props) {
  const {
    title,
    description,
    leading,
    icon,
    tile = false,
    trailing,
    onPress,
    href,
    external = false,
    accessibilityLabel,
    labelJoin = "comma",
    accessibilityHint,
    size = "regular",
    chevronSize = 18,
    stripe = false,
    programme,
    descriptionLines = 1,
    first = false,
    className = "",
    testID,
  } = props;
  const variant = props.variant ?? "stripe";
  const press = linkPressKind({ hasHandler: onPress !== undefined, hasHref: href !== undefined });
  const run = () => {
    if (press === "handler") onPress?.();
    else if (press === "push" && href !== undefined) router.push(href);
  };
  const label = linkSpokenLabel(title, description, labelJoin, accessibilityLabel);
  const role = linkRole(external);

  if (variant === "stripe") {
    const mark = external ? (
      <ExternalMark size={16} />
    ) : (
      <Icon as={ChevronRight} mirror size={chevronSize} color="muted" />
    );
    return (
      <StripeRow
        testID={testID as string}
        stripe={stripe}
        programme={programme}
        title={title}
        {...(description ? { subtitle: description } : {})}
        subtitleLines={descriptionLines}
        accessibilityLabel={label}
        {...(accessibilityHint ? { accessibilityHint } : {})}
        {...(external ? { pressableProps: { accessibilityRole: role } } : {})}
        className={className}
        onPress={run}
        {...(leading
          ? {
              leading: tile ? (
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  className="size-11 items-center justify-center rounded-md bg-surface-secondary"
                >
                  {leading}
                </View>
              ) : (
                leading
              ),
            }
          : {})}
        trailing={
          <View className="flex-row items-center gap-2">
            {trailing}
            {mark}
          </View>
        }
      />
    );
  }

  const m = linkMetrics(variant, size);
  const face =
    leading ??
    (icon ? (
      <View className={m.tile}>
        <Icon as={icon} size={m.iconSize} color={m.iconColor} />
      </View>
    ) : null);
  const mark = external ? (
    <ExternalMark size={m.chevronSize} />
  ) : (
    <Icon as={ChevronRight} mirror size={m.chevronSize} color="muted" />
  );
  const body = (
    <>
      {face}
      <View className={m.column}>
        <Text
          {...(m.titleLines ? { numberOfLines: m.titleLines } : {})}
          {...(m.capFont ? { maxFontSizeMultiplier: 1.4 } : {})}
          className={m.titleClass}
        >
          {title}
        </Text>
        {description ? (
          <Text
            {...(m.descriptionLines ? { numberOfLines: m.descriptionLines } : {})}
            {...(m.capFont ? { maxFontSizeMultiplier: 1.4 } : {})}
            className={m.descriptionClass}
          >
            {description}
          </Text>
        ) : null}
      </View>
      {trailing}
      {mark}
    </>
  );

  if (variant === "row") {
    return (
      <PressableFeedback
        testID={testID}
        accessibilityRole={role}
        accessibilityLabel={label}
        {...(accessibilityHint ? { accessibilityHint } : {})}
        onPress={run}
        className={`flex-row items-center gap-3 px-4 py-3 ${linkRowDivider(first)} ${className}`}
      >
        <PressableFeedback.Highlight />
        {body}
      </PressableFeedback>
    );
  }

  return (
    <PressableFeedback
      testID={testID as string}
      accessibilityRole={role}
      accessibilityLabel={label}
      {...(accessibilityHint ? { accessibilityHint } : {})}
      onPress={run}
      className={`min-h-14 flex-row items-center gap-3 overflow-hidden rounded-lg border border-border bg-surface px-3 py-2.5 ${className}`}
    >
      <PressableFeedback.Highlight />
      {body}
    </PressableFeedback>
  );
}
