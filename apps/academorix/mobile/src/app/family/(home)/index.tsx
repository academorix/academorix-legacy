import { isNotAvailable } from "@academorix/api";
import { useAnnouncements, useFamily } from "@academorix/api/react";
import { router } from "expo-router";
import { CloudOff } from "lucide-react-native";
import { ScrollView, useWindowDimensions } from "react-native";

import { CommunityStrip } from "@/src/components/community/home-strip";
import { FirstRunChecklist } from "@/src/components/onboarding/first-run-checklist";
import { AiCard } from "@/src/components/ai/ai-card";
import { AcademyHeader } from "@/src/components/brand/academy-header";
import { DocumentExpiryEntry } from "@/src/components/care/document-expiry-entry";
import { AnnouncementPreview } from "@/src/components/family/announcement-preview";
import { EnrollmentEntry } from "@/src/components/enrollment/enrollment-entry";
import { ChildCard } from "@/src/components/family/child-card";
import { familyHomeModel } from "@/src/components/family/home-model";
import { HomePoster } from "@/src/components/family/home-poster";
import { InvoiceBanner } from "@/src/components/family/invoice-banner";
import { MatchDayCard } from "@/src/components/family/match-day-card";
import { NextUp } from "@/src/components/family/next-up";
import { FamilySafetyEntry } from "@/src/components/safety/family-safety-entry";
import { MedicalCardPromptEntry } from "@/src/components/safety/medical-card-prompt";
import { TwoColumn } from "@/src/components/ui/adaptive";
import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";
import { primarySportKey } from "@/src/functions/sport-theme.function";

/**
 * F1: the screen a family lives on: a poster for what is next, the stories row, the children,
 * what's due, what's new. Blocks arrive in order; with no session coming, a tone pool in the
 * first child's programme sits behind the top instead of the poster.
 */
export default function FamilyHome() {
  const { t } = useI18n();
  const { me } = useSignedIn();
  const q = useFamily();
  const news = useAnnouncements();
  const { width } = useWindowDimensions();
  const online = useIsOnline();

  return (
    <QueryState query={q} title={t("mobile.queryState.title.home")}>
      {(d) => {
        const m = familyHomeModel(d.children);
        const { single, posterChild } = m;
        // Capped at 520 so a single child's card stays card-sized on a tablet (phones are narrower).
        const cardWidth = single ? Math.min(width - 32, 520) : Math.min(300, width * 0.78);
        const announcement = news.data?.[0];
        // The news read failed (or is paused offline) and nothing is cached: say so instead of hiding the section.
        const newsFailed =
          news.data === undefined &&
          !isNotAvailable(news.error) &&
          (news.isError || !online || news.fetchStatus === "paused");
        const newsCopy = ERROR_COPY[errorKind(news.error, online)];
        const firstSport = d.children[0] ? primarySportKey(d.children[0].enrollments) : null;
        return (
          <Screen
            testID="home.content"
            onRefresh={() => Promise.all([q.refetch(), news.refetch()])}
          >
            {m.top === "poster" ? null : <ToneGlow programme={firstSport} testID="home.glow" />}
            <Rise index={0}>
              <AcademyHeader title={t("mobile.family.home.hi", { name: me.user.firstName })} />
            </Rise>
            {posterChild ? (
              <HomePoster
                index={1}
                child={posterChild}
                family={d.children}
                withAction={m.posterWithAction}
              />
            ) : null}
            <FirstRunChecklist />
            <CommunityStrip index={2} />

            {m.empty ? (
              <Empty
                illustration="primer-children"
                title={t("mobile.family.noChildren.title")}
                description={t("mobile.family.noChildren.description")}
              />
            ) : (
              <Rise index={3}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  snapToInterval={single ? undefined : cardWidth + 12}
                  decelerationRate="fast"
                  className="-mx-4"
                  contentContainerClassName="gap-3 px-4"
                >
                  {d.children.map((c) => (
                    <ChildCard key={c.athlete.id} child={c} width={cardWidth} />
                  ))}
                </ScrollView>
              </Rise>
            )}

            {/* Tablets (width ≥ 600): AI + actions at the start, next up + news at the end.
                Phones: the two groups stack in this exact order, as before. */}
            <TwoColumn
              start={
                <Rise index={4} className="gap-6">
                  {/* Academorix AI — drafts the weekly summary from the family's own children. */}
                  {m.empty ? null : (
                    <AiCard
                      topic="family.week"
                      title={
                        m.aiTitle === "names"
                          ? t("mobile.family.home.thisWeekFor", {
                              names: d.children.map((c) => c.athlete.firstName).join(" & "),
                            })
                          : t("mobile.family.home.thisWeekMany")
                      }
                      description={t("mobile.family.home.aiDescription")}
                      record={
                        single && d.children[0]
                          ? {
                              kind: "athlete",
                              id: d.children[0].athlete.id,
                              label: d.children[0].athlete.firstName,
                            }
                          : undefined
                      }
                    />
                  )}

                  <InvoiceBanner invoices={d.openInvoices} />

                  <DocumentExpiryEntry />

                  <EnrollmentEntry />

                  <MedicalCardPromptEntry />

                  <FamilySafetyEntry />
                </Rise>
              }
              end={
                <Rise index={5} className="gap-6">
                  {d.children.map((c) =>
                    c.nextEvent ? (
                      <Section
                        key={c.athlete.id}
                        title={
                          single
                            ? t("mobile.family.home.nextUp")
                            : t("mobile.family.home.nextUpChild", { name: c.athlete.firstName })
                        }
                        pictogram="session"
                      >
                        <MatchDayCard summary={c.nextEvent} />
                        <NextUp
                          summary={c.nextEvent}
                          mode="family"
                          emphasis={m.emphasis(c.athlete.id)}
                        />
                      </Section>
                    ) : null,
                  )}

                  {/* No session coming for any child: say so instead of leaving the column blank. */}
                  {m.empty || d.children.some((c) => c.nextEvent) ? null : (
                    <Section title={t("mobile.family.home.nextUp")} pictogram="session">
                      <Card>
                        <Empty
                          compact
                          testID="home.nextUp.empty"
                          pictogram="session"
                          title={t("mobile.family.state.noUpcomingTitle")}
                          description={t("mobile.family.state.noUpcomingBody")}
                        />
                      </Card>
                    </Section>
                  )}

                  {announcement ? (
                    <Section
                      title={t("mobile.family.home.news")}
                      pictogram="message"
                      action={t("mobile.family.home.seeAll")}
                      onAction={() => router.push("/announcements")}
                    >
                      <AnnouncementPreview announcement={announcement} />
                    </Section>
                  ) : newsFailed ? (
                    <Section title={t("mobile.family.home.news")} pictogram="message">
                      <Card>
                        <Empty
                          compact
                          testID="home.news.error"
                          icon={CloudOff}
                          title={t("mobile.family.state.newsFailed")}
                          description={t(newsCopy.descriptionKey)}
                          {...(newsCopy.action === "retry"
                            ? {
                                actionLabel: t("mobile.queryState.retry"),
                                actionTestID: "home.news.retry",
                                onAction: () => void news.refetch(),
                              }
                            : {})}
                        />
                      </Card>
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
