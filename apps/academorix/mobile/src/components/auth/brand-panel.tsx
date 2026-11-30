import { Button } from "heroui-native";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, Pressable, Text, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useReducedMotion } from "@/src/components/motion/motion";

import { Pictogram } from "@/src/components/brand/pictogram";
import { SpeedBar } from "@/src/components/brand/speed-bar";
import { SportSurface } from "@/src/components/brand/sport-surface";
import { Icon } from "@/src/components/ui/icon";
import { useT } from "@/src/components/i18n/i18n";

import { TIP_INTERVAL_MS, TIP_SLIDES } from "./tip-line";

/*
 * The tablet Brand Panel (spec 044, Requirement 3) — the app's counterpart of the console's
 * carousel beside the form: the same slides and copy keys as the phone's Tip Line, shown large on
 * an inset, rounded stage with the brand's surface texture.
 *
 *   - advances every 7 s; holds while the person works in the form (`held`), on its own pause
 *     button (WCAG 2.2.2), and never moves under reduced motion (3.5);
 *   - previous / next / pause and one dot per slide, each a labelled button;
 *   - a change the person made is announced (title only); automatic rotation is not (3.6);
 *   - right-to-left needs no special case: the row order follows the layout direction and the
 *     chevrons mirror.
 */
export function BrandPanel({ held }: { held: boolean }) {
  const t = useT();
  const reduceMotion = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = TIP_SLIDES.length;
  const moving = !held && !paused && !reduceMotion && count > 1;

  useEffect(() => {
    if (!moving) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % count), TIP_INTERVAL_MS);
    return () => clearInterval(id);
  }, [moving, count]);

  const slide = TIP_SLIDES[index % count]!;
  const go = (next: number) => {
    const i = (next + count) % count;
    setIndex(i);
    AccessibilityInfo.announceForAccessibility(t(TIP_SLIDES[i]!.title));
  };

  return (
    <View
      accessibilityLabel={t("auth.frame.panel")}
      className="flex-1 overflow-hidden rounded-[28px] border border-border bg-surface"
    >
      <SportSurface pattern="pitch" opacity={0.55} />
      <View className="flex-1 justify-between gap-8 px-10 py-10" style={{ maxWidth: 680 }}>
        <View className="flex-row items-center gap-3">
          <SpeedBar width={6} height={16} />
          <Text className="font-body-semibold text-sm text-muted">{t("auth.panel.kicker")}</Text>
        </View>

        <View accessibilityLabel={t("auth.carousel.label")} className="flex-1 justify-center">
          <Animated.View
            key={slide.id}
            accessibilityLabel={t("auth.carousel.slideOf", { n: index + 1, total: count })}
            className="gap-6"
            entering={reduceMotion ? undefined : FadeIn.springify().damping(20)}
            exiting={reduceMotion ? undefined : FadeOut.springify().damping(20)}
          >
            <View className="size-16 items-center justify-center rounded-2xl bg-background">
              <Pictogram name={slide.pictogram} size={32} color="link" />
            </View>
            <Text
              accessibilityRole="header"
              className="font-display text-5xl uppercase leading-[52px] text-foreground"
            >
              {t(slide.title)}
            </Text>
            <Text className="font-body text-xl leading-8 text-muted" style={{ maxWidth: 520 }}>
              {t(slide.body)}
            </Text>
          </Animated.View>
        </View>

        {count > 1 ? (
          <View className="flex-row items-center gap-1">
            {reduceMotion ? null : (
              <ControlButton
                label={t(paused ? "auth.carousel.play" : "auth.carousel.pause")}
                onPress={() => setPaused((p) => !p)}
              >
                <Icon as={paused ? Play : Pause} color="foreground" size={16} />
              </ControlButton>
            )}
            <ControlButton label={t("auth.carousel.previous")} onPress={() => go(index - 1)}>
              <Icon as={ChevronLeft} mirror color="foreground" size={18} />
            </ControlButton>
            <ControlButton label={t("auth.carousel.next")} onPress={() => go(index + 1)}>
              <Icon as={ChevronRight} mirror color="foreground" size={18} />
            </ControlButton>
            <View className="ms-2 flex-row items-center">
              {TIP_SLIDES.map((s, i) => (
                <Pressable
                  key={s.id}
                  accessibilityLabel={t("auth.carousel.goTo", { n: i + 1, title: t(s.title) })}
                  accessibilityRole="button"
                  accessibilityState={{ selected: i === index }}
                  className="h-11 items-center justify-center px-1"
                  onPress={() => go(i)}
                >
                  <View
                    className={
                      i === index
                        ? "h-1.5 w-10 rounded-full bg-foreground"
                        : "size-1.5 rounded-full bg-muted"
                    }
                  />
                </Pressable>
              ))}
            </View>
            <Text
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              className="ms-auto font-body text-xs tabular-nums text-muted"
            >
              {String(index + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function ControlButton({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      isIconOnly
      size="sm"
      variant="secondary"
      accessibilityLabel={label}
      className="size-11"
      onPress={onPress}
    >
      {children}
    </Button>
  );
}
