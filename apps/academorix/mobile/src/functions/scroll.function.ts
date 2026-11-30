/**
 * Vertical scroll behaviour for full-screen bodies. Pure: no React Native import, so it is
 * unit-testable in node (lib/scroll.test.ts).
 *
 * iOS `ScrollView` defaults `alwaysBounceVertical` to true, so a screen whose content fits still
 * rubber-bands as if there were more below. Content that overflows scrolls (and bounces at its
 * ends) either way; the only screen that must bounce while its content fits is one with
 * pull-to-refresh, because that drag is the refresh gesture. Android needs nothing: its default
 * `overScrollMode="auto"` only allows over-scroll when the content is taller than the view.
 *
 * Spread it before a screen's own props so a caller can still override it.
 */
export function verticalScrollProps({ refreshable = false }: { refreshable?: boolean } = {}): {
  alwaysBounceVertical: boolean;
} {
  return { alwaysBounceVertical: refreshable };
}
