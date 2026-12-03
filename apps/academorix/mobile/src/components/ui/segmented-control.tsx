import { Select } from "heroui-native";
import { useState } from "react";
import { PixelRatio, Pressable, Text, View } from "react-native";
import Animated from "react-native-reanimated";

import * as Haptics from "@/src/functions/haptics.function";

import { Icon } from "./icon";
import {
  countTone,
  resolveSelectedKey,
  SEGMENT_HEIGHT_CLASS,
  touchSlop,
  THUMB_INSET_PT,
  type SegmentedControlItem,
  type SegmentedControlSize,
} from "./segmented-control-model";
import { segmentFits } from "./segmented-control-fit";
import { BODY_MAX_FONT_SCALE } from "./typography";
import { useSegmentThumb } from "./use-segment-thumb";

export type { SegmentedControlItem, SegmentedControlSize } from "./segmented-control-model";

/*
 * SegmentedControl — the phone's one segmented control (apps/academorix/docs/src/internal/standards/ui.md
 * §5g.17, owner decision 2 Dec 2026: Stackra's everywhere; ACA-3099). It matches Stackra's
 * `native/segmented-control` on HeroUI Native and replaces the phone's `ViewSegment`, the Native Pro
 * `Segment` used directly and every hand-made two-to-four option switch. Two to four short options,
 * one choice, applied at once.
 *
 * The look: a borderless track in the surface-2 tint (`surface-secondary`, one step up in dark), one
 * raised thumb (the surface fill, one step above its track in dark, and one soft shadow) that slides in
 * 0.22 s and moves at once under reduced motion. Thumb corners are the track's minus 4 pt
 * (`--radius-control` 10, `--radius-control-inner` 6). Segments are 32 pt (28 sm, 40 lg) and answer
 * a 44 pt touch (C9). Labels are 14 pt medium: the chosen one ink, the others muted; the thumb's shape
 * marks the choice too, so colour is never the only signal. A count is a small quiet badge; only an
 * actionable count wears the brand green. No lime, no outline, no box in a box.
 *
 * Access: the track is a radio group named by `label`, each segment a radio with its checked state
 * for VoiceOver and TalkBack. A change plays the selection tick (`@/src/functions/haptics.function`,
 * off when the member turns haptics off). The row follows the reading direction, so Arabic puts the
 * first option at the right and the thumb slides the right way.
 *
 * L21: a switch never scrolls sideways and never cuts a label. While every label fits an equal part
 * (`segmentFits`) the options stay visible; when one would be cut, the same options become the
 * library's `Select`, with the same value, labels, group name and tick.
 *
 * API (Stackra's, both platforms): `items`, `selectedKey` or `defaultSelectedKey`,
 * `onSelectionChange`, `label`, `size`, `isFullWidth`, `isDisabled`; ours adds an item count,
 * `disabledReason` (read as the group's hint while disabled) and `testID`. On the phone the control
 * spans its column by default (equal parts, L21); `isFullWidth={false}` hugs its labels.
 */
