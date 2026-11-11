import type { ArrivalRow, ReceptionBoard, ReceptionSession } from "@academorix/api";
import { useFlag } from "@academorix/api/react";
import type { ArrivalState, Id } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { Button, PressableFeedback } from "heroui-native";
import {
  CloudOff,
  DoorOpen,
  ListChecks,
  LogOut,
  ScanLine,
  Search,
  UserPlus,
  Wallet,
} from "lucide-react-native";
import { useMemo, useState } from "react";
import { Alert, Text, useWindowDimensions, View } from "react-native";

import { ConflictRow } from "@/components/sync/conflict-row";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum, Eyebrow, Title } from "@/components/ui/typography";
import {
  canCheckIn,
  checkInAllTargets,
  DESK_TILE_MIN,
  deskColumns,
  queuedAthletes,
  tileState,
} from "@/lib/desk-board";
import { useDeskBoard } from "@/lib/desk-board-store";
import { useQueuedCheckIn } from "@/lib/desk-check-in";
import { time } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useLeaveGuard } from "@/lib/leave-guard";
import type { AcademorixMessageKey } from "@/lib/message";
import { useQueue, useQueueStatus } from "@/lib/queue-runtime";
import { useSession } from "@/lib/session";
import { useSharedDesk } from "@/lib/shared-desk";
import { deskActionAllowed, type DeskAction } from "@/lib/shared-desk-policy";

/*
 * Staff Desk board (spec 054 wave 2, row 15.50). Today's sessions as a grid of athlete tiles
 * (3 columns on a tablet, 2 on a large phone, 1 on a phone; each tile at least 88 pt). Every
 * check-in goes through the offline queue (`desk.checkIn` with `observedAt`), so a tile turns
 * "checked in" at once and the server confirms later; a refused one lands in the conflicts list.
 * Today's board is also kept on the device (lib/desk-board-store.tsx).
 */

const TONE: Record<ArrivalState, Tone> = {
  expected: "neutral",
  not_coming: "neutral",
  arrived: "info",
  checked_in: "success",
  in_session: "success",
  done: "warning",
  picked_up: "neutral",
};

const STATE_LABEL: Record<ArrivalState, AcademorixMessageKey> = {
  expected: "mobile.frontDesk.state.expected",
  not_coming: "mobile.frontDesk.state.notComing",
  arrived: "mobile.frontDesk.state.arrived",
  checked_in: "mobile.frontDesk.state.checkedIn",
  in_session: "mobile.frontDesk.state.inSession",
  done: "mobile.frontDesk.state.done",
  picked_up: "mobile.frontDesk.state.pickedUp",
};

