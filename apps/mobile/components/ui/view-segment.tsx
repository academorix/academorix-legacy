import { Segment } from "heroui-native-pro";

import * as Haptics from "@/lib/haptics";

/*
 * ViewSegment — two to five mutually exclusive view options (docs/standards/ui.md §5: "Two to five
 * mutually exclusive view options stay a segmented control"). HeroUI Native Pro `Segment` (built on
 * heroui-native `Tabs`, so it renders on iOS and Android): a sliding indicator, tab semantics and the
 * selected state announced by the platform. A selection tick (`@/lib/haptics`) on change. Screens use
 * this, never `Segment` directly for a new switch, so the implementation changes in this one file;
 * the mobile twin of the console's `ViewSegment`.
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
  return (
    <Segment
      isDisabled={isDisabled}
      size={size}
      testID={testID}
      value={value}
      onValueChange={(v: string) => {
        if (v === value) return;
        void Haptics.selectionAsync();
        onChange(v as T);
      }}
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
  );
}
