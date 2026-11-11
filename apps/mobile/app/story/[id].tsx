import { useTrack } from "@academorix/analytics/native";
import { isStoryAvailable, STORY_INTERVAL_MS } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { Button } from "heroui-native";
import { X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  AppState,
  BackHandler,
  I18nManager,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import {
  cancelAnimation,
  Easing,
  runOnJS,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useReducedMotion } from "@/lib/motion";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { usePrimerOffer } from "@/components/notifications/push-primer";
import { ProgressBars } from "@/components/story/progress-bars";
import { Icon } from "@/components/ui/icon";
import { useI18n, useScript } from "@/lib/i18n";
import { routeOn } from "@/lib/modules";
import { arabicTextStyle } from "@/lib/typography";
import { STAND_IN_ICONS, illustrationFor } from "@/walkthroughs/illustrations";
import { Illustration as BrandIllustration } from "@/components/brand/illustration";
import { FIRST_TAB_STORIES, MOBILE_STORIES } from "@/walkthroughs/stories";
import { useStories } from "@/walkthroughs/use-stories";

/*
 * The Story Screen (spec 053 Requirement 5): a full-screen story with a progress bar per slide,
 * a 5 s auto-advance, press-and-hold to pause, tap the leading / trailing third (mirrored in
 * RTL), horizontal swipe, swipe down or the cross to skip. No auto-advance under VoiceOver or
 * TalkBack, while the text is being scrolled or the app is in the background.
 */

type Trigger = "first_visit" | "settings";
type Advance = "auto" | "tap" | "swipe" | "button" | "a11y";

export default function StoryScreen() {
  const { id, trigger: rawTrigger } = useLocalSearchParams<{ id: string; trigger?: string }>();
  const trigger: Trigger = rawTrigger === "first_visit" ? "first_visit" : "settings";
  const { t } = useI18n();
  const script = useScript();
  const track = useTrack();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const { enabled, viewer, markSeen } = useStories();
  const offerPrimer = usePrimerOffer();

  const story = id ? MOBILE_STORIES.get(id) : undefined;
  const available = !!story && enabled && isStoryAvailable(MOBILE_STORIES, story, viewer);
  const count = story?.slides.length ?? 1;

  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const [background, setBackground] = useState(false);
  const [screenReader, setScreenReader] = useState(false);
  const progress = useSharedValue(0);
  const finished = useRef(false);
  const startedAt = useRef(Date.now());
  const movedByPerson = useRef(false);
  const lastIndex = useRef(0);

  // A story that is off, or not for this person, never shows content (deep links, stale pushes).
  useEffect(() => {
    if (!available) router.back();
  }, [available]);

  useEffect(() => {
    if (!story || !available) return;
    track("story_shown", {
      story_id: story.id,
      surface: "mobile",
      trigger,
      version: story.version,
      slide_count: story.slides.length,
    });
    // Once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id, available]);

  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setScreenReader);
    const sub = AccessibilityInfo.addEventListener("screenReaderChanged", setScreenReader);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setBackground(s !== "active"));
    return () => sub.remove();
  }, []);

  const last = index === count - 1;

  const finish = useCallback(
    (outcome: "completed" | "skipped", method: "skip" | "close" | "swipe_down" | "done") => {
      if (!story || finished.current) return;
      finished.current = true;
      markSeen.mutate({ storyId: story.id, version: story.version, outcome });
      if (outcome === "completed")
        track("story_completed", {
          story_id: story.id,
          surface: "mobile",
          trigger,
          version: story.version,
          seconds: Math.round((Date.now() - startedAt.current) / 1000),
        });
      else
        track("story_skipped", {
          story_id: story.id,
          surface: "mobile",
          trigger,
          slide_index: index,
          method: method === "done" ? "skip" : method,
        });
      router.back();
      // The first story of a persona's first tab offers the push primer once (Requirement 9.3).
      if (outcome === "completed" && trigger === "first_visit" && FIRST_TAB_STORIES.has(story.id))
        setTimeout(() => void offerPrimer("story"), 500);
    },
    [story, index, trigger, track, markSeen, offerPrimer],
  );

  const go = useCallback(
    (to: number, advance: Advance) => {
      if (!story || to < 0 || finished.current) return;
      if (to >= count) return;
      movedByPerson.current = advance !== "auto";
      setIndex(to);
      if (advance !== "auto") void Haptics.selectionAsync();
      track("story_slide_viewed", {
        story_id: story.id,
        surface: "mobile",
        slide_index: to,
        advance: advance === "button" ? "button" : advance,
      });
    },
    [story, count, track],
  );

  const auto = useCallback(() => go(lastIndex.current + 1, "auto"), [go]);

  // The timer: fills the current bar over STORY_INTERVAL_MS, then moves on. It does not run on
  // the last slide, while held or scrolled, in the background, or under a screen reader.
  const playing = available && !last && !held && !scrolling && !background && !screenReader;
  useEffect(() => {
    if (lastIndex.current !== index) {
      lastIndex.current = index;
      progress.value = 0;
      if (movedByPerson.current && story)
        AccessibilityInfo.announceForAccessibility(t(story.slides[index]!.title));
    }
    if (last) progress.value = 1;
    if (!playing) {
      cancelAnimation(progress);
      return;
    }
    progress.value = withTiming(
      1,
      { duration: (1 - progress.value) * STORY_INTERVAL_MS, easing: Easing.linear },
      (done) => {
        if (done) runOnJS(auto)();
      },
    );
    return () => cancelAnimation(progress);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, playing, last]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      finish("skipped", "close");
      return true;
    });
    return () => sub.remove();
  }, [finish]);

  const rtl = I18nManager.isRTL;
  const step = (dir: 1 | -1, advance: Advance) => {
    if (dir === 1 && last) return;
    go(index + dir, advance);
  };
  // "Trailing" is the right edge in LTR and the left edge in RTL.
  const onTap = (x: number) => {
    if (x < width / 3) step(rtl ? 1 : -1, "tap");
    else if (x > (2 * width) / 3) step(rtl ? -1 : 1, "tap");
  };
  const gesture = Gesture.Race(
    Gesture.Pan()
      .activeOffsetX([-24, 24])
      .activeOffsetY([-24, 24])
      .onEnd((e) => {
        if (Math.abs(e.translationY) > Math.abs(e.translationX)) {
          if (e.translationY > 80) runOnJS(finish)("skipped", "swipe_down");
        } else if (Math.abs(e.translationX) > 60) {
          // A swipe toward the leading edge goes forward (mirrored in RTL).
          const forward = rtl ? e.translationX > 0 : e.translationX < 0;
          runOnJS(step)(forward ? 1 : -1, "swipe");
        }
      }),
    Gesture.LongPress()
      .minDuration(200)
      .onStart(() => runOnJS(setHeld)(true))
      .onFinalize(() => runOnJS(setHeld)(false)),
    Gesture.Tap().onEnd((e, ok) => {
      if (ok) runOnJS(onTap)(e.x);
    }),
  );

  if (!story || !available) return <View className="flex-1 bg-background" />;

  const slide = story.slides[index]!;
  const cta =
    slide.cta && routeOn(slide.cta.kind === "route" ? slide.cta.href : "") ? slide.cta : null;
  const title = t(slide.title);
  const body = t(slide.body);
  const art = illustrationFor(slide.illustration);

  const runCta = () => {
    if (!cta || cta.kind !== "route") return;
    track("story_cta_tapped", {
      story_id: story.id,
      surface: "mobile",
      cta_id: cta.id,
      cta_kind: "route",
    });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    finish("completed", "done");
    // Once the story has closed, open the real destination.
    setTimeout(() => router.navigate(cta.href as Href), 50);
  };

  return (
    <GestureHandlerRootView className="flex-1 bg-background" testID="story.root">
      <View
        className="flex-row items-center gap-3 px-4 pb-2"
        style={{ paddingTop: insets.top + 8 }}
      >
        <ProgressBars count={count} current={index} progress={progress} steps={reduceMotion} />
        <Pressable
          testID="story.skip"
          accessibilityRole="button"
          accessibilityLabel={t("mobile.story.skip")}
          hitSlop={8}
          onPress={() => finish("skipped", "skip")}
          className="size-11 items-center justify-center"
        >
          <Icon as={X} size={24} />
        </Pressable>
      </View>

      <GestureDetector gesture={gesture}>
        <View
          className="flex-1 gap-6 px-6 pt-6"
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t("mobile.story.slide", {
            n: index + 1,
            total: count,
            title,
            body,
          })}
          accessibilityActions={[
            { name: "increment", label: t("mobile.story.next") },
            { name: "decrement", label: t("mobile.story.back") },
          ]}
          onAccessibilityAction={(e) =>
            step(e.nativeEvent.actionName === "increment" ? 1 : -1, "a11y")
          }
        >
          <View
            className={`aspect-[4/3] w-full max-w-[480px] items-center justify-center self-center rounded-xl ${art.kind === "art" ? "bg-surface" : "bg-accent-soft"}`}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {art.kind === "art" ? (
              <BrandIllustration name={art.name} width={240} />
            ) : (
              <Icon as={STAND_IN_ICONS[art.icon]} size={96} color="accent" strokeWidth={1.25} />
            )}
          </View>
          <Text
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="font-heading-bold text-3xl text-foreground"
            style={arabicTextStyle(script, 40)}
          >
            {title}
          </Text>
          <ScrollView
            className="flex-1"
            onScrollBeginDrag={() => setScrolling(true)}
            onScrollEndDrag={() => setScrolling(false)}
            onMomentumScrollEnd={() => setScrolling(false)}
          >
            <Text className="font-body text-lg text-muted" style={arabicTextStyle(script, 30)}>
              {body}
            </Text>
          </ScrollView>
        </View>
      </GestureDetector>

      <View className="gap-2 px-6" style={{ paddingBottom: insets.bottom + 16 }}>
        {last ? (
          <>
            {cta ? (
              <Button
                size="lg"
                onPress={runCta}
                testID="story.cta"
                accessibilityLabel={t(cta.label)}
              >
                <Button.Label className="font-body-semibold">{t(cta.label)}</Button.Label>
              </Button>
            ) : null}
            <Button
              size="lg"
              variant={cta ? "ghost" : "primary"}
              onPress={() => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                finish("completed", "done");
              }}
              testID="story.done"
              accessibilityLabel={t("mobile.story.done")}
            >
              <Button.Label className="font-body-semibold">{t("mobile.story.done")}</Button.Label>
            </Button>
          </>
        ) : (
          <Button
            size="lg"
            variant="secondary"
            onPress={() => step(1, "button")}
            testID="story.next"
            accessibilityLabel={t("mobile.story.next")}
          >
            <Button.Label className="font-body-semibold">{t("mobile.story.next")}</Button.Label>
          </Button>
        )}
      </View>
    </GestureHandlerRootView>
  );
}
