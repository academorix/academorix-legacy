import type { Answers } from "@academorix/api";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { Button, ListGroup } from "heroui-native";
import { Check } from "lucide-react-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  findNodeHandle,
  ScrollView,
  Text,
  View,
  type ViewInstance,
} from "react-native";
import Animated, { FadeIn, FadeOut, SlideInLeft, SlideInRight } from "react-native-reanimated";
import { useReducedMotion } from "@/src/components/motion/motion";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { Illustration, type SpotName } from "@/src/components/brand/illustration";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";

/*
 * The journey frame shared by every coded journey on the app (`src/app/onboarding.tsx`): the
 * progress bar with "Finish later", the slide transition (off under reduced motion), the step
 * shell (a title that takes accessibility focus, Continue / Back / Skip) and the option row.
 */

export const str = (a: Answers | null, k: string): string | null =>
  a && typeof a[k] === "string" ? (a[k] as string) : null;
export const bool = (a: Answers | null, k: string): boolean | null =>
  a && typeof a[k] === "boolean" ? (a[k] as boolean) : null;

export function leave() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

// --- frame ------------------------------------------------------------------------------------

export interface Nav {
  index: number;
  total: number;
  offline: boolean;
  back: (() => void) | null;
  skip: () => Promise<void>;
  finishLater: () => Promise<void>;
  /** Maestro testID prefix (`arrival` → `arrival.continue`, `arrival.skip`); none = no ids. */
  testID?: string;
}
export interface StepCtx {
  answers: Answers | null;
  setAnswers: (a: Answers) => void;
  complete: (a: Answers) => Promise<void>;
  writeKey: (record: string) => string;
}

export function Transition({ dir, children }: { dir: 1 | -1; children: ReactNode }) {
  const reduce = useReducedMotion();
  const entering = reduce
    ? undefined
    : (dir === 1 ? SlideInRight : SlideInLeft).springify().damping(22).stiffness(220);
  return (
    <Animated.View
      entering={entering ?? FadeIn.duration(0)}
      exiting={reduce ? undefined : FadeOut.springify().damping(24)}
      style={{ flex: 1 }}
    >
      {children}
    </Animated.View>
  );
}

