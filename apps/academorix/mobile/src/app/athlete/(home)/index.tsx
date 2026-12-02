import type { EventQuery } from "@academorix/api";
import { useAnnouncements, useAthlete, useEvents } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { Button, Skeleton } from "heroui-native";
import { CloudOff, WifiOff } from "lucide-react-native";
import { useMemo } from "react";

import { CommunityStrip } from "@/src/components/community/home-strip";
import { FirstRunChecklist } from "@/src/components/onboarding/first-run-checklist";
import { pickNext, teamsBlock, topBlock } from "@/src/components/athlete/home-model";
import { AthleteHomePoster } from "@/src/components/athlete/home-poster";
import { TeamCard } from "@/src/components/athlete/team-card";
import { AcademyHeader } from "@/src/components/brand/academy-header";
import { useNow } from "@/src/components/coach/use-now";
import { AnnouncementPreview } from "@/src/components/family/announcement-preview";
import { MatchDayCard } from "@/src/components/family/match-day-card";
import { NextUp } from "@/src/components/family/next-up";
import { TwoColumn } from "@/src/components/ui/adaptive";
import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { Notice } from "@/src/components/ui/notice";
import { queryView } from "@/src/components/ui/query-view";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { AttendancePanel } from "@/src/components/shared/attendance-panel";
import { MyRoleSection } from "@/src/components/studio/my-role-section";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useSignedIn } from "@/src/components/session/session";
import { primarySportKey, sportTheme } from "@/src/functions/sport-theme.function";
import { useI18n } from "@/src/components/i18n/i18n";

const DAY = 86_400_000;

/**
 * A1: the athlete's (teen's) home. A poster for what is next (their own face, the session's
 * programme tone) with self-RSVP below it, their teams, my role, attendance and news. Blocks
 * arrive in order; with no session coming a tone pool sits behind the top instead of the poster.
 *
 * Server gap (kept out on purpose): the board's training streak has no athlete-facing field
 * (`AthleteDetail` carries `attendanceRate` and `recent`, the only `streaks` is the staff
 * attendance report), so no streak is drawn or worked out here.
 */
export default function AthleteHome() {
  const { t } = useI18n();
  const { me } = useSignedIn();
  if (!me.athleteId)
    return (
      <Empty
        pictogram="athlete"
        title={t("mobile.athlete.noProfile.title")}
        description={t("mobile.athlete.noProfile.description")}
      />
    );
  return <AthleteHomeBody athleteId={me.athleteId} firstName={me.user.firstName} />;
}

