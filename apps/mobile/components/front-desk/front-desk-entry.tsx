import { useReceptionBoard } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { DoorOpen } from "lucide-react-native";

import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { Section } from "@/components/ui/section";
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
  const allowed = useCan("reception.checkin");
  const board = useReceptionBoard(undefined, allowed);
  if (!allowed) return null;
  const t = board.data?.totals;
  const sessions = board.data?.sessions.filter((s) => s.canCheckIn && !s.cancelled).length ?? 0;
  return (
    <Section title="Front desk">
      <RowGroup>
        <LinkRow
          first
          icon={DoorOpen}
          title="Quick check-in"
          detail={
            t
              ? sessions
                ? `${t.here} here · ${t.expected} expected · ${sessions} session${sessions === 1 ? "" : "s"} today`
                : "No sessions to check in today"
              : "Today's arrivals"
          }
          onPress={() => router.push("/front-desk")}
        />
      </RowGroup>
    </Section>
  );
}
