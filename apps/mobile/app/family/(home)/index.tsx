import { useAnnouncements, useFamily } from "@academorix/api/react";
import { router } from "expo-router";
import { ScrollView, useWindowDimensions } from "react-native";

import { AcademyHeader } from "@/components/brand/academy-header";
import { AnnouncementPreview } from "@/components/family/announcement-preview";
import { EnrollmentEntry } from "@/components/enrollment/enrollment-entry";
import { ChildCard } from "@/components/family/child-card";
import { InvoiceBanner } from "@/components/family/invoice-banner";
import { NextUp } from "@/components/family/next-up";
import { rsvpOpen } from "@/components/family/rsvp-actions";
import { FamilySafetyEntry } from "@/components/safety/family-safety-entry";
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
        const cardWidth = single ? width - 32 : Math.min(300, width * 0.78);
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

            <InvoiceBanner invoices={d.openInvoices} />

            <EnrollmentEntry />

            <FamilySafetyEntry />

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
          </Screen>
        );
      }}
    </QueryState>
  );
}
