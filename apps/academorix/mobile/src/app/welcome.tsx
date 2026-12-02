import type { AcademyBranding } from "@academorix/api";
import { useTrack } from "@academorix/analytics/native";
import * as Haptics from "@/src/functions/haptics.function";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { Button } from "heroui-native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  FlatList,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type ListViewToken,
} from "react-native";
import { useReducedMotion } from "@/src/components/motion/motion";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAcademyHint } from "@/src/components/auth/academy-hint";
import { CreateAcademy } from "@/src/components/auth/create-academy";
import { LaunchMark, Opening } from "@/src/components/onboarding/opening";
import { Illustration, type SpotName } from "@/src/components/brand/illustration";
import { useBrandMarkColor } from "@/src/components/brand/mark-color";
import { Wordmark } from "@/src/components/brand/wordmark";
import { LanguageButton } from "@/src/components/onboarding/language-picker";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import {
  academyLogoFor,
  academyLogoTile,
  workspaceSlugOf,
} from "@/src/functions/academy-address.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useT } from "@/src/components/i18n/i18n";
import { OPENING_BEATS } from "@/src/constants/opening-beats.constant";
import {
  decideOpening,
  openedByLink,
  openingPlan,
  welcomeSeenProps,
  welcomeSkippedProps,
  type OpeningEnd,
  type OpeningPlan,
} from "@/src/functions/opening-model.function";
import { useAppTheme } from "@/src/components/theme-runtime/theme-runtime";
import {
  hasSeenOpening,
  hasSeenWelcome,
  markOpeningSeen,
  markWelcomeSeen,
  readAcademyHint,
  rememberAcademyHint,
} from "@/src/functions/welcome-store.function";

const PAGES = [
  { key: "register", art: "welcome-register" },
  { key: "family", art: "welcome-family" },
  { key: "safety", art: "welcome-safety" },
] as const satisfies readonly { key: string; art: SpotName }[];

const viewable = { itemVisiblePercentThreshold: 60 };

/**
 * The welcome carousel (spec 057 V.32): three values, shown once before sign-in (and replayable from Settings →
 * Tours with `?replay=1`, signed in). The list is direction-agnostic: the page index comes from
 * viewability and moves with `scrollToIndex`, never a raw x offset, so RTL (page 1 at the right)
 * needs no special case. Programmatic scrolls do not animate with Reduce Motion on.
 *
 * The look (mobile revamp B1, `MobileArrivalSignIn` frames 1 and 2): the accent tone pool behind the
 * top (no academy is known yet, so no programme tone), each page's drawing, heading and words arriving
 * in order once (`Rise`), and a language chip beside Skip that opens the language sheet.
 *
 * Branded from the bootstrap hint: a link that opens the welcome with `?workspace=<slug>` (or
 * `?academy=<slug>`) names an academy; the slug is kept on the device and sent as the bootstrap
 * `workspace` hint, and the public branding it resolves (logo, name, "Powered by Academorix",
 * spec 057 §4.6) heads the carousel. Sign in then opens branded for the same academy. The hint is
 * only a hint: the server resolves it, and the tenant still comes from the session after sign-in.
 *
 * The first-open opening (ACA-2835, `components/onboarding/opening.tsx`) plays before page 1, once
 * per install, and page 1 mounts at its hand-off. Never on a replay, never on an install that has
 * left the welcome before (an update), and never when a link opened the app or the welcome (it
 * counts as skipped). `welcome_seen` / `welcome_skipped` reach analytics only after the analytics
 * yes, like every event.
 */
