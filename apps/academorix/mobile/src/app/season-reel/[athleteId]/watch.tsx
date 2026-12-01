import { isApiError, type SeasonReelContent, type SeasonReelMoment } from "@academorix/api";
import { useFlag, usePlayHighlight, useSeasonReel } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Button } from "heroui-native";
import { Play } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Alert, Text, View } from "react-native";

import { ShareSheet } from "@/src/components/share/share-sheet";
import { SeasonReelPictureCard } from "@/src/components/app-error-screen/season-reel/picture";
import { Icon } from "@/src/components/ui/icon";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { QueryState } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { DisplayNum, Eyebrow, Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { formatNumber, longDate } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * Watching the season reel (board frames 5 to 10): title, sessions, awards, best moments, the
 * child's approved highlights, and the end with "Share the reel" (a picture with numbers only) and
 * "Watch again". One page at a time with Back / Next (the page and its name are announced), the
 * same in right to left. The highlights are only those the server still finds consented for everyone in
 * them; each plays through a fresh five-minute link in the system player.
 */
export default function SeasonReelWatch() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const on = useFlag("video.seasonReel") === true;
  const q = useSeasonReel(athleteId ?? null, on);
  if (!on)
    return (
      <MessageScreen
        headerTitle={t("mobile.seasonReel.title")}
        illustration="welcome-progress"
        testID="seasonReel.watch.off"
        title={t("mobile.seasonReel.off.title")}
        description={t("mobile.seasonReel.off.body")}
      />
    );
  return (
    <QueryState query={q} title={t("mobile.seasonReel.title")}>
      {(s) =>
        s.reel?.content && s.consent.agreed ? (
          <Reel
            athleteId={s.athleteId}
            name={s.firstName}
            content={s.reel.content}
            canShare={s.canShare}
          />
        ) : (
          <MessageScreen
            headerTitle={t("mobile.seasonReel.title")}
            illustration="welcome-progress"
            testID="seasonReel.watch.none"
            title={t("mobile.seasonReel.watchNone.title")}
            description={t("mobile.seasonReel.watchNone.body")}
          />
        )
      }
    </QueryState>
  );
}

function Reel({
  athleteId,
  name,
  content: c,
  canShare,
}: {
  athleteId: string;
  name: string;
  content: SeasonReelContent;
  canShare: boolean;
}) {
  const { t } = useI18n();
  const [page, setPage] = useState(0);
  // The page count is known before the pages are built (the highlights page shows only with some).
  const count = c.highlights.length ? 6 : 5;
  const go = (i: number) => {
    setPage(Math.max(0, Math.min(count - 1, i)));
    void Haptics.selectionAsync();
  };
  const attendedShare =
    c.sessions.total > 0 ? Math.round((c.sessions.attended / c.sessions.total) * 10) : 0;
  const pages: { key: string; label: string; body: ReactNode }[] = [
    {
      key: "title",
      label: t("mobile.seasonReel.page.title", { name }),
      body: (
        <View className="items-center gap-4">
          <Face kind="athlete" size="lg" firstName={name} lastName="" seed={athleteId} />
          <Eyebrow>{c.seasonName}</Eyebrow>
          <Title className="text-center">{t("mobile.seasonReel.headline", { name })}</Title>
          <Text className="font-body text-sm text-muted">{c.academyName}</Text>
        </View>
      ),
    },
    {
      key: "sessions",
      label: t("mobile.seasonReel.page.sessions"),
      body: (
        <View className="gap-4">
          <Eyebrow>{t("mobile.seasonReel.sessionsAttended")}</Eyebrow>
          <DisplayNum>{c.sessions.attended}</DisplayNum>
          <Text className="font-body text-base text-muted">
            {t("mobile.seasonReel.ofTotal", { total: c.sessions.total })}
          </Text>
          <Text className="font-body text-base text-foreground">
            {t("mobile.seasonReel.nineInTen", { name, count: attendedShare })}
          </Text>
          {c.sessions.byProgram.map((p) => (
            <View key={p.label} className="flex-row justify-between border-t border-border pt-2">
              <Text className="font-body text-sm text-foreground">{p.label}</Text>
              <Text className="font-body-semibold text-sm text-foreground">
                {formatNumber(p.count)}
              </Text>
            </View>
          ))}
        </View>
      ),
    },
    {
      key: "awards",
      label: t("mobile.seasonReel.page.awards"),
      body: (
        <View className="gap-4">
          <Eyebrow>{t("mobile.seasonReel.awardsLabel")}</Eyebrow>
          <DisplayNum>{c.awards.medals}</DisplayNum>
          <Text className="font-body text-base text-muted">
            {t("mobile.seasonReel.medalsWord", { count: c.awards.medals })}
          </Text>
          <Text className="font-body text-base text-foreground">
            {t("mobile.seasonReel.andBadges", { count: c.awards.badges })}
          </Text>
          {c.awards.top.map((a) => (
            <View key={a.awardId} className="flex-row justify-between border-t border-border pt-2">
              <Text className="flex-1 font-body text-sm text-foreground">
                {a.level ? `${a.name} · ${a.level}` : a.name}
              </Text>
              <Text className="font-body text-sm text-muted">{longDate(a.issuedAt)}</Text>
            </View>
          ))}
        </View>
      ),
    },
    {
      key: "moments",
      label: t("mobile.seasonReel.page.moments"),
      body: (
        <View className="gap-3">
          <Eyebrow>{t("mobile.seasonReel.bestMoments")}</Eyebrow>
          {c.moments.length === 0 ? (
            <Text className="font-body text-base text-muted">
              {t("mobile.seasonReel.noMoments")}
            </Text>
          ) : (
            c.moments.map((m, i) => <MomentRow key={`${m.kind}-${i}`} m={m} index={i} />)
          )}
        </View>
      ),
    },
    ...(c.highlights.length
      ? [
          {
            key: "highlights",
            label: t("mobile.seasonReel.page.highlights"),
            body: <Highlights c={c} />,
          },
        ]
      : []),
    {
      key: "end",
      label: t("mobile.seasonReel.page.end"),
      body: (
        <View className="gap-4">
          <Eyebrow>{c.academyName}</Eyebrow>
          <Title>{t("mobile.seasonReel.end")}</Title>
          {canShare ? (
            <ShareSheet
              gate={{ kind: "allowed", minor: false, image: true, link: false }}
              label={t("mobile.seasonReel.share")}
              publicName={null}
              text={t("mobile.seasonReel.shareText", {
                season: c.picture.seasonName,
                sessions: c.picture.sessions,
              })}
              title={t("mobile.seasonReel.shareTitle")}
              picture={<SeasonReelPictureCard picture={c.picture} />}
              size="md"
            />
          ) : null}
          <Text className="font-body text-xs text-muted">{t("mobile.seasonReel.shareNote")}</Text>
          <Button
            testID="seasonReel.watchAgain"
            variant="secondary"
            onPress={() => go(0)}
            accessibilityLabel={t("mobile.seasonReel.watchAgain")}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.seasonReel.watchAgain")}
            </Button.Label>
          </Button>
        </View>
      ),
    },
  ];
  const current = pages[page] ?? pages[0];
  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: t("mobile.seasonReel.headline", { name }) }} />
      <View className="flex-1 px-4 pt-4" testID={`seasonReel.page.${current?.key ?? "title"}`}>
        <Card className="gap-4 p-6">{current?.body}</Card>
      </View>
      <View className="flex-row items-center justify-between gap-3 px-4 pb-10 pt-3">
        <Button
          testID="seasonReel.prev"
          variant="ghost"
          isDisabled={page === 0}
          onPress={() => go(page - 1)}
          accessibilityLabel={t("mobile.seasonReel.prev")}
        >
          <Button.Label className="font-body-semibold">{t("mobile.seasonReel.prev")}</Button.Label>
        </Button>
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-muted">
          {t("mobile.seasonReel.pageOf", {
            page: page + 1,
            total: pages.length,
            label: pages[page]?.label ?? "",
          })}
        </Text>
        <Button
          testID="seasonReel.next"
          variant="secondary"
          isDisabled={page === pages.length - 1}
          onPress={() => go(page + 1)}
          accessibilityLabel={t("mobile.seasonReel.next")}
        >
          <Button.Label className="font-body-semibold">{t("mobile.seasonReel.next")}</Button.Label>
        </Button>
      </View>
    </View>
  );
}

