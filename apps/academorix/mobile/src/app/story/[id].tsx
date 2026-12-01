import { useTrack } from "@academorix/analytics/native";
import type { BrandIllustrationName } from "@academorix/brand/illustrations";
import { isStoryAvailable, slideWords, STORY_INTERVAL_MS } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { Button } from "heroui-native";
import { X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  AppState,
  BackHandler,
  I18nManager,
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
import { useReducedMotion } from "@/src/components/motion/motion";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { usePrimerOffer } from "@/src/components/notifications/push-primer";
import { ProgressBars } from "@/src/components/story/progress-bars";
import { ChromeIconButton } from "@/src/components/story/chrome";
import { AlwaysDark } from "@/src/components/story/dark";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n, useScript } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { routeOn } from "@/src/functions/modules.function";
import { arabicTextStyle } from "@/src/functions/typography.function";
import { illustrationFor } from "@/src/components/walkthroughs/story-art";
import { Illustration as BrandIllustration } from "@/src/components/brand/illustration";
import { FIRST_TAB_STORIES } from "@/src/components/walkthroughs/stories";
import { useStories } from "@/src/components/walkthroughs/use-stories";

/*
 * The Story Screen (spec 053 Requirement 5), always dark: a full-screen story with a progress bar per slide,
 * a 5 s auto-advance, press-and-hold to pause, tap the leading / trailing third (mirrored in
 * RTL), horizontal swipe, swipe down or the cross to skip. No auto-advance under VoiceOver or
 * TalkBack, while the text is being scrolled or the app is in the background.
 */

type Trigger = "first_visit" | "settings";
type Advance = "auto" | "tap" | "swipe" | "button" | "a11y";

export default function StoryScreen() {
  return (
    <AlwaysDark>
      <StoryScreenBody />
    </AlwaysDark>
  );
}

function StoryScreenBody() {
  const { id, trigger: rawTrigger } = useLocalSearchParams<{ id: string; trigger?: string }>();
  const trigger: Trigger = rawTrigger === "first_visit" ? "first_visit" : "settings";
  const { t } = useI18n();
  const script = useScript();
  const track = useTrack();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const { enabled, viewer, markSeen, catalogue } = useStories();
  const offerPrimer = usePrimerOffer();

  const story = id ? catalogue.get(id) : undefined;
  const available = !!story && enabled && isStoryAvailable(catalogue, story, viewer);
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

  if (!story || !available) return <View className="flex-1 bg-night" />;

  const slide = story.slides[index]!;
  const cta =
    slide.cta && routeOn(slide.cta.kind === "route" ? slide.cta.href : "") ? slide.cta : null;
  // A platform tour's slide carries its own words and picture; a code story's come from the catalogues.
  const words = slideWords(slide, (k) => t(k as AcademorixMessageKey));
  const title = words.title;
  const body = words.body;
  const art =
    (slide.picture as BrandIllustrationName | undefined) ?? illustrationFor(slide.illustration);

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
    <GestureHandlerRootView className="flex-1 bg-night" testID="story.root">
      <ToneGlow height={320} />
      <View
        className="flex-row items-center gap-3 px-4 pb-2"
        style={{ paddingTop: insets.top + 8 }}
      >
        <ProgressBars count={count} current={index} progress={progress} steps={reduceMotion} />
        <ChromeIconButton
          testID="story.skip"
          icon={X}
          label={t("mobile.story.skip")}
          onPress={() => finish("skipped", "skip")}
        />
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
            className="aspect-[4/3] w-full max-w-[480px] items-center justify-center self-center overflow-hidden rounded-xl border border-chalk/10 bg-ink/40"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <BrandIllustration name={art} width={240} />
          </View>
          <Text
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="font-heading-bold text-3xl text-chalk"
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
            <Text className="font-body text-lg text-chalk/80" style={arabicTextStyle(script, 30)}>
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
                accessibilityLabel={cta.text ?? t(cta.label)}
              >
                <Button.Label className="font-body-semibold">
                  {cta.text ?? t(cta.label)}
                </Button.Label>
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
