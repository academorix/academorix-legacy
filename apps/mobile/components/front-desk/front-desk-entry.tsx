import { useReceptionBoard } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { DoorOpen } from "lucide-react-native";

import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { Section } from "@/components/ui/section";
import { useI18n } from "@/lib/i18n";

/**
 * The "Front desk" entry for staff who hold `reception.checkin` (head coaches for their own
 * teams, desk staff everywhere): today's expected / here counts, opening the quick check-in
 * view. Renders nothing for anyone else — the server re-checks every call.
 */
export function FrontDeskEntry() {
  const { t } = useI18n();
  const allowed = useCan("reception.checkin");
  const board = useReceptionBoard(undefined, allowed);
  if (!allowed) return null;
  const totals = board.data?.totals;
  const sessions = board.data?.sessions.filter((s) => s.canCheckIn && !s.cancelled).length ?? 0;
  return (
    <Section title={t("mobile.header.frontDesk")}>
      <RowGroup>
        <LinkRow
          first
          icon={DoorOpen}
          title={t("mobile.frontDesk.entry.quickCheckIn")}
          detail={
            totals
              ? sessions
                ? t("mobile.frontDesk.entry.summary", {
                    here: totals.here,
                    expected: totals.expected,
                    sessions,
                  })
                : t("mobile.frontDesk.entry.noSessions")
              : t("mobile.frontDesk.entry.arrivals")
          }
          onPress={() => router.push("/front-desk")}
        />
      </RowGroup>
    </Section>
  );
}