function MomentRow({ m, index }: { m: SeasonReelMoment; index: number }) {
  const { t } = useI18n();
  const score = m.ours !== undefined && m.theirs !== undefined ? `${m.ours}–${m.theirs}` : "";
  const title =
    m.kind === "goals"
      ? t("mobile.seasonReel.moment.goals", { count: m.goals ?? 0, score })
      : m.kind === "win"
        ? t("mobile.seasonReel.moment.win", { score })
        : t("mobile.seasonReel.moment.award", { name: m.name ?? "" });
  const line =
    m.kind === "award"
      ? longDate(m.on)
      : m.opponent
        ? t("mobile.seasonReel.moment.versus", { date: longDate(m.on), opponent: m.opponent })
        : longDate(m.on);
  return (
    <StripeRow testID={`seasonReel.moment.${index}`} title={title} subtitle={line} stripe={false} />
  );
}

function Highlights({ c }: { c: SeasonReelContent }) {
  const { t } = useI18n();
  const play = usePlayHighlight();
  const online = useIsOnline();
  const watch = async (id: Id<"highlightReel">) => {
    if (play.isPending || !online) return;
    void Haptics.selectionAsync();
    try {
      const link = await play.mutateAsync(id);
      await WebBrowser.openBrowserAsync(link.url);
    } catch (e) {
      Alert.alert(isApiError(e) ? e.message : t("mobile.video.highlights.watchFailed"));
    }
  };
  return (
    <View className="gap-3">
      <Eyebrow>{t("mobile.seasonReel.highlights")}</Eyebrow>
      {c.highlights.map((h) => {
        const seconds = formatNumber(h.durationMs / 1000, { maximumFractionDigits: 0 });
        return (
          <StripeRow
            key={h.reelId}
            testID={`seasonReel.highlight.${h.reelId}`}
            title={longDate(h.startsAt)}
            subtitle={t("mobile.seasonReel.highlightLine", { clips: h.clipCount, seconds })}
            stripe={false}
            onPress={() => void watch(h.reelId)}
            accessibilityLabel={t("mobile.seasonReel.highlightWatch", {
              date: longDate(h.startsAt),
            })}
            trailing={<Icon as={Play} size={18} color="foreground" />}
          />
        );
      })}
      <Text className="font-body text-xs text-muted">
        {online ? t("mobile.video.highlights.blurredNote") : t("mobile.offline.needsConnection")}
      </Text>
    </View>
  );
}
