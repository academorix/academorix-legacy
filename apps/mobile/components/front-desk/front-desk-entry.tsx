import { useDeskBranch, useReceptionBoard } from "@academorix/api/react";
import { useActiveScope, useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { DoorOpen, Nfc } from "lucide-react-native";

import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { Section } from "@/components/ui/section";
import { useI18n } from "@/lib/i18n";
import { useRouteOn } from "@/lib/modules";

/** Front desk: not offered (nor fetched) where its module is off in this environment. */
export function FrontDeskEntry() {
  return useRouteOn("/front-desk") ? <FrontDeskEntryBody /> : null;
}

/**
 * The "Front desk" entry for staff who hold `reception.checkin` (head coaches for their own
 * teams, desk staff everywhere): today's expected / here counts, opening the quick check-in
 * view. Renders nothing for anyone else — the server re-checks every call.
 */
function FrontDeskEntryBody() {
  const { t } = useI18n();
  const allowed = useCan("reception.checkin");
  // The same branch the desk opens on (`frontDesk.defaultBranch`), so the counts match it.
  const { selectable } = useActiveScope();
  const desk = useDeskBranch(selectable, allowed);
  const board = useReceptionBoard(undefined, allowed && desk.ready, desk.branchId);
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
        <LinkRow
          icon={Nfc}
          title={t("mobile.header.gateCheckIn")}
          detail={t("mobile.frontDesk.entry.gate")}
          onPress={() => router.push("/front-desk/gate")}
        />
      </RowGroup>
    </Section>
  );
}
