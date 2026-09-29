import { useAnnouncements, useFamily } from "@academorix/api/react";
import { router } from "expo-router";
import { ScrollView, useWindowDimensions } from "react-native";

import { AiCard } from "@/components/ai/ai-card";
import { AcademyHeader } from "@/components/brand/academy-header";
import { AnnouncementPreview } from "@/components/family/announcement-preview";
import { EnrollmentEntry } from "@/components/enrollment/enrollment-entry";
import { ChildCard } from "@/components/family/child-card";
import { InvoiceBanner } from "@/components/family/invoice-banner";
import { NextUp } from "@/components/family/next-up";
import { rsvpOpen } from "@/components/family/rsvp-actions";
import { FamilySafetyEntry } from "@/components/safety/family-safety-entry";
import { TwoColumn } from "@/components/ui/adaptive";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { useSignedIn } from "@/lib/session";

/** F1 — the screen a parent lives on: children, what's next, what's due, what's new. */
export default function FamilyHome() {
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
          <Screen onRefresh={() => Promise.all([q.refetch(), news.refetch()])}>
            <AcademyHeader title={`Hi, ${me.user.firstName}`} />

            {d.children.length === 0 ? (
              <Empty
                illustration="team-pennant"
                title="No children linked yet"
                description="Ask the academy to link your child to your account."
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

            {/* Tablets (width ≥ 600): AI + actions on the left, next up + news on the right.
                Phones: the two groups stack in this exact order, as before. */}
            <TwoColumn
              left={
                <>
                  {/* Academorix AI (coming soon) — describes the weekly summary; no answer. */}
                  {d.children.length ? (
                    <AiCard
                      topic="family.week"
                      title={`This week for ${
                        d.children.length <= 2
                          ? d.children.map((c) => c.athlete.firstName).join(" & ")
                          : "your children"
                      }`}
                      description="Will summarise sessions, replies owed and news in a few lines."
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

                  <EnrollmentEntry />

                  <FamilySafetyEntry />
                </>
              }
              right={
                <>
                  {d.children.map((c) =>
                    c.nextEvent ? (
                      <Section
                        key={c.athlete.id}
                        title={single ? "Next up" : `Next up · ${c.athlete.firstName}`}
                        pictogram="session"
                      >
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
                      title="News"
                      pictogram="message"
                      action="See all"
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
