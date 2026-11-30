import { Skeleton } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pictogram, type PictoName } from "@/src/components/brand/pictogram";
import { CountUp } from "@/src/components/ui/count-up";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { DataNum, Eyebrow } from "@/src/components/ui/typography";

import {
  statNumberKind,
  statNumberText,
  statSpokenLabel,
  type StatSpokenJoin,
} from "./stat-tile-model";

/*
 * StatTile: one big figure over (or under) a muted word, the "counted tile" the native screens drew
 * nine different times. Equal-width rows are `flex-row gap-3` of tiles (each is `flex-1`).
 *
 * The number slot (decided in stat-tile-model.ts):
 * - `value` null -> a skeleton while it loads;
 * - `count` + a whole number -> `CountUp`, which counts once and never again;
 * - anything else -> static text in the data face (decimals, text, money).
 *
 * Money never animates (AGENTS.md rule 3, ui.md "Money never animates"): an amount is a string made by
 * `formatMoney` and shown as text. The types below only allow `count` with a number, and the model
 * refuses to count a string or a decimal, so money cannot reach `CountUp` through this piece.
 */

type Value =
  /** A whole count that counts up once. Never an amount of money. */
  | { value: number | null; count: true }
  /** Static text: a decimal, a word, or money already through `formatMoney`. */
  | { value: number | string | null; count?: false };

/** A pressable tile needs its test id (rule 4); a plain one may go without. */
type Press =
  | {
      /** Makes the tile a button with a trailing chevron beside the icon. */
      onPress: () => void;
      testID: string;
    }
  | { onPress?: undefined; testID?: string };

type Props = Value &
  Press & {
    /** The muted word under (or, with `labelFirst`, over) the figure. */
    label: string;
    /** The spoken label of the whole tile. Without it, the figure and the word joined by `a11yJoin`. */
    a11yLabel?: string;
    a11yJoin?: StatSpokenJoin;
    /**
     * "tile": one accessible element carrying the label. "hidden": the tile is only a visual, because a
     * parent group already speaks it (the notes header).
     */
    a11y?: "tile" | "hidden";
    /** Test id of the counted number itself (some screens' tests read it). */
    valueTestID?: string;
    /** A brand pictogram above the figure. */
    icon?: PictoName;
    /** Draws the border and the surface fill (default). False gives a bare column inside a card. */
    framed?: boolean;
    /** Layout classes: radius, padding, gap, min height, alignment. The tile is always `flex-1`. */
    className?: string;
    /** Size and colour of the figure. */
    valueClassName?: string;
    /** The label as the uppercase eyebrow instead of plain muted text. */
    eyebrow?: boolean;
    labelFirst?: boolean;
    labelLines?: number;
    /** Replaces the plain label classes (ignored with `eyebrow`). */
    labelClassName?: string;
    /** A second muted line under the label (for example an average). */
    note?: string;
  };

export function StatTile({
  value,
  count = false,
  label,
  a11yLabel,
  a11yJoin = "space",
  a11y = "tile",
  testID,
  valueTestID,
  icon,
  onPress,
  framed = true,
  className = "",
  valueClassName = "text-3xl leading-9",
  eyebrow = false,
  labelFirst = false,
  labelLines,
  labelClassName = "font-body text-xs text-muted",
  note,
}: Props) {
  const kind = statNumberKind(value, count);
  const figure =
    kind === "skeleton" ? (
      <Skeleton className="h-9 w-12 rounded-md" />
    ) : kind === "count" ? (
      <CountUp
        value={value as number}
        className={valueClassName}
        {...(valueTestID ? { testID: valueTestID } : {})}
      />
    ) : (
      <DataNum className={valueClassName} {...(valueTestID ? { testID: valueTestID } : {})}>
        {statNumberText(value as number | string)}
      </DataNum>
    );
  const word = eyebrow ? (
    <Eyebrow {...(labelLines ? { numberOfLines: labelLines } : {})}>{label}</Eyebrow>
  ) : (
    <Text {...(labelLines ? { numberOfLines: labelLines } : {})} className={labelClassName}>
      {label}
    </Text>
  );
  const body = (
    <>
      {icon ? (
        onPress ? (
          <View className="flex-row items-center justify-between">
            <Pictogram name={icon} size={20} color="muted" />
            <Icon as={ChevronRight} mirror size={14} color="muted" />
          </View>
        ) : (
          <Pictogram name={icon} size={20} color="muted" />
        )
      ) : null}
      {labelFirst ? word : figure}
      {labelFirst ? figure : word}
      {note ? <Text className="font-body text-xs text-muted">{note}</Text> : null}
    </>
  );
  const classes = `flex-1 ${framed ? "border border-border bg-surface" : ""} ${className}`;
  const spoken = a11yLabel ?? statSpokenLabel(value, label, a11yJoin);

  if (onPress) {
    return (
      <PressableScale
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={spoken}
        onPress={onPress}
        className={classes}
      >
        {body}
      </PressableScale>
    );
  }
  if (a11y === "hidden") {
    return (
      <View
        {...(testID ? { testID } : {})}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className={classes}
      >
        {body}
      </View>
    );
  }
  return (
    <View
      accessible
      accessibilityLabel={spoken}
      {...(testID ? { testID } : {})}
      className={classes}
    >
      {body}
    </View>
  );
}