export default function Welcome() {
  const t = useT();
  const params = useLocalSearchParams<{ replay?: string; academy?: string; workspace?: string }>();
  const replaying = params.replay === "1";
  const linked = workspaceSlugOf(params.workspace ?? params.academy ?? "");
  const [stored, setStored] = useState<string | null>(null);
  useEffect(() => {
    if (replaying) return;
    if (linked) void rememberAcademyHint(linked);
    else void readAcademyHint().then(setStored);
  }, [replaying, linked]);
  // Signed in (a replay from Settings), the academy is the session's: no hint.
  const academy = useAcademyHint(replaying ? null : (linked ?? stored)).academy;
  const reduce = useReducedMotion();
  const track = useTrack();
  // The opening: "checking" while the install flag is read, then a plan to play or null.
  const [opening, setOpening] = useState<OpeningPlan | "checking" | null>(
    replaying ? null : "checking",
  );
  const decided = useRef(false);
  useEffect(() => {
    if (replaying || decided.current) return;
    decided.current = true;
    void Promise.all([hasSeenOpening(), hasSeenWelcome()]).then(([openingSeen, welcomeSeen]) => {
      const decision = decideOpening({
        openingSeen,
        welcomeSeen,
        replaying,
        linked: Boolean(linked) || openedByLink(),
      });
      if (decision === "none") return setOpening(null);
      // Once per install: marked as it starts, so a closed app never plays it again.
      void markOpeningSeen();
      if (decision === "skip-link") {
        track("welcome_skipped", welcomeSkippedProps("link", 0));
        return setOpening(null);
      }
      setOpening(
        openingPlan(OPENING_BEATS, { reducedMotion: reduce, haptics: Haptics.hapticsEnabled() }),
      );
    });
  }, [replaying, linked, reduce, track]);
  const playing = opening === "checking" ? null : opening;
  const endOpening = (how: OpeningEnd, ms: number) => {
    if (how === "end") track("welcome_seen", welcomeSeenProps(playing?.still ?? false, ms));
    else track("welcome_skipped", welcomeSkippedProps(how, ms));
    setOpening(null);
  };
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const list = useRef<FlatList>(null);
  const [index, setIndex] = useState(0);
  const last = index === PAGES.length - 1;
  const nextLabel = t(
    last
      ? replaying
        ? "mobile.welcome.done"
        : "mobile.welcome.getStarted"
      : "mobile.welcome.next",
  );

  const leave = () => {
    void markWelcomeSeen();
    if (!replaying)
      router.replace(
        academy ? { pathname: "/sign-in", params: { academy: academy.slug } } : "/sign-in",
      );
    else if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  /** "I have an invite" / "Find my academy": formSheets over the welcome, which counts as seen. */
  const openSheet = (path: "/have-invite" | "/find-academy") => {
    void markWelcomeSeen();
    void Haptics.selectionAsync();
    router.push(path);
  };

  const next = () => {
    void Haptics.selectionAsync();
    if (last) return leave();
    list.current?.scrollToIndex({ index: index + 1, animated: !reduce });
  };

  // The active page's dot is the mark colour (Volt on paper fell to 1.2:1 as an accent fill).
  const markColor = useBrandMarkColor();

  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const i = viewableItems[0]?.index;
    if (typeof i === "number") setIndex(i);
  }, []);

  // The install flags are local reads: the launch screen's picture for that instant, then the opening.
  if (opening === "checking") return <LaunchMark />;
  if (playing) return <Opening plan={playing} onDone={endOpening} />;

  return (
    <View
      testID="welcome.screen"
      className="flex-1 bg-background"
      style={{ paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) }}
    >
      <ToneGlow testID="welcome.glow" height={360} />
      <View className="flex-row items-center justify-between gap-2 px-6 pt-2">
        {academy ? <AcademyMark academy={academy} /> : <Wordmark height={28} />}
        <View className="flex-row items-center gap-1">
          {replaying ? null : <LanguageButton testID="welcome.language" />}
          <Button
            variant="ghost"
            size="sm"
            testID="welcome.skip"
            accessibilityLabel={t("mobile.welcome.skip")}
            onPress={leave}
          >
            <Button.Label className="font-body-semibold">{t("mobile.welcome.skip")}</Button.Label>
          </Button>
        </View>
      </View>

      <FlatList
        ref={list}
        data={PAGES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(p) => p.key}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={viewable}
        renderItem={({ item, index: i }) => {
          const heading = t(`mobile.welcome.${item.key}.title` as AcademorixMessageKey);
          const body = t(`mobile.welcome.${item.key}.body` as AcademorixMessageKey);
          return (
            <ScrollView
              style={{ width }}
              contentContainerClassName="grow justify-center px-6 py-4"
              showsVerticalScrollIndicator={false}
            >
              <View
                testID={`welcome.page.${i + 1}`}
                accessible
                accessibilityLabel={`${heading}. ${body}`}
                className="items-center gap-6"
              >
                <Rise index={0}>
                  <Illustration name={item.art} width={Math.min(width - 48, 280)} />
                </Rise>
                <View className="gap-3 self-stretch">
                  <Rise index={1}>
                    <Text
                      accessibilityRole="header"
                      className="font-display text-4xl uppercase leading-9 text-foreground"
                    >
                      {heading}
                    </Text>
                  </Rise>
                  <Rise index={2}>
                    <Text className="font-body text-base leading-6 text-muted">{body}</Text>
                  </Rise>
                </View>
              </View>
            </ScrollView>
          );
        }}
      />

      <View className="gap-4 px-6 pt-2">
        <View
          accessible
          accessibilityLabel={t("mobile.welcome.pageOf", { page: index + 1, total: PAGES.length })}
          className="flex-row items-center justify-center gap-2"
        >
          {PAGES.map((p, i) =>
            i === index ? (
              <View
                key={p.key}
                className="h-2 w-6 rounded-full border"
                style={{ backgroundColor: markColor, borderColor: markColor }}
              />
            ) : (
              <View
                key={p.key}
                className="h-2 w-2 rounded-full border border-muted bg-transparent"
              />
            ),
          )}
        </View>
        <Button size="lg" testID="welcome.next" accessibilityLabel={nextLabel} onPress={next}>
          <Button.Label className="font-body-semibold">{nextLabel}</Button.Label>
        </Button>
        {replaying ? null : (
          <Button
            variant="ghost"
            testID="welcome.signIn"
            accessibilityLabel={t("mobile.welcome.signIn")}
            onPress={leave}
          >
            <Button.Label className="font-body-semibold">{t("mobile.welcome.signIn")}</Button.Label>
          </Button>
        )}
        {replaying ? null : (
          <View className="flex-row justify-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              testID="welcome.haveInvite"
              accessibilityLabel={t("mobile.welcome.haveInvite")}
              onPress={() => openSheet("/have-invite")}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.welcome.haveInvite")}
              </Button.Label>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              testID="welcome.findAcademy"
              accessibilityLabel={t("mobile.welcome.findAcademy")}
              onPress={() => openSheet("/find-academy")}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.welcome.findAcademy")}
              </Button.Label>
            </Button>
          </View>
        )}
        {replaying ? null : <CreateAcademy layout="welcome" testID="welcome.createAcademy" />}
      </View>
    </View>
  );
}

/**
 * The hinted academy's mark in the welcome header: its logo for the colour mode (an https address
 * only, on the tile a borrowed logo needs), else its name, with "Powered by Academorix" under it.
 */
function AcademyMark({ academy }: { academy: AcademyBranding }) {
  const t = useT();
  const { output } = useAppTheme();
  const logo = academyLogoFor(academy, output.mode);
  const tile = academyLogoTile(academy, output.mode);
  return (
    <View
      testID="welcome.academy"
      accessible
      accessibilityRole="header"
      accessibilityLabel={`${t("mobile.welcome.academyLabel", { academy: academy.name })}. ${t("theming.poweredBy")} Academorix`}
      className="shrink gap-1"
    >
      {logo ? (
        <Image
          source={{ uri: logo }}
          contentFit="contain"
          style={{ height: 32, width: 140, borderRadius: 6, backgroundColor: tile ?? undefined }}
        />
      ) : (
        <Text numberOfLines={1} className="font-heading-semibold text-lg text-foreground">
          {academy.name}
        </Text>
      )}
      <View className="flex-row items-center gap-1.5">
        <Text className="font-body text-xs text-muted">{t("theming.poweredBy")}</Text>
        <Wordmark height={12} />
      </View>
    </View>
  );
}