export function SegmentedControl<K extends string>({
  items,
  selectedKey,
  defaultSelectedKey,
  onSelectionChange,
  label,
  size = "md",
  isFullWidth = true,
  isDisabled = false,
  disabledReason,
  testID,
}: {
  items: readonly SegmentedControlItem<K>[];
  /** The chosen item (controlled). */
  selectedKey?: K;
  /** The first chosen item when uncontrolled; else the first item. */
  defaultSelectedKey?: K;
  onSelectionChange?: (key: K) => void;
  /** Names the group ("Send to"). */
  label?: string;
  size?: SegmentedControlSize;
  isFullWidth?: boolean;
  isDisabled?: boolean;
  /** Why the options cannot be changed now; read as the accessibility hint while `isDisabled`. */
  disabledReason?: string;
  testID?: string;
}) {
  const [ownKey, setOwnKey] = useState<K | undefined>(defaultSelectedKey);
  const selected = resolveSelectedKey({ items, selectedKey, ownKey });
  const { thumbStyle, onTrackLayout, onSegmentLayout } = useSegmentThumb(selected);
  // The width the column gives, known after its first layout; until then the segments are drawn.
  const [width, setWidth] = useState<number | null>(null);
  const fits =
    !isFullWidth ||
    width === null ||
    segmentFits({
      labels: items.map((i) => i.label),
      width,
      fontScale: PixelRatio.getFontScale(),
    });

  const choose = (key: K) => {
    if (key === selected || isDisabled) return;
    void Haptics.selectionAsync();
    setOwnKey(key);
    onSelectionChange?.(key);
  };
  const hint = isDisabled ? disabledReason : undefined;
  const slop = touchSlop(size);
  const chosen = items.find((i) => i.id === selected);

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      testID={testID && `${testID}.box`}
      className={isFullWidth ? "self-stretch" : "self-start"}
    >
      {fits ? (
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={label}
          accessibilityHint={hint}
          accessibilityState={{ disabled: isDisabled }}
          onLayout={onTrackLayout}
          testID={testID}
          className={[
            "relative flex-row rounded-control bg-surface-secondary p-1",
            isDisabled ? "opacity-50" : "",
          ].join(" ")}
        >
          <Animated.View
            pointerEvents="none"
            style={[
              { position: "absolute", top: THUMB_INSET_PT, bottom: THUMB_INSET_PT, start: 0 },
              thumbStyle,
            ]}
            className="rounded-control-inner bg-surface shadow-surface dark:bg-surface-tertiary"
          />
          {items.map((item) => {
            const isSelected = item.id === selected;
            const isRefused = isDisabled || item.isDisabled === true;
            const tone = countTone(item);
            return (
              <Pressable
                key={item.id}
                accessibilityRole="radio"
                accessibilityLabel={item.accessibilityLabel ?? item.label}
                accessibilityState={{ checked: isSelected, disabled: isRefused }}
                disabled={isRefused}
                hitSlop={slop}
                onLayout={(e) => onSegmentLayout(item.id, e)}
                onPress={() => choose(item.id)}
                testID={item.testID}
                className={[
                  "min-w-0 flex-row items-center justify-center gap-1.5 rounded-control-inner px-3",
                  SEGMENT_HEIGHT_CLASS[size],
                  isFullWidth ? "flex-1" : "",
                  item.isDisabled === true && !isDisabled ? "opacity-50" : "",
                ].join(" ")}
              >
                {item.icon ? (
                  <Icon as={item.icon} size={16} color={isSelected ? "foreground" : "muted"} />
                ) : null}
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={BODY_MAX_FONT_SCALE}
                  className={[
                    "font-body-medium text-sm",
                    isSelected ? "text-foreground" : "text-muted",
                  ].join(" ")}
                >
                  {item.label}
                </Text>
                {tone === "none" ? null : (
                  <View
                    className={[
                      "h-5 min-w-5 items-center justify-center rounded-full px-1.5",
                      tone === "actionable" ? "bg-grass-volt" : "bg-default",
                    ].join(" ")}
                  >
                    <Text
                      maxFontSizeMultiplier={BODY_MAX_FONT_SCALE}
                      className={[
                        "font-body-medium text-xs",
                        tone === "actionable" ? "text-chalk" : "text-foreground",
                      ].join(" ")}
                    >
                      {item.count}
                    </Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Select
          isDisabled={isDisabled}
          value={chosen ? { value: chosen.id, label: chosen.label } : undefined}
          onValueChange={(o) => {
            const picked = Array.isArray(o) ? o[0] : o;
            if (picked) choose(picked.value as K);
          }}
        >
          <Select.Trigger testID={testID} accessibilityLabel={label} accessibilityHint={hint}>
            <Select.Value placeholder={label ?? ""} className="font-body-medium" />
            <Select.TriggerIndicator />
          </Select.Trigger>
          <Select.Portal>
            <Select.Overlay />
            <Select.Content presentation="popover" width="trigger">
              {items.map((i) => (
                <Select.Item
                  key={i.id}
                  value={i.id}
                  label={i.label}
                  accessibilityLabel={i.accessibilityLabel}
                  testID={i.testID}
                />
              ))}
            </Select.Content>
          </Select.Portal>
        </Select>
      )}
    </View>
  );
}
