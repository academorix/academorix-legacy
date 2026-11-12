import * as Haptics from "@/lib/haptics";
import { Stack } from "expo-router";
import { Segment } from "heroui-native-pro";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { Platform } from "react-native";

/*
 * Bottom toolbar for list screens (row 4.23). iOS: a `Stack.Toolbar placement="bottom"` holding a
 * filter Menu (and optional bulk actions). Android has no bottom toolbar, so the same options
 * render as a HeroUI Pro `Segment` in the list header (`FilterSegment`). A screen calls both and
 * each draws only on its own platform; the screen owns the state.
 */

type SFSymbol = Extract<ComponentProps<typeof Stack.Toolbar.Menu>["icon"], string>;

export interface FilterOption<T extends string> {
  value: T;
  label: string;
}

export const bottomToolbarOn = Platform.OS === "ios";

/** iOS: the filter menu (+ `children`, e.g. a bulk-action menu) in the bottom toolbar. */
export function filterToolbar<T extends string>({
  sf = "line.3.horizontal.decrease.circle",
  title,
  options,
  value,
  onChange,
  children,
}: {
  sf?: SFSymbol;
  /** Accessible name of the menu ("Filter orders by status"). */
  title: string;
  options: readonly FilterOption<T>[];
  value: T;
  onChange: (v: T) => void;
  children?: ReactNode;
}): ReactElement | null {
  if (!bottomToolbarOn) return null;
  const current = options.find((o) => o.value === value) ?? options[0];
  return (
    <Stack.Toolbar placement="bottom">
      <Stack.Toolbar.Menu icon={sf} title={title} accessibilityLabel={title}>
        <Stack.Toolbar.Label>{current?.label ?? title}</Stack.Toolbar.Label>
        {options.map((o) => (
          <Stack.Toolbar.MenuAction
            key={o.value}
            isOn={value === o.value}
            onPress={() => {
              void Haptics.selectionAsync();
              onChange(o.value);
            }}
          >
            {o.label}
          </Stack.Toolbar.MenuAction>
        ))}
      </Stack.Toolbar.Menu>
      {children ? <Stack.Toolbar.Spacer /> : null}
      {children}
    </Stack.Toolbar>
  );
}

/** Android (and web): the same options as a Pro Segment. Draws nothing on iOS. */
export function FilterSegment<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly FilterOption<T>[];
  value: T;
  onChange: (v: T) => void;
}) {
  if (bottomToolbarOn) return null;
  return (
    <Segment value={value} onValueChange={(v: string) => onChange(v as T)}>
      <Segment.Group>
        <Segment.ScrollView>
          <Segment.Indicator />
          {options.map((o) => (
            <Segment.Item key={o.value} value={o.value}>
              <Segment.Label className="font-body-semibold">{o.label}</Segment.Label>
            </Segment.Item>
          ))}
        </Segment.ScrollView>
      </Segment.Group>
    </Segment>
  );
}
