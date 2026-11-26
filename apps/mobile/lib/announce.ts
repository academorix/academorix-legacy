import { useEffect } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * What VoiceOver / TalkBack reads when an in-app sheet opens: its title, or nothing while it is
 * closed or untitled (spec 050). Exported for the unit test and for callers that announce by hand.
 */
export function sheetAnnouncement(open: boolean, title: string | null | undefined): string | null {
  if (!open) return null;
  const text = title?.trim();
  return text ? text : null;
}

/**
 * Reads an in-app sheet's title to VoiceOver / TalkBack when it opens, and again when its title
 * changes while open (a sheet that steps from a menu to a confirmation). HeroUI's `BottomSheet`
 * is a portal overlay that the screen reader does not move focus into on its own, so without
 * this a blind user hears nothing when it slides up (spec 050, "VoiceOver announcements for
 * toasts / errors / sheets"). Native `formSheet` routes need none: the OS announces those.
 */
export function useSheetAnnouncement(open: boolean, title: string | null | undefined): void {
  const text = sheetAnnouncement(open, title);
  useEffect(() => {
    if (text) AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
}
