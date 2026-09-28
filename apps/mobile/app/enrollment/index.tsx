import { REGISTRATION_STATUS_LABELS, sport } from "@academorix/domain";
import { useFamilyEnrollment } from "@academorix/api/react";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { ClipboardList } from "lucide-react-native";
import { Text, View } from "react-native";

import { OfferCard } from "@/components/enrollment/offer-card";
import { Empty } from "@/components/ui/empty";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum, Heading } from "@/components/ui/typography";

const REG_TONE: Record<string, Tone> = {
  submitted: "info",
  in_review: "warning",
  accepted: "success",
  waitlisted: "neutral",
  declined: "danger",
  withdrawn: "neutral",
};

/**
 * Family — places & waitlists: offers to answer (countdown to the deadline), each child's
 * waitlist position ("2nd of 3"), and the requests sent to the academy. The one volt action
 * requests a place.
 */
export default function Enrollment() {
  const q = useFamilyEnrollment();
  return (
    <Screen onRefresh={() => q.refetch()}>
      <QueryState query={q}>
        {(d) => {
          const offers = d.offers.filter(
            (o) => o.state === "sent" || (o.payLink && o.payLink.status !== "paid"),
          );
          const past = d.offers.filter((o) => !offers.includes(o));
          const empty = !d.offers.length && !d.waitlist.length && !d.registrations.length;
          return (
            <View className="gap-6">
              {empty ? (
                <Empty
                  icon={ClipboardList}
                  title="No requests yet"
                  description="Ask the academy for a place for your child — you'll see the answer, waitlist position and any offer here."
                />
              ) : null}
              {offers.length ? (
                <Section title="Offers">
                  {offers.map((o) => (
                    <OfferCard key={o.id} offer={o} />
                  ))}
                </Section>
              ) : null}
              {d.waitlist.length ? (
                <Section title="Waitlists">
                  {d.waitlist.map((w) => (
                    <Card key={w.entryId} className="gap-1.5">
                      <Heading className="text-base">{w.childName}</Heading>
                      <Text className="font-body text-sm text-muted">
                        {w.teamName} · {sport(w.sportKey).name}
                      </Text>
                      {w.status === "offered" ? (
                        <Pill label="Offered a place — answer above" tone="warning" />
                      ) : w.position ? (
                        <View className="flex-row items-baseline gap-1.5">
                          <DataNum className="text-2xl">#{w.position}</DataNum>
                          <Text className="font-body text-sm text-muted">
                            of {w.waitingCount} waiting{w.position === 1 ? " — next in line" : ""}
                          </Text>
                        </View>
                      ) : null}
                      <Text className="font-body text-xs text-muted">
                        When a place frees up the next child in line gets an offer and 3 days to
                        answer.
                        {w.priority === "sibling" ? " Siblings of current athletes go first." : ""}
                      </Text>
                    </Card>
                  ))}
                </Section>
              ) : null}
              {d.registrations.length ? (
                <Section title="Requests">
                  <Card className="gap-3">
                    {d.registrations.map((r) => (
                      <View key={r.id} className="flex-row items-start justify-between gap-3">
                        <View className="flex-1">
                          <Text className="font-body-semibold text-foreground">
                            {r.child.firstName} {r.child.lastName}
                          </Text>
                          <Text className="font-body text-sm text-muted">
                            {sport(r.sportKey).name}
                            {(r.resultTeamName ?? r.preferredTeamName)
                              ? ` · ${r.resultTeamName ?? r.preferredTeamName}`
                              : ""}
                          </Text>
                          {r.status === "declined" && r.declineReason ? (
                            <Text className="font-body text-sm text-foreground">
                              {r.declineReason}
                            </Text>
                          ) : null}
                        </View>
                        <Pill
                          label={REGISTRATION_STATUS_LABELS[r.status]}
                          tone={REG_TONE[r.status] ?? "neutral"}
                        />
                      </View>
                    ))}
                  </Card>
                </Section>
              ) : null}
              {past.length ? (
                <Section title="Past offers">
                  {past.map((o) => (
                    <OfferCard key={o.id} offer={o} />
                  ))}
                </Section>
              ) : null}
              <Button size="lg" onPress={() => router.push("/enrollment/register")}>
                <Button.Label className="font-body-semibold">Request a place</Button.Label>
              </Button>
            </View>
          );
        }}
      </QueryState>
    </Screen>
  );
}
