import { type RegistrationStatus } from "@academorix/domain";
import { useFamilyEnrollment } from "@academorix/api/react";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { OfferCard } from "@/src/components/enrollment/offer-card";
import { CountUp } from "@/src/components/ui/count-up";
import { Empty } from "@/src/components/ui/empty";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { DataNum, Eyebrow } from "@/src/components/ui/typography";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { programmeOf } from "@/src/functions/programme.function";

const REG_TONE: Record<string, Tone> = {
  submitted: "info",
  in_review: "warning",
  accepted: "success",
  waitlisted: "neutral",
  declined: "danger",
  withdrawn: "neutral",
};

const REG_LABEL: Record<RegistrationStatus, AcademorixMessageKey> = {
  submitted: "mobile.enrollment.status.submitted",
  in_review: "mobile.enrollment.status.in_review",
  accepted: "mobile.enrollment.status.accepted",
  waitlisted: "mobile.enrollment.status.waitlisted",
  declined: "mobile.enrollment.status.declined",
  withdrawn: "mobile.enrollment.status.withdrawn",
};

/**
 * Family — places & waitlists: offers to answer (countdown to the deadline), each child's
 * waitlist position ("2nd of 3"), and the requests sent to the academy. The one volt action
 * requests a place.
 */
export default function Enrollment() {
  const { t } = useI18n();
  const q = useFamilyEnrollment();
  return (
    <Screen onRefresh={() => q.refetch()}>
      <QueryState query={q} title={t("mobile.queryState.title.enrollment")}>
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
                  illustration="empty-week"
                  title={t("mobile.enrollment.noRequests.title")}
                  description={t("mobile.enrollment.noRequests.description")}
                />
              ) : null}
              {offers.length ? (
                <Section title={t("mobile.enrollment.offers")}>
                  {offers.map((o) => (
                    <OfferCard key={o.id} offer={o} />
                  ))}
                </Section>
              ) : null}
              {d.waitlist.length ? (
                <Section title={t("mobile.enrollment.waitlists")}>
                  {d.waitlist.map((w) => (
                    <View
                      key={w.entryId}
                      className="gap-2"
                      testID={`enrollment.waitlist.${w.entryId}`}
                    >
                      <StripeRow
                        testID={`enrollment.waitlist.row.${w.entryId}`}
                        programme={programmeOf(w.sportKey)}
                        title={memberText(w.childName)}
                        subtitle={`${memberText(w.teamName)} · ${localizedSport(t, w.sportKey).name}`}
                        trailing={
                          w.status === "offered" ? (
                            <Pill label={t("mobile.enrollment.offered")} tone="warning" />
                          ) : w.position ? (
                            <View
                              accessible
                              accessibilityLabel={`#${w.position}`}
                              className="flex-row items-baseline"
                            >
                              <DataNum className="text-2xl">#</DataNum>
                              <CountUp value={w.position} className="text-2xl text-foreground" />
                            </View>
                          ) : null
                        }
                      />
                      {w.status !== "offered" && w.position ? (
                        <Text className="px-1 font-body text-sm text-muted">
                          {t(
                            w.position === 1
                              ? "mobile.enrollment.waitingNext"
                              : "mobile.enrollment.waitingCount",
                            { count: w.waitingCount },
                          )}
                        </Text>
                      ) : null}
                      <Text className="px-1 font-body text-xs text-muted">
                        {t("mobile.enrollment.waitlistNote", {
                          sibling: w.priority === "sibling" ? "yes" : "no",
                        })}
                      </Text>
                    </View>
                  ))}
                </Section>
              ) : null}
              {d.registrations.length ? (
                <Section title={t("mobile.enrollment.requests")}>
                  {d.registrations.map((r) => {
                    const team = r.resultTeamName ?? r.preferredTeamName;
                    return (
                      <View key={r.id} className="gap-2" testID={`enrollment.request.${r.id}`}>
                        <StripeRow
                          testID={`enrollment.request.row.${r.id}`}
                          programme={programmeOf(r.sportKey)}
                          title={memberText(`${r.child.firstName} ${r.child.lastName}`)}
                          subtitle={`${localizedSport(t, r.sportKey).name}${team ? ` · ${memberText(team)}` : ""}`}
                          trailing={
                            <Pill
                              label={t(REG_LABEL[r.status])}
                              tone={REG_TONE[r.status] ?? "neutral"}
                            />
                          }
                        />
                        {r.status === "declined" ? (
                          <View
                            testID={`enrollment.request.note.${r.id}`}
                            accessibilityLiveRegion="polite"
                            className="gap-1 rounded-lg border border-border bg-surface p-3"
                          >
                            <Eyebrow>{t("mobile.enrollment.declinedNote.title")}</Eyebrow>
                            <Text className="font-body text-sm text-foreground">
                              {r.declineReason
                                ? memberText(r.declineReason)
                                : t("mobile.enrollment.declinedNote.none")}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </Section>
              ) : null}
              {past.length ? (
                <Section title={t("mobile.enrollment.pastOffers")}>
                  {past.map((o) => (
                    <OfferCard key={o.id} offer={o} />
                  ))}
                </Section>
              ) : null}
              <Button
                size="lg"
                testID="enrollment.requestPlace"
                className="min-h-11"
                accessibilityLabel={t("mobile.enrollment.requestPlace")}
                onPress={() => router.push("/enrollment/register")}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.enrollment.requestPlace")}
                </Button.Label>
              </Button>
            </View>
          );
        }}
      </QueryState>
    </Screen>
  );
}