export default function DeskBoardScreen() {
  const { t } = useI18n();
  const policy = useSharedDesk();
  const allows = (a: DeskAction) => deskActionAllowed(policy, a);
  // Take payment is behind a capability flag (off in staging / production until signed off).
  const paymentsOn = useFlag("frontDesk.mobilePayments");
  const canCheckInHere = useCan("reception.checkin") && allows("checkIn");
  const canRegister = useCan("athletes.create");
  const { query, board, fromDevice } = useDeskBoard(canCheckInHere);
  const { entries, retry, discard } = useQueue();
  const status = useQueueStatus("desk.checkIn");
  const checkIn = useQueuedCheckIn();
  const [picked, setPicked] = useState<string | null>(null);

  if (!allows("checkIn"))
    return (
      <View className="flex-1 bg-background">
        <Empty icon={DoorOpen} title={t("mobile.sharedDesk.actionOff")} />
      </View>
    );
  if (!canCheckInHere)
    return (
      <View className="flex-1 bg-background">
        <Empty
          icon={DoorOpen}
          title={t("mobile.frontDesk.noAccessTitle")}
          description={t("mobile.frontDesk.noAccessDescription")}
        />
      </View>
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

  const content = (b: ReceptionBoard) => {
    if (!current)
      return (
        <Empty
          icon={DoorOpen}
          title={t("mobile.frontDesk.emptyTitle")}
          description={t("mobile.frontDesk.emptyDescription")}
        />
      );
    return (
      <>
        <View className="flex-row gap-3">
          <Stat label={t("mobile.frontDesk.stat.here")} value={b.totals.here} />
          <Stat label={t("mobile.frontDesk.stat.expected")} value={b.totals.expected} />
          <Stat label={t("mobile.frontDesk.stat.pickedUp")} value={b.totals.pickedUp} />
        </View>
        {sessions.length > 1 ? (
          <View accessibilityRole="tablist" className="flex-row flex-wrap gap-2">
            {sessions.map((s) => {
              const on = s.eventId === current.eventId;
              return (
                <PressableFeedback
                  key={s.eventId}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={t("mobile.frontDesk.sessionChipLabel", {
                    title: s.title,
                    team: s.teamName,
                    time: time(s.startsAt),
                  })}
                  testID={`desk.session.${s.eventId}`}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setPicked(s.eventId);
                  }}
                  className={`min-h-11 justify-center rounded-md border px-3 py-2 ${on ? "border-accent bg-accent-soft" : "border-border bg-surface"}`}
                >
                  <Text className="font-body-semibold text-sm text-foreground">{s.teamName}</Text>
                  <Text className="font-body text-xs text-muted">{time(s.startsAt)}</Text>
                </PressableFeedback>
              );
            })}
          </View>
        ) : null}
        <SessionGrid
          session={current}
          queued={queuedAthletes(entries, current.eventId)}
          onCheckIn={(ids) => checkIn(current.eventId, ids)}
        />
      </>
    );
  };

  return (
    <Screen onRefresh={() => query.refetch()} testID="desk.screen">
      <Actions
        can={{
          pickup: allows("pickupRelease"),
          payment: paymentsOn && !!board?.can.takePayment && allows("payments"),
          register: canRegister,
        }}
      />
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
      {board ? content(board) : <QueryState query={query}>{content}</QueryState>}
      <EndShift />
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card className="flex-1 gap-1 p-3">
      <DataNum className="text-2xl">{value}</DataNum>
      <Eyebrow>{label}</Eyebrow>
    </Card>
  );
}

/** The desk's other jobs: pickup, walk-in lookup, take payment, register an athlete. */
function Actions({ can }: { can: { pickup: boolean; payment: boolean; register: boolean } }) {
  const { t } = useI18n();
  const items = [
    {
      id: "walkIn",
      icon: Search,
      label: t("mobile.desk.action.walkIn"),
      href: "/staff/walk-in",
      on: true,
    },
    {
      id: "pickup",
      icon: ScanLine,
      label: t("mobile.desk.action.pickup"),
      href: "/staff/pickup",
      on: can.pickup,
    },
    {
      id: "payment",
      icon: Wallet,
      label: t("mobile.desk.action.payment"),
      href: "/staff/payment",
      on: can.payment,
    },
    {
      id: "register",
      icon: UserPlus,
      label: t("mobile.desk.action.register"),
      href: "/staff/register",
      on: can.register,
    },
  ] as const;
  return (
    <View className="flex-row flex-wrap gap-2" testID="desk.actions">
      {items
        .filter((i) => i.on)
        .map((i) => (
          <Button
            key={i.id}
            size="sm"
            variant="secondary"
            accessibilityLabel={i.label}
            testID={`desk.action.${i.id}`}
            onPress={() => {
              void Haptics.selectionAsync();
              router.push(i.href as never);
            }}
          >
            <Icon as={i.icon} size={16} />
            <Button.Label className="font-body-semibold">{i.label}</Button.Label>
          </Button>
        ))}
    </View>
  );
}

