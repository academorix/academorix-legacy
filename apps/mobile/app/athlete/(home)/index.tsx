import type { EventQuery } from "@academorix/api";
import { useAnnouncements, useAthlete, useEvents } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { useMemo } from "react";
import { Text } from "react-native";

import { CommunityStrip } from "@/components/community/home-strip";
import { FirstRunChecklist } from "@/components/onboarding/first-run-checklist";
import { nextUpBlock, pickNext, teamsBlock, topBlock } from "@/components/athlete/home-model";
import { AthleteHomePoster } from "@/components/athlete/home-poster";
import { TeamCard } from "@/components/athlete/team-card";
import { AcademyHeader } from "@/components/brand/academy-header";
import { AnnouncementPreview } from "@/components/family/announcement-preview";
import { MatchDayCard } from "@/components/family/match-day-card";
import { NextUp } from "@/components/family/next-up";
import { TwoColumn } from "@/components/ui/adaptive";
import { Empty } from "@/components/ui/empty";
import { Rise } from "@/components/ui/rise";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { ToneGlow } from "@/components/ui/tone-glow";
import { AttendancePanel } from "@/components/shared/attendance-panel";
import { MyRoleSection } from "@/components/studio/my-role-section";
import { useSignedIn } from "@/lib/session";
import { primarySportKey, sportTheme } from "@/lib/sport-theme";
import { useI18n } from "@/lib/i18n";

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
  const athlete = useAthlete(athleteId);
  const news = useAnnouncements();
  const day = new Date().toDateString();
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
  const nextUp = nextUpBlock(next, events.isLoading);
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
                      <Card>
                        <Text className="font-body text-sm text-muted">
                          {t("mobile.athlete.home.loading")}
                        </Text>
                      </Card>
                    ) : (
                      <Empty
                        compact
                        illustration="empty-week"
                        testID="athlete.home.empty"
                        title={t("mobile.athlete.home.emptyWindow", {
                          title: sportTheme(t, primarySportKey(a.enrollments)).empty.schedule.title,
                        })}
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
