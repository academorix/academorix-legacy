import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Pause, Play } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Pressable, Text, View } from "react-native";

import type { PictoName } from "@/src/components/brand/pictogram";
import { Icon } from "@/src/components/ui/icon";
import { useT } from "@/src/components/i18n/i18n";

/*
 * The Tip Line (spec 044, Requirement 3.7) — the app's one-column replacement for the console's
 * brand-panel carousel: the same slides' titles and copy, no images, a new one every 7 seconds.
 * It stops for good once the person touches the form (`stopped`), on its own pause button
 * (WCAG 2.2.2), and never moves while the system asks for reduced motion. Rotation isn't read
 * out (no live region): it is supplementary.
 */

export const TIP_SLIDES: readonly {
  id: string;
  title: AcademorixMessageKey;
  body: AcademorixMessageKey;
  /** The tablet Brand Panel's mark for the slide (decorative; the copy carries the meaning). */
  pictogram: PictoName;
}[] = [
  {
    id: "family",
    title: "auth.slide.family.title", // i18n-ignore: catalog key
    body: "auth.slide.family.body",
    pictogram: "guardian",
  },
  {
    id: "coach",
    title: "auth.slide.coach.title", // i18n-ignore: catalog key
    body: "auth.slide.coach.body",
    pictogram: "attendance",
  },
  {
    id: "front_desk",
    title: "auth.slide.frontDesk.title", // i18n-ignore: catalog key
    body: "auth.slide.frontDesk.body",
    pictogram: "athlete",
  },
  {
    id: "owner",
    title: "auth.slide.owner.title", // i18n-ignore: catalog key
    body: "auth.slide.owner.body",
    pictogram: "report",
  },
];

/** Time between slides — shared by the Tip Line and the tablet Brand Panel. */
export const TIP_INTERVAL_MS = 7_000;

export function TipLine({ stopped }: { stopped: boolean }) {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => sub.remove();
  }, []);

  const moving = !stopped && !paused && !reduceMotion;
  useEffect(() => {
    if (!moving) return;
    const id = setTimeout(() => setIndex((i) => (i + 1) % TIP_SLIDES.length), TIP_INTERVAL_MS);
    return () => clearTimeout(id);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `index` is the trigger: each new tip starts its own timer
  }, [moving, index]);

  const slide = TIP_SLIDES[index]!;
  return (
    <View
      accessibilityLabel={t("mobile.auth.tipsLabel")}
      className="flex-row items-start gap-3 rounded-md border border-border bg-surface p-4"
    >
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">{t(slide.title)}</Text>
        <Text className="font-body text-sm leading-5 text-muted">{t(slide.body)}</Text>
      </View>
      {stopped || reduceMotion ? null : (
        <Pressable
          accessibilityLabel={t(paused ? "mobile.auth.playTips" : "mobile.auth.pauseTips")}
          accessibilityRole="button"
          className="size-11 items-center justify-center"
          hitSlop={6}
          onPress={() => setPaused((p) => !p)}
        >
          <Icon as={paused ? Play : Pause} color="muted" size={16} />
        </Pressable>
      )}
    </View>
  );
}