function SessionGrid({
  session: s,
  queued,
  onCheckIn,
}: {
  session: ReceptionSession;
  queued: ReadonlySet<string>;
  onCheckIn: (athleteIds: Id<"athlete">[]) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const { width } = useWindowDimensions();
  const gap = 12;
  const columns = deskColumns(width);
  // The screen's own padding is 16 on each side.
  const tileWidth = Math.floor((width - 32 - gap * (columns - 1)) / columns);
  const targets = useMemo(() => checkInAllTargets(s, queued), [s, queued]);

  const checkInAll = () => {
    if (!targets.length) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    Alert.alert(
      t("mobile.desk.board.checkInAllTitle"),
      t("mobile.desk.board.checkInAllBody", { count: targets.length, team: s.teamName }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("mobile.desk.board.checkInAllConfirm"),
          onPress: () =>
            void onCheckIn(targets as Id<"athlete">[]).then((ok) => {
              if (ok) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            }),
        },
      ],
    );
  };

  return (
    <Section title={`${s.title} · ${s.teamName}`}>
      <View className="gap-1">
        <Title className="text-base">
          {time(s.startsAt)}–{time(s.endsAt)} · {s.venue}
        </Title>
        <Text className="font-body text-sm text-muted">
          {t("mobile.frontDesk.counts", {
            here: s.counts.here,
            expected: s.counts.expected,
            notComing: s.counts.notComing,
          })}
        </Text>
      </View>
      <Button
        size="lg"
        isDisabled={!targets.length}
        accessibilityLabel={t("mobile.desk.board.checkInAll")}
        testID="desk.checkInAll"
        onPress={checkInAll}
      >
        <Icon as={ListChecks} size={18} color="accent-foreground" />
        <Button.Label className="font-body-semibold">
          {t("mobile.desk.board.checkInAllCount", { count: targets.length })}
        </Button.Label>
      </Button>
      <View className="flex-row flex-wrap" style={{ gap }} testID="desk.grid">
        {s.arrivals.map((a) => (
          <Tile
            key={a.athleteId}
            a={a}
            width={tileWidth}
            queued={queued.has(a.athleteId)}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              void onCheckIn([a.athleteId]);
            }}
          />
        ))}
      </View>
    </Section>
  );
}

function Tile({
  a,
  width,
  queued,
  onPress,
}: {
  a: ArrivalRow;
  width: number;
  queued: boolean;
  onPress: () => void;
}) {
  const { t } = useI18n();
  const state = tileState(a.state, queued);
  const can = canCheckIn(a.state, queued);
  const label = [
    a.name,
    t(STATE_LABEL[state]),
    queued ? t("mobile.desk.board.queuedTile") : null,
    a.hasMedicalAlert ? t("mobile.desk.board.medicalFlag") : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={can ? t("mobile.frontDesk.checkInLabel", { name: a.name }) : label}
      accessibilityHint={can ? label : undefined}
      accessibilityState={{ disabled: !can }}
      isDisabled={!can}
      testID={`desk.tile.${a.athleteId}`}
      onPress={onPress}
      style={{ width, minHeight: DESK_TILE_MIN }}
      className={`justify-between gap-2 rounded-md border p-3 ${can ? "border-border bg-surface" : "border-border bg-surface-secondary"}`}
    >
      <Text className="font-body-semibold text-base text-foreground" numberOfLines={2}>
        {a.name}
      </Text>
      <View className="flex-row flex-wrap items-center gap-1.5">
        <Pill label={t(STATE_LABEL[state])} tone={TONE[state]} />
        {queued ? <Pill label={t("mobile.desk.board.queuedTile")} tone="warning" /> : null}
        {a.hasMedicalAlert ? (
          <Pill label={t("mobile.desk.board.medicalFlag")} tone="danger" />
        ) : null}
      </View>
    </PressableFeedback>
  );
}

/** End of shift: signs the member out (sending or discarding what is still queued first). */
function EndShift() {
  const { t } = useI18n();
  const { signOut } = useSession();
  const { confirmLeave } = useLeaveGuard();
  return (
    <Button
      variant="tertiary"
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
