import { useFlag } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { Button } from "heroui-native";
import { CloudOff, LogOut } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { DeskActions } from "@/src/components/front-desk/desk-actions";
import { DeskPoster } from "@/src/components/front-desk/desk-poster";
import { DeskSessionChips } from "@/src/components/front-desk/desk-session-chips";
import { DeskSessionGrid } from "@/src/components/front-desk/desk-session-grid";
import { DeskStats } from "@/src/components/front-desk/desk-stats";
import { ConflictRow } from "@/src/components/sync/conflict-row";
import { Empty } from "@/src/components/ui/empty";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { PermissionGateState, usePermissionGate } from "@/src/components/ui/permission-gate";
import { gateWaits } from "@/src/components/ui/permission-gate-model";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { checkInAllTargets, queuedAthletes } from "@/src/functions/desk-board.function";
import { useDeskBoard } from "@/src/functions/desk-board-store.function";
import { useQueuedCheckIn } from "@/src/functions/desk-check-in.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useLeaveGuard } from "@/src/functions/leave-guard.function";
import { useQueue, useQueueStatus } from "@/src/components/queue-runtime/queue-runtime";
import { useSession } from "@/src/components/session/session";
import { useSharedDesk } from "@/src/components/shared-desk/shared-desk";
import { deskActionAllowed, type DeskAction } from "@/src/functions/shared-desk-policy.function";

/*
 * Staff Desk board (spec 054 wave 2, row 15.50; board MobileStaffDesk frames 1 and 11 to 15). The
 * poster names the session the desk is on and carries the one accent action (check in everyone
 * present); under it the counted tiles, the desk's other jobs and today's sessions as a grid of
 * athlete rows (3 columns on a tablet, 2 on a large phone, 1 on a phone; each row at least 88 pt).
 * Every check-in goes through the offline queue (`desk.checkIn` with `observedAt`), so a row turns
 * "checked in" at once and the server confirms later; a refused one lands in the conflicts list.
 * Today's board is also kept on the device (src/functions/desk-board-store.function.tsx).
 */

