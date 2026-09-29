import type { ReactNode } from "react";
import { useWindowDimensions, View, type ViewStyle } from "react-native";

import { breakpointFor, isWideBreakpoint, masterPaneWidth, type Breakpoint } from "@/lib/layout";

/**
 * Adaptive layout for tablets (iPad, Android tablets, foldables). Everything keys on the
 * window WIDTH (lib/layout.ts), so an iPad in Slide Over gets the phone layout and the
 * compact branch of every primitive below renders exactly what the phone always rendered.
 */

/** The current width class; re-renders on rotation, Split View and Stage Manager resizes. */
export function useBreakpoint(): Breakpoint {
  const { width } = useWindowDimensions();
  return breakpointFor(width);
}

/** True when two panes fit side by side (width ≥ 600). */
export function useIsWide(): boolean {
  return isWideBreakpoint(useBreakpoint());
}

/**
 * Master/detail. Compact: only `master` (the phone screen, which pushes detail as a route).
 * Wide: `master` in a fixed-width column on the leading side, `detail` filling the rest,
 * separated by a hairline. Each pane owns its own scrolling.
 *
 * Not HeroUI Pro's `SplitView`, which stacks two panes vertically around a draggable divider;
 * this is the iPad side-by-side layout Pro has no component for.
 */
export function MasterDetail({ master, detail }: { master: ReactNode; detail: ReactNode }) {
  const { width } = useWindowDimensions();
  if (!isWideBreakpoint(breakpointFor(width))) return master;
  return (
    <View className="flex-1 flex-row bg-background">
      <View style={{ width: masterPaneWidth(width) }} className="border-e border-border">
        {master}
      </View>
      <View className="flex-1">{detail}</View>
    </View>
  );
}

/**
 * Two content columns inside a scrolling Screen. Compact: renders `start` then `end` as
 * siblings — identical to writing them inline, so the phone layout does not change. Wide:
 * two equal columns (`start` on the reading side), each keeping the Screen's 24px vertical rhythm.
 */
export function TwoColumn({ start, end }: { start: ReactNode; end: ReactNode }) {
  const wide = useIsWide();
  if (!wide)
    return (
      <>
        {start}
        {end}
      </>
    );
  return (
    <View className="flex-row items-start gap-6">
      <View className="flex-1 gap-6">{start}</View>
      <View className="flex-1 gap-6">{end}</View>
    </View>
  );
}

/**
 * `contentContainerStyle` for a Screen whose content should stay at a readable width on a
 * tablet (e.g. the player card, ~520 + the 16px gutters). Compact: undefined — unchanged.
 */
export function useReadableContentStyle(maxWidth = 552): ViewStyle | undefined {
  const wide = useIsWide();
  return wide ? { width: "100%", maxWidth, alignSelf: "center" } : undefined;
}

/** Placeholder for an empty detail pane ("Select a session", …). */
export function DetailPlaceholder({ children }: { children: ReactNode }) {
  return <View className="flex-1 items-center justify-center bg-background p-8">{children}</View>;
}
