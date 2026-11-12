import { useAnnouncements, useFamily } from "@academorix/api/react";
import { router } from "expo-router";
import { ScrollView, useWindowDimensions } from "react-native";

import { CommunityStrip } from "@/components/community/home-strip";
import { FirstRunChecklist } from "@/components/onboarding/first-run-checklist";
import { AiCard } from "@/components/ai/ai-card";
import { AcademyHeader } from "@/components/brand/academy-header";
import { DocumentExpiryEntry } from "@/components/care/document-expiry-entry";
import { AnnouncementPreview } from "@/components/family/announcement-preview";
import { EnrollmentEntry } from "@/components/enrollment/enrollment-entry";
import { ChildCard } from "@/components/family/child-card";
import { InvoiceBanner } from "@/components/family/invoice-banner";
import { MatchDayCard } from "@/components/family/match-day-card";
import { NextUp } from "@/components/family/next-up";
import { rsvpOpen } from "@/components/family/rsvp-actions";
import { FamilySafetyEntry } from "@/components/safety/family-safety-entry";
import { MedicalCardPromptEntry } from "@/components/safety/medical-card-prompt";
import { TwoColumn } from "@/components/ui/adaptive";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { useI18n } from "@/lib/i18n";
import { useSignedIn } from "@/lib/session";

/** F1 — the screen a family lives on: children, what's next, what's due, what's new. */
export default function FamilyHome() {
  const { t } = useI18n();
  const { me } = useSignedIn();
  const q = useFamily();
  const news = useAnnouncements();
  const { width } = useWindowDimensions();

  return (
    <QueryState query={q}>
      {(d) => {
        const single = d.children.length === 1;
        // Capped at 520 so a single child's card stays card-sized on a tablet (phones are narrower).
        const cardWidth = single ? Math.min(width - 32, 520) : Math.min(300, width * 0.78);
        const announcement = news.data?.[0];
        // One volt action per view: the first reply still owed gets the volt "Going".
        const primaryChild = d.children.find(
          (c) =>
            c.nextEvent &&
            rsvpOpen(c.nextEvent.event) &&
            c.nextEvent.mine.some((r) => r.status === "pending"),
        )?.athlete.id;
        return (
          <Screen
            testID="home.content"
            onRefresh={() => Promise.all([q.refetch(), news.refetch()])}
          >
            <AcademyHeader title={t("mobile.family.home.hi", { name: me.user.firstName })} />
            <FirstRunChecklist />
            <CommunityStrip />

            {d.children.length === 0 ? (
              <Empty
                illustration="team-pennant"
                title={t("mobile.family.noChildren.title")}
                description={t("mobile.family.noChildren.description")}
              />
            ) : (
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
            )}

            {/* Tablets (width ≥ 600): AI + actions at the start, next up + news at the end.
                Phones: the two groups stack in this exact order, as before. */}
            <TwoColumn
              start={
                <>
                  {/* Academorix AI — drafts the weekly summary from the family's own children. */}
                  {d.children.length ? (
                    <AiCard
                      topic="family.week"
                      title={
                        d.children.length <= 2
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
                  ) : null}

                  <InvoiceBanner invoices={d.openInvoices} />

                  <DocumentExpiryEntry />

                  <EnrollmentEntry />

                  <MedicalCardPromptEntry />

                  <FamilySafetyEntry />
                </>
              }
              end={
                <>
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
                          emphasis={c.athlete.id === primaryChild ? "primary" : "neutral"}
                        />
                      </Section>
                    ) : null,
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
                  ) : null}
                </>
              }
            />
          </Screen>
        );
      }}
    </QueryState>
  );
}