export function Progress({ nav }: { nav: Nav }) {
  const { t } = useI18n();
  return (
    <View className="gap-2 px-5 pb-2 pt-3">
      <View className="flex-row items-center justify-between">
        <Text
          className="font-body text-xs text-muted"
          accessibilityLabel={t("mobile.onb.stepOf", { step: nav.index + 1, total: nav.total })}
        >
          {t("mobile.onb.stepOf", { step: nav.index + 1, total: nav.total })}
        </Text>
        <PressableScale
          testID={`${nav.testID ?? "onboarding"}.finishLater`}
          accessibilityRole="button"
          accessibilityLabel={t("mobile.onb.finishLater")}
          className="min-h-11 justify-center px-1"
          hitSlop={12}
          onPress={() => void nav.finishLater()}
        >
          <Text className="font-body-semibold text-sm text-accent">
            {t("mobile.onb.finishLater")}
          </Text>
        </PressableScale>
      </View>
      <View
        className="flex-row gap-1.5"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {Array.from({ length: nav.total }, (_, i) => (
          <View
            key={i}
            className={`h-1 flex-1 rounded-full ${i <= nav.index ? "bg-accent" : "bg-surface-secondary"}`}
          />
        ))}
      </View>
      {nav.offline ? (
        <Text className="font-body text-xs text-warning" accessibilityLiveRegion="polite">
          {t("mobile.onb.offline")}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * One step: the accent tone pool behind the top (the first screen of a flow opens on one; the slide
 * between steps is the journey's own transition, so the blocks do not also rise), the illustration,
 * a title that takes accessibility focus, the body, the actions.
 */
export function StepShell({
  nav,
  title,
  subtitle,
  children,
  onContinue,
  continueLabel,
  canContinue = true,
  skippable = true,
  illustration = "empty-week",
}: {
  nav: Nav;
  illustration?: SpotName;
  title: string;
  subtitle?: string;
  children?: ReactNode;
  onContinue: () => Promise<void>;
  continueLabel?: string;
  canContinue?: boolean;
  skippable?: boolean;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const titleRef = useRef<ViewInstance>(null);
  const [busy, setBusy] = useState<"continue" | "skip" | null>(null);

  useEffect(() => {
    const node = titleRef.current ? findNodeHandle(titleRef.current) : null;
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, []);

  async function run(kind: "continue" | "skip", fn: () => Promise<void>) {
    setBusy(kind);
    try {
      await fn();
      if (kind === "continue") void Haptics.selectionAsync();
    } catch (e) {
      toastFailure(toast, t("mobile.onb.error"), e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <View className="flex-1">
      <ToneGlow testID={nav.testID ? `${nav.testID}.glow` : "onboarding.glow"} height={240} />
      <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-6 pt-4">
        <View className="items-center">
          <Illustration name={illustration} width={168} />
        </View>
        <View className="gap-2">
          <View ref={titleRef} accessible accessibilityRole="header">
            <Title>{title}</Title>
          </View>
          {subtitle ? <Text className="font-body text-base text-muted">{subtitle}</Text> : null}
        </View>
        {children}
      </ScrollView>
      <View className="gap-2 border-t border-separator px-5 pb-2 pt-3">
        <Button
          size="lg"
          testID={nav.testID ? `${nav.testID}.continue` : "onboarding.next"}
          isDisabled={!canContinue || Boolean(busy)}
          onPress={() => void run("continue", onContinue)}
        >
          {busy === "continue" ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {continueLabel ?? t("mobile.onb.continue")}
          </Button.Label>
        </Button>
        <View className="flex-row gap-2">
          {nav.back ? (
            <Button
              className="flex-1"
              variant="ghost"
              testID={nav.testID ? `${nav.testID}.back` : "onboarding.back"}
              accessibilityLabel={t("mobile.onb.back")}
              isDisabled={Boolean(busy)}
              onPress={nav.back}
            >
              <Button.Label className="font-body-semibold">{t("mobile.onb.back")}</Button.Label>
            </Button>
          ) : null}
          {skippable ? (
            <Button
              className="flex-1"
              variant="ghost"
              testID={nav.testID ? `${nav.testID}.skip` : "onboarding.skip"}
              isDisabled={Boolean(busy)}
              onPress={() => void run("skip", nav.skip)}
            >
              <Button.Label className="font-body-semibold">{t("mobile.onb.skip")}</Button.Label>
            </Button>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** A selectable row (radio semantics) inside a ListGroup. */
export function OptionRow({
  title,
  description,
  selected,
  onPress,
  leading,
  disabled,
  suffix,
  testID,
}: {
  testID?: string;
  title: string;
  description?: string;
  selected: boolean;
  onPress?: () => void;
  leading?: ReactNode;
  disabled?: boolean;
  suffix?: ReactNode;
}) {
  return (
    <ListGroup.Item
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled: Boolean(disabled) }}
      accessibilityLabel={description ? `${title}. ${description}` : title}
      disabled={disabled}
      onPress={() => {
        if (disabled) return;
        void Haptics.selectionAsync();
        onPress?.();
      }}
    >
      {leading ? <ListGroup.ItemPrefix>{leading}</ListGroup.ItemPrefix> : null}
      <ListGroup.ItemContent>
        <ListGroup.ItemTitle className={`font-body-semibold ${disabled ? "text-muted" : ""}`}>
          {title}
        </ListGroup.ItemTitle>
        {description ? (
          <ListGroup.ItemDescription className="font-body">{description}</ListGroup.ItemDescription>
        ) : null}
      </ListGroup.ItemContent>
      <ListGroup.ItemSuffix>
        {suffix ?? (selected ? <Icon as={Check} size={20} color="accent" /> : null)}
      </ListGroup.ItemSuffix>
    </ListGroup.Item>
  );
}