function AthleteHomeBody({
  athleteId,
  firstName,
}: {
  athleteId: Id<"athlete">;
  firstName: string;
}) {
  const { t } = useI18n();
  const online = useIsOnline();
  const athlete = useAthlete(athleteId);
  const news = useAnnouncements();
  const day = useNow(60_000).toDateString();
  const query = useMemo<EventQuery>(() => {
    const start = new Date(day).getTime();
    return {
      view: "athlete",
      from: new Date(start).toISOString(),
      to: new Date(start + 15 * DAY).toISOString(),
    };
  }, [day]);
  const events = useEvents(query);

  const next = useMemo(() => pickNext(events.data), [events.data]);
  const top = topBlock(next);
  // A failed or paused read is never "nothing in the next 15 days": only a read that answered is empty.
  const eventsView = queryView(events, online);
  const nextUp = next
    ? "session"
    : eventsView === "data" || eventsView === "notAvailable"
      ? "empty"
      : eventsView === "loading"
        ? "loading"
        : "failed";
  const newsView = queryView(news, online);
  const announcement = news.data?.[0];
  const programme = primarySportKey(athlete.data?.enrollments ?? []);

  return (
    <QueryState query={athlete} title={t("mobile.queryState.title.home")}>
      {(a) => {
        const teams = teamsBlock(a.enrollments.length);
        return (
          <Screen
            testID="athlete.home.content"
            onRefresh={() => Promise.all([athlete.refetch(), events.refetch(), news.refetch()])}
          >
            {top === "poster" ? null : (
              <ToneGlow programme={programme} testID="athlete.home.glow" />
            )}
            <Rise index={0}>
              <AcademyHeader title={t("mobile.athlete.home.greeting", { name: firstName })} />
            </Rise>
            {next ? <AthleteHomePoster index={1} summary={next} athlete={a.athlete} /> : null}
            <FirstRunChecklist />
            <CommunityStrip index={2} />

            {/* Tablets (width ≥ 600): next up + teams at the start, role, attendance and news at
              the end (mirrored in Arabic). Phones: the two groups stack in this exact order, as before. */}
            <TwoColumn
              start={
                <Rise index={3} className="gap-6">
                  <Section
                    title={t("mobile.athlete.home.nextUp")}
                    pictogram="session"
                    action={t("mobile.athlete.home.schedule")}
                    onAction={() => router.push("/athlete/schedule")}
                  >
                    {nextUp === "session" && next ? (
                      <>
                        <MatchDayCard summary={next} />
                        <NextUp
                          summary={next}
                          mode="athlete"
                          selfAthleteId={athleteId}
                          emphasis="primary"
                        />
                      </>
                    ) : nextUp === "loading" ? (
                      <Skeleton
                        testID="athlete.home.nextUp.loading"
                        accessible
                        accessibilityLabel={t("mobile.athlete.home.loading")}
                        className="h-24 w-full rounded-md"
                      />
                    ) : nextUp === "failed" ? (
                      <ReadFailed
                        testID="athlete.home.nextUp.failed"
                        title={t("mobile.queryState.title.schedule")}
                        error={events.error}
                        online={online}
                        onRetry={() => void events.refetch()}
                      />
                    ) : (
                      <Empty
                        compact
                        illustration="empty-week"
                        testID="athlete.home.empty"
                        title={t("mobile.athlete.home.emptyWindow", {
                          title: sportTheme(t, primarySportKey(a.enrollments)).empty.schedule.title,
                        })}
                        description={t("mobile.athlete.state.emptyWindowBody")}
                      />
                    )}
                  </Section>

                  {teams !== "hidden" ? (
                    <Section
                      title={
                        teams === "teams"
                          ? t("mobile.athlete.home.yourTeams")
                          : t("mobile.athlete.home.yourSquad", {
                              squad: sportTheme(
                                t,
                                primarySportKey(a.enrollments),
                              ).terms.squad.toLocaleLowerCase(),
                            })
                      }
                      pictogram={sportTheme(t, primarySportKey(a.enrollments)).pictogram}
                    >
                      {a.enrollments.map((e) => (
                        <TeamCard
                          key={e.id}
                          team={e.team}
                          squadRole={e.squadRole}
                          jerseyNumber={e.jerseyNumber}
                        />
                      ))}
                    </Section>
                  ) : null}
                </Rise>
              }
              end={
                <Rise index={4} className="gap-6">
                  <MyRoleSection />

                  <AttendancePanel
                    rate={a.attendanceRate}
                    recent={a.recent}
                    programme={programme}
                  />

                  {announcement ? (
                    <Section
                      title={t("mobile.athlete.home.news")}
                      pictogram="message"
                      action={t("mobile.athlete.home.seeAll")}
                      onAction={() => router.push("/announcements")}
                    >
                      <AnnouncementPreview announcement={announcement} />
                    </Section>
                  ) : newsView === "error" || newsView === "offline" ? (
                    <Section title={t("mobile.athlete.home.news")} pictogram="message">
                      <ReadFailed
                        testID="athlete.home.news.failed"
                        title={t("mobile.athlete.state.newsFailed")}
                        error={news.error}
                        online={online}
                        onRetry={() => void news.refetch()}
                      />
                    </Section>
                  ) : null}
                </Rise>
              }
            />
          </Screen>
        );
      }}
    </QueryState>
  );
}

/**
 * A read that did not answer: what did not load, the shared description for the kind of failure (the
 * connection one while offline) and Try again only when trying again can help.
 */
function ReadFailed({
  title,
  error,
  online,
  onRetry,
  testID,
}: {
  title: string;
  error: unknown;
  online: boolean;
  onRetry: () => void;
  testID: string;
}) {
  const { t } = useI18n();
  const copy = ERROR_COPY[errorKind(error, online)];
  return (
    <Notice
      testID={testID}
      tone={online ? "danger" : "warning"}
      icon={online ? CloudOff : WifiOff}
      role="alert"
      title={title}
      {...(copy.action === "retry"
        ? {
            action: (
              <Button
                testID={`${testID}.retry`}
                variant="secondary"
                size="sm"
                className="min-h-11 self-start"
                accessibilityLabel={t("mobile.queryState.retry")}
                onPress={onRetry}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.queryState.retry")}
                </Button.Label>
              </Button>
            ),
          }
        : {})}
    >
      {t(copy.descriptionKey)}
    </Notice>
  );
}