export default function DeskBoardScreen() {
  const { t } = useI18n();
  const policy = useSharedDesk();
  const allows = (a: DeskAction) => deskActionAllowed(policy, a);
  // Take payment is behind a capability flag (off in staging / production until signed off).
  const paymentsOn = useFlag("frontDesk.mobilePayments");
  const checkInPermitted = useCan("reception.checkin");
  const canCheckInHere = checkInPermitted && allows("checkIn");
  // A permission read that failed is "can't reach", never "your role can't" (ACA-2933).
  const gate = usePermissionGate(checkInPermitted);
  const canRegister = useCan("athletes.create");
  const { query, board, fromDevice } = useDeskBoard(canCheckInHere);
  const { entries, retry, discard } = useQueue();
  const status = useQueueStatus("desk.checkIn");
  const checkIn = useQueuedCheckIn();
  const [picked, setPicked] = useState<string | null>(null);

  if (!allows("checkIn"))
    return (
      <MessageScreen
        shell="plain"
        illustration="primer-kiosk"
        testID="desk.actionOff"
        title={t("mobile.sharedDesk.actionOff")}
      />
    );
  if (gateWaits(gate.view))
    return <PermissionGateState gate={gate} title={t("mobile.queryState.title.desk")} />;
  if (!canCheckInHere)
    return (
      <MessageScreen
        shell="plain"
        illustration="primer-kiosk"
        testID="desk.noAccess"
        title={t("mobile.frontDesk.noAccessTitle")}
        description={t("mobile.frontDesk.noAccessDescription")}
      />
    );

  const conflicts = entries.filter(
    (e) => e.state === "conflict" && e.payload.kind === "desk.checkIn",
  );
  const sessions = (board?.sessions ?? []).filter((s) => s.canCheckIn && !s.cancelled);
  const current =
    sessions.find((s) => s.eventId === picked) ??
    sessions.find((s) => s.phase === "arriving") ??
    sessions.find((s) => s.phase === "live") ??
    sessions.find((s) => s.phase === "upcoming") ??
    sessions[0];
  const queued = current ? queuedAthletes(entries, current.eventId) : new Set<string>();
  const targets = current ? checkInAllTargets(current, queued) : [];

  const checkInAll = () => {
    if (!current || !targets.length) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    Alert.alert(
      t("mobile.desk.board.checkInAllTitle"),
      t("mobile.desk.board.checkInAllBody", { count: targets.length, team: current.teamName }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("mobile.desk.board.checkInAllConfirm"),
          onPress: () =>
            void checkIn(current.eventId, targets as Id<"athlete">[]).then((ok) => {
              if (ok) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            }),
        },
      ],
    );
  };

  const content = () =>
    current ? (
      <Rise index={3} className="gap-4">
        {sessions.length > 1 ? (
          <DeskSessionChips sessions={sessions} currentId={current.eventId} onPick={setPicked} />
        ) : null}
        <DeskSessionGrid
          session={current}
          queued={queued}
          onCheckIn={(ids) => checkIn(current.eventId, ids)}
        />
      </Rise>
    ) : (
      // The quiet frame (board MobileStaffDesk): no session to check in on today. Calm, with the
      // desk's illustration and the way out (pull down to refresh), never a bare line of text.
      <Empty
        calm
        compact
        illustration="primer-kiosk"
        testID="desk.quiet"
        title={t("mobile.frontDesk.emptyTitle")}
        description={t("mobile.frontDesk.emptyDescription")}
      />
    );

  return (
    <Screen onRefresh={() => query.refetch()} testID="desk.screen">
      {board ? (
        <DeskPoster
          session={current ?? null}
          checkInCount={targets.length}
          onCheckInAll={checkInAll}
          index={0}
        />
      ) : null}
      {fromDevice ? (
        <View
          accessibilityRole="alert"
          className="flex-row items-center gap-2 rounded-md border border-border bg-surface p-3"
        >
          <Icon as={CloudOff} size={18} color="muted" />
          <Text className="flex-1 font-body text-sm text-foreground">
            {t("mobile.desk.board.fromDevice")}
          </Text>
        </View>
      ) : null}
      {status.pending > 0 ? (
        <Text
          testID="desk.waitingToSend"
          accessibilityLiveRegion="polite"
          className="font-body-semibold text-sm text-muted"
        >
          {t("mobile.desk.board.waitingToSend", { count: status.pending })}
        </Text>
      ) : null}
      {conflicts.length ? (
        <Section title={t("mobile.desk.board.conflicts")}>
          <View className="gap-3" testID="desk.conflicts">
            {conflicts.map((e) => (
              <ConflictRow
                key={e.key}
                entry={e}
                // Review looks at what the server now says; Discard drops the refused entry.
                onReview={() => void query.refetch()}
                onDiscard={() => void discard(e.key)}
              />
            ))}
          </View>
          <Button
            variant="secondary"
            accessibilityLabel={t("mobile.desk.board.retryAll")}
            testID="desk.conflicts.retryAll"
            onPress={() => {
              void Haptics.selectionAsync();
              for (const e of conflicts) void retry(e.key);
            }}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.desk.board.retryAll")}
            </Button.Label>
          </Button>
        </Section>
      ) : null}
      {board && current ? (
        <Rise index={1}>
          <DeskStats
            here={board.totals.here}
            expected={board.totals.expected}
            pickedUp={board.totals.pickedUp}
          />
        </Rise>
      ) : null}
      <Rise index={2}>
        <DeskActions
          can={{
            pickup: allows("pickupRelease"),
            payment: paymentsOn && !!board?.can.takePayment && allows("payments"),
            register: canRegister,
          }}
        />
      </Rise>
      {board ? (
        content()
      ) : (
        <QueryState query={query} title={t("mobile.queryState.title.desk")}>
          {content}
        </QueryState>
      )}
      <EndShift />
    </Screen>
  );
}

/** End of shift: signs the member out (sending or discarding what is still queued first). */
function EndShift() {
  const { t } = useI18n();
  const { signOut } = useSession();
  const { confirmLeave } = useLeaveGuard();
  return (
    <Button
      variant="secondary"
      accessibilityLabel={t("mobile.desk.board.endShift")}
      testID="desk.endShift"
      onPress={() => {
        void Haptics.selectionAsync();
        Alert.alert(t("mobile.desk.board.endShiftTitle"), t("mobile.desk.board.endShiftBody"), [
          { text: t("common.cancel"), style: "cancel" },
          {
            text: t("mobile.desk.board.endShift"),
            style: "destructive",
            onPress: () =>
              void confirmLeave().then((ok) => {
                if (ok) void signOut();
              }),
          },
        ]);
      }}
    >
      <Icon as={LogOut} mirror size={16} />
      <Button.Label className="font-body-semibold">{t("mobile.desk.board.endShift")}</Button.Label>
    </Button>
  );
}
