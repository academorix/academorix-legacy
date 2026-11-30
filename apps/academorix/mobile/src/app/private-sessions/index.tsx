import type { PrivateCoachView, PrivateSessionsBoard } from "@academorix/api";
import { usePrivateSessions } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router, Stack } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { PrivateBookingRow } from "@/src/components/private-sessions/booking-row";
import { CoachFace, coachSport, programmeFor } from "@/src/components/private-sessions/coach-face";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { Body } from "@/src/components/ui/typography";
import { dayLabel, time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { upcomingPrivate } from "@/src/functions/private-sessions.function";

/**
 * Private sessions for a family (or an adult athlete): its own bookings — only its own children
 * are listed, the server leaves other families out of a small group — and the coaches who offer
 * them. A poster in the coach's sport tone opens the screen with the next booked session and the
 * one accent action, "Request a session" (`new.tsx`), shown when the server allows it
 * (`can.request`). A row opens the session (`[id].tsx`): invoices, cancel with the server's
 * quote, accept a proposed time. Blocks arrive in order.
 */
export default function PrivateSessions() {
  const { t } = useI18n();
  const q = usePrivateSessions();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.privateSessions") }} />
      <Screen onRefresh={() => q.refetch()}>
        <QueryState query={q} title={t("mobile.queryState.title.privateSessions")}>
          {(board) => <Board board={board} />}
        </QueryState>
      </Screen>
    </>
  );
}

function Board({ board }: { board: PrivateSessionsBoard }) {
  const { t } = useI18n();
  const [now] = useState(() => new Date());
  const next = upcomingPrivate(board.bookings, now, 1)[0];
  const sport = next ? coachSport(board.coaches, next.coach.staffId) : board.coaches[0]?.sports[0];
  const canRequest = board.can.request && board.coaches.length > 0;
  return (
    <>
      <HeroPoster
        testID="private-sessions.poster"
        index={0}
        programme={sport}
        eyebrow={
          next
            ? t("mobile.privateSessions.poster.next", {
                when: `${dayLabel(next.startsAt)} · ${time(next.startsAt)}`,
              })
            : t("mobile.privateSessions.poster.eyebrow")
        }
        title={next ? next.coach.name : t("mobile.privateSessions.poster.title")}
        {...(canRequest
          ? {
              action: {
                label: t("mobile.privateSessions.request"),
                testID: "private-sessions-request",
                onPress: () => router.push("/private-sessions/new"),
              },
            }
          : {})}
      />
      {board.bookings.length === 0 ? (
        <Rise index={1}>
          <Empty
            compact
            illustration="empty-week"
            title={t("mobile.privateSessions.emptyTitle")}
            description={t("mobile.privateSessions.emptyDesc")}
          />
        </Rise>
      ) : (
        <Rise index={1}>
          <Section title={t("mobile.privateSessions.yourSessions")}>
            <View className="gap-3">
              {board.bookings.map((b) => (
                <PrivateBookingRow
                  key={b.id}
                  b={b}
                  sportKey={coachSport(board.coaches, b.coach.staffId)}
                />
              ))}
            </View>
          </Section>
        </Rise>
      )}
      {board.coaches.length ? (
        <Rise index={2}>
          <Section title={t("mobile.privateSessions.coaches")}>
            <View className="gap-3">
              {board.coaches.map((c) => (
                <CoachRow key={c.staffId} c={c} />
              ))}
            </View>
            {board.can.request ? null : (
              <Body className="px-1 text-xs text-muted">
                {t("mobile.privateSessions.askAcademy")}
              </Body>
            )}
          </Section>
        </Rise>
      ) : null}
    </>
  );
}

function CoachRow({ c }: { c: PrivateCoachView }) {
  const { t } = useI18n();
  const rate = t("mobile.privateSessions.rate", { price: formatMoney(c.hourlyRate) });
  return (
    <StripeRow
      testID={`privateCoach.${c.staffId}`}
      programme={programmeFor(c.sports[0])}
      title={c.name}
      subtitle={rate}
      leading={<CoachFace staffId={c.staffId} name={c.name} />}
      accessibilityLabel={`${c.name}, ${rate}`}
    />
  );
}
