import * as Haptics from "@/src/functions/haptics.function";
import { Stack } from "expo-router";
import { SegmentedControl } from "@/src/components/ui/segmented-control";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { Platform } from "react-native";

/*
 * Bottom toolbar for list screens (row 4.23). iOS: a `Stack.Toolbar placement="bottom"` holding a
 * filter Menu (and optional bulk actions). Android has no bottom toolbar, so the same options
 * render as the one `SegmentedControl` (ui.md 5g.17) in the list header (`FilterSegment`). A
 * screen calls both and each draws only on its own platform; the screen owns the state.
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

/** Android (and web): the same options as the SegmentedControl. Draws nothing on iOS. */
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
    <SegmentedControl<T>
      selectedKey={value}
      onSelectionChange={onChange}
      items={options.map((o) => ({ id: o.value, label: o.label }))}
    />
  );
}
