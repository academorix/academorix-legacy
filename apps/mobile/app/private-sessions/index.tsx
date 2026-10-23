import type { PrivateCoachView } from "@academorix/api";
import { usePrivateSessions } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { CalendarClock, CalendarPlus, UserRound } from "lucide-react-native";
import { Text, View } from "react-native";

import { PrivateBookingRow } from "@/components/private-sessions/booking-row";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { useI18n } from "@/lib/i18n";

/**
 * Private sessions for a family (or an adult athlete): its own bookings — only its own children
 * are listed, the server leaves other families out of a small group — and the coaches who offer
 * them. A row opens the session (`[id].tsx`): invoices, cancel with the server's quote, accept a
 * proposed time. "Request a session" (`new.tsx`) shows when the server allows it (`can.request`).
 */
export default function PrivateSessions() {
  const { t } = useI18n();
  const q = usePrivateSessions();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.privateSessions") }} />
      <Screen onRefresh={() => q.refetch()}>
        <QueryState query={q}>
          {(board) => (
            <>
              {board.can.request && board.coaches.length ? (
                <Button
                  variant="primary"
                  testID="private-sessions-request"
                  onPress={() => router.push("/private-sessions/new")}
                  accessibilityLabel={t("mobile.privateSessions.request")}
                >
                  <Icon as={CalendarPlus} size={18} color="accent-foreground" />
                  <Button.Label className="font-body-semibold">
                    {t("mobile.privateSessions.request")}
                  </Button.Label>
                </Button>
              ) : null}
              {board.bookings.length === 0 ? (
                <Empty
                  icon={CalendarClock}
                  title={t("mobile.privateSessions.emptyTitle")}
                  description={t("mobile.privateSessions.emptyDesc")}
                />
              ) : (
                <Section title={t("mobile.privateSessions.yourSessions")}>
                  <Card className="gap-0 p-0">
                    {board.bookings.map((b, i) => (
                      <PrivateBookingRow key={b.id} b={b} first={i === 0} />
                    ))}
                  </Card>
                </Section>
              )}
              {board.coaches.length ? (
                <Section title={t("mobile.privateSessions.coaches")}>
                  <Card className="gap-0 p-0">
                    {board.coaches.map((c, i) => (
                      <CoachRow key={c.staffId} c={c} first={i === 0} />
                    ))}
                  </Card>
                  {board.can.request ? null : (
                    <Text className="px-1 font-body text-xs text-muted">
                      {t("mobile.privateSessions.askAcademy")}
                    </Text>
                  )}
                </Section>
              ) : null}
            </>
          )}
        </QueryState>
      </Screen>
    </>
  );
}

function CoachRow({ c, first }: { c: PrivateCoachView; first: boolean }) {
  const { t } = useI18n();
  const rate = t("mobile.privateSessions.rate", { price: formatMoney(c.hourlyRate) });
  return (
    <View
      accessible
      accessibilityLabel={`${c.name}, ${rate}`}
      className={`flex-row items-center gap-3 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <Icon as={UserRound} size={20} color="muted" />
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-sm text-foreground">{c.name}</Text>
        <Text className="font-body text-xs text-muted">{rate}</Text>
      </View>
    </View>
  );
}
