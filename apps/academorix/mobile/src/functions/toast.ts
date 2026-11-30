import { useToast as useHeroToast } from "heroui-native";
import { useMemo } from "react";
import { AccessibilityInfo } from "react-native";

import { withToastRules } from "@academorix/ui/feedback";

type Toaster = ReturnType<typeof useHeroToast>["toast"];
type ShowOptions = Parameters<Toaster["show"]>[0];

/** What VoiceOver / TalkBack reads for a toast: its label and description, or nothing for a custom one. */
export function toastAnnouncement(options: ShowOptions): string | null {
  if (typeof options === "string") return options || null;
  if (options.component) return null;
  const text = [options.label, options.description].filter(Boolean).join(". ");
  return text || null;
}

/**
 * `useToast` from heroui-native, plus a screen-reader announcement: its toast is an overlay that
 * VoiceOver never focuses, so without this a blind user misses every result and error (spec 050).
 * It also fills in each toast's duration from its variant and action (`@academorix/ui/feedback`, ui.md 5g.8)
 * unless the caller passes its own. Screens import this one, never heroui-native's directly.
 */
export function useToast(): ReturnType<typeof useHeroToast> {
  const hero = useHeroToast();
  const toast = useMemo<Toaster>(
    () => ({
      ...hero.toast,
      show: (options) => {
        const text = toastAnnouncement(options);
        if (text) AccessibilityInfo.announceForAccessibility(text);
        return hero.toast.show(withToastRules(options as never) as ShowOptions);
      },
    }),
    [hero.toast],
  );
  return { ...hero, toast };
}
