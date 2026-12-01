import type { ReceptionSession } from "@academorix/api";
import { useDeskBranch, useDeskCheckIn, useReceptionBoard } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useActiveScope, useCan } from "@academorix/tenancy";
import { useState } from "react";
import { Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { DeskArrivalRow } from "@/src/components/front-desk/desk-arrival-row";
import { DeskBranchPicker } from "@/src/components/front-desk/desk-branch-picker";
import { DeskPoster } from "@/src/components/front-desk/desk-poster";
import { DeskSessionChips } from "@/src/components/front-desk/desk-session-chips";
import { DeskStats } from "@/src/components/front-desk/desk-stats";
import { Empty } from "@/src/components/ui/empty";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { PermissionGateState, usePermissionGate } from "@/src/components/ui/permission-gate";
import { gateWaits } from "@/src/components/ui/permission-gate-model";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSharedDesk } from "@/src/components/shared-desk/shared-desk";
import { deskActionAllowed } from "@/src/functions/shared-desk-policy.function";
import { useToast } from "@/src/functions/toast.function";

/*
 * Front desk: quick check-in at the gate (M9; board MobileStaffDesk frame 1 on the online roster).
 * For staff holding `reception.checkin`: head coaches see their own teams' sessions, desk staff
 * every session. A tap on an athlete's row checks them in; it writes guardian safety's session
 * timeline, so families see "Checked in" live. Starting / ending the session stays on the coach
 * flow.
 */
export default function FrontDeskScreen() {
  const { t } = useI18n();
  // A shared desk offers only the academy's allowed desk actions (row 4.40).
  const deskAllows = deskActionAllowed(useSharedDesk(), "checkIn");
  const permitted = useCan("reception.checkin");
  const allowed = permitted && deskAllows;
  // A permission read that failed is "can't reach", never "your role can't" (ACA-2933).
  const gate = usePermissionGate(permitted);
  // The desk opens on the member's default branch (spec 057 V.28); the picker saves a change.
  const { selectable } = useActiveScope();
  const desk = useDeskBranch(selectable, allowed);
  const board = useReceptionBoard(undefined, allowed && desk.ready, desk.branchId);
  const [picked, setPicked] = useState<string | null>(null);

  if (!deskAllows)
    return (
      <MessageScreen
        shell="plain"
        illustration="primer-kiosk"
        testID="frontDesk.actionOff"
        title={t("mobile.sharedDesk.actionOff")}
      />
    );
  if (gateWaits(gate.view))
    return <PermissionGateState gate={gate} title={t("mobile.queryState.title.desk")} />;
  if (!allowed)
    return (
      <MessageScreen
        shell="plain"
        illustration="primer-kiosk"
        testID="frontDesk.noAccess"
        title={t("mobile.frontDesk.noAccessTitle")}
        description={t("mobile.frontDesk.noAccessDescription")}
      />
    );

  return (
    <Screen onRefresh={() => board.refetch()} testID="frontDesk.screen">
      <DeskBranchPicker desk={desk} />
      <QueryState query={board} title={t("mobile.queryState.title.desk")}>
        {(b) => {
          const sessions = b.sessions.filter((s) => s.canCheckIn && !s.cancelled);
          if (!sessions.length)
            return (
              <>
                <DeskPoster
                  session={null}
                  checkInCount={0}
                  onCheckInAll={() => undefined}
                  index={0}
                />
                <Text className="px-1 font-body text-sm text-muted">
                  {t("mobile.frontDesk.emptyDescription")}
                </Text>
              </>
            );
          // Default: the session arriving now, else the next, else the first.
          const current =
            sessions.find((s) => s.eventId === picked) ??
            sessions.find((s) => s.phase === "arriving") ??
            sessions.find((s) => s.phase === "live") ??
            sessions.find((s) => s.phase === "upcoming") ??
            sessions[0]!;
          return (
            <>
              <DeskPoster
                session={current}
                checkInCount={0}
                onCheckInAll={() => undefined}
                index={0}
              />
              <Rise index={1}>
                <DeskStats
                  here={b.totals.here}
                  expected={b.totals.expected}
                  pickedUp={b.totals.pickedUp}
                />
              </Rise>
              <Rise index={2} className="gap-4">
                {sessions.length > 1 ? (
                  <DeskSessionChips
                    sessions={sessions}
                    currentId={current.eventId}
                    onPick={setPicked}
                  />
                ) : null}
                <SessionRoster s={current} />
              </Rise>
            </>
          );
        }}
      </QueryState>
    </Screen>
  );
}

function SessionRoster({ s }: { s: ReceptionSession }) {
  const { t } = useI18n();
  const checkIn = useDeskCheckIn({ networkMode: "always" });
  const online = useIsOnline();
  const { toast } = useToast();
  const mark = (athleteId: Id<"athlete">) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    checkIn.mutate(
      { eventId: s.eventId as Id<"event">, athleteIds: [athleteId], stage: "checked_in" },
      {
        onError: (e) => toastFailure(toast, t("mobile.frontDesk.checkInFailed"), e),
      },
    );
  };
  return (
    <Section title={`${s.title} · ${s.teamName}`}>
      <Text className="px-1 font-body text-sm text-muted">
        {t("mobile.frontDesk.counts", {
          here: s.counts.here,
          expected: s.counts.expected,
          notComing: s.counts.notComing,
        })}
      </Text>
      {!online ? (
        <Text className="px-1 font-body text-sm text-muted" testID="frontDesk.offline">
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
      {s.arrivals.length === 0 ? (
        <Empty
          compact
          pictogram="athlete"
          testID="frontDesk.roster.empty"
          title={t("mobile.desk.state.noArrivalsTitle")}
          description={t("mobile.desk.state.noArrivalsDescription")}
        />
      ) : null}
      <View className="gap-3" testID="frontDesk.roster">
        {s.arrivals.map((a) => (
          <DeskArrivalRow
            key={a.athleteId}
            a={a}
            sportKey={s.sportKey}
            queued={false}
            offline={!online}
            busy={checkIn.isPending && !!checkIn.variables?.athleteIds.includes(a.athleteId)}
            onPress={() => mark(a.athleteId)}
          />
        ))}
      </View>
    </Section>
  );
}
