import { Select } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { useState } from "react";
import { PixelRatio, View } from "react-native";

import * as Haptics from "@/src/functions/haptics.function";

import { segmentFits } from "./view-segment-fit";

/*
 * ViewSegment — two to five mutually exclusive view options (apps/academorix/help/src/internal/standards/ui.md §5: "Two to five
 * mutually exclusive view options stay a segmented control"). HeroUI Native Pro `Segment` (built on
 * heroui-native `Tabs`, so it renders on iOS and Android): a sliding indicator, tab semantics and the
 * selected state announced by the platform. A selection tick (`@/src/functions/haptics.function`) on change. Screens use
 * this, never `Segment` directly for a new switch, so the implementation changes in this one file;
 * the mobile twin of the console's `ViewSegment`.
 *
 * L21: a switch never scrolls sideways and never cuts a label. Every option stays visible in equal
 * parts while every label fits (`segmentFits`); when one would be cut, the same options become the
 * library's `Select`, with the same value, labels, group name and tick.
 *
 * States (ui.md 5e): the selected option keeps the indicator and the strong label (never colour
 * alone), disabled is the library's 50 % opacity, and `disabledReason` (when given) is read as the
 * group's hint while `isDisabled`.
 */
export interface ViewSegmentOption<T extends string> {
  value: T;
  label: string;
  /** Read by assistive tech instead of the label (an icon-only option, a fuller wording). */
  accessibilityLabel?: string;
  testID?: string;
}

export function ViewSegment<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  size = "md",
  isDisabled,
  disabledReason,
  testID,
}: {
  options: readonly ViewSegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Names the group ("Send to"). */
  accessibilityLabel?: string;
  size?: "sm" | "md" | "lg";
  isDisabled?: boolean;
  /** Why the options cannot be changed now; read as the accessibility hint while `isDisabled`. */
  disabledReason?: string;
  testID?: string;
}) {
  // The width the group has, known after its first layout; until then the segment is drawn.
  const [width, setWidth] = useState<number | null>(null);
  const fits =
    width === null ||
    segmentFits({
      labels: options.map((o) => o.label),
      width,
      fontScale: PixelRatio.getFontScale(),
    });
  const change = (v: string) => {
    if (v === value) return;
    void Haptics.selectionAsync();
    onChange(v as T);
  };
  const chosen = options.find((o) => o.value === value);
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} testID={testID && `${testID}.box`}>
      {fits ? (
        <Segment
          isDisabled={isDisabled}
          size={size}
          testID={testID}
          value={value}
          onValueChange={change}
        >
          <Segment.Group
            accessibilityLabel={accessibilityLabel}
            accessibilityHint={isDisabled ? disabledReason : undefined}
          >
            <Segment.Indicator />
            {options.map((o) => (
              <Segment.Item
                key={o.value}
                accessibilityLabel={o.accessibilityLabel}
                testID={o.testID}
                value={o.value}
              >
                <Segment.Label className="font-body-semibold">{o.label}</Segment.Label>
              </Segment.Item>
            ))}
          </Segment.Group>
        </Segment>
      ) : (
        <Select
          isDisabled={isDisabled}
          value={chosen ? { value: chosen.value, label: chosen.label } : undefined}
          onValueChange={(o) => {
            const picked = Array.isArray(o) ? o[0] : o;
            if (picked) change(picked.value);
          }}
        >
          <Select.Trigger
            testID={testID}
            accessibilityLabel={accessibilityLabel}
            accessibilityHint={isDisabled ? disabledReason : undefined}
          >
            <Select.Value placeholder={accessibilityLabel ?? ""} className="font-body-semibold" />
            <Select.TriggerIndicator />
          </Select.Trigger>
          <Select.Portal>
            <Select.Overlay />
            <Select.Content presentation="popover" width="trigger">
              {options.map((o) => (
                <Select.Item
                  key={o.value}
                  value={o.value}
                  label={o.label}
                  accessibilityLabel={o.accessibilityLabel}
                  testID={o.testID}
                />
              ))}
            </Select.Content>
          </Select.Portal>
        </Select>
      )}
    </View>
  );
}
