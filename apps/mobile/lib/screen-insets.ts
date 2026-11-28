/**
 * Which safe-area edges a screen body (`Screen`, `ListScreen`) pads itself.
 *
 * iOS: none. The scroll view's `contentInsetAdjustmentBehavior="automatic"` already adds the
 * status bar (or the transparent large-title header) as a content inset, so the page scrolls
 * under the glass edge.
 *
 * Android: the top. `contentInsetAdjustmentBehavior` is iOS-only, and with edge-to-edge (default
 * from Android 15, targetSdk 35+) a screen without a native header starts at y = 0, under the
 * status bar. The native `SafeAreaView` measures how much of the view really overlaps the status
 * bar, so a screen under an opaque native header, a form sheet or the impersonation banner gets 0
 * and only a header-less screen (the home tabs' `AcademyHeader`) is pushed down.
 */
export function screenSafeEdges(os: string): readonly "top"[] {
  return os === "android" ? ["top"] : [];
}
