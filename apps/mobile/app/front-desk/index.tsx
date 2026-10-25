import type { ArrivalRow, ReceptionSession } from "@academorix/api";
import { useDeskCheckIn, useEffectiveSettings, useReceptionBoard } from "@academorix/api/react";
import { deskBranches, deskBranchShown, type ArrivalState, type Id } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import * as Haptics from "@/lib/haptics";
import { PressableFeedback } from "heroui-native";
import { Check, DoorOpen } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum, Eyebrow, Title } from "@/components/ui/typography";
import { time } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSharedDesk } from "@/lib/shared-desk";
import { deskActionAllowed } from "@/lib/shared-desk-policy";
import type { AcademorixMessageKey } from "@/lib/message";

/*
 * Front desk — quick check-in at the gate (M9). For staff holding `reception.checkin`:
 * head coaches see their own teams' sessions, desk staff every session. One thumb-sized
 * volt action per athlete ("Check in"); it writes guardian safety's session timeline, so
 * families see "Checked in" live. Starting / ending the session stays on the coach flow.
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

const ARRIVAL_LABEL: Record<ArrivalState, AcademorixMessageKey> = {
  expected: "mobile.frontDesk.state.expected",
  not_coming: "mobile.frontDesk.state.notComing",
  arrived: "mobile.frontDesk.state.arrived",
  checked_in: "mobile.frontDesk.state.checkedIn",
  in_session: "mobile.frontDesk.state.inSession",
  done: "mobile.frontDesk.state.done",
  picked_up: "mobile.frontDesk.state.pickedUp",
};

export default function FrontDeskScreen() {
  const { t } = useI18n();
  // A shared desk offers only the academy's allowed desk actions (row 4.40).
  const deskAllows = deskActionAllowed(useSharedDesk(), "checkIn");
  const allowed = useCan("reception.checkin") && deskAllows;
  const board = useReceptionBoard(undefined, allowed);
  const [picked, setPicked] = useState<string | null>(null);
  // Spec 057 V.28: opens on the member's default location; undefined = not picked, null = all.
  const preferred = useEffectiveSettings("user").data?.entries.find(
    (e) => e.key === "frontDesk.defaultBranch",
  )?.value;
  const [branchPick, setBranchPick] = useState<string | null | undefined>(undefined);

  if (!deskAllows)
    return (
      <View className="flex-1 bg-background">
        <Empty icon={DoorOpen} title={t("mobile.sharedDesk.actionOff")} />
      </View>
    );
  if (!allowed)
    return (
      <View className="flex-1 bg-background">
        <Empty
          icon={DoorOpen}
          title={t("mobile.frontDesk.noAccessTitle")}
          description={t("mobile.frontDesk.noAccessDescription")}
        />
      </View>
    );

  return (
    <Screen onRefresh={() => board.refetch()}>
      <QueryState query={board}>
        {(b) => {
          const open = b.sessions.filter((s) => s.canCheckIn && !s.cancelled);
          const branches = deskBranches(open);
          const branch = deskBranchShown(branches, branchPick, preferred);
          const sessions = branch ? open.filter((s) => s.branchId === branch) : open;
          const filter =
            branches.length > 1 ? (
              <View
                accessibilityRole="tablist"
                accessibilityLabel={t("setting.frontDesk.defaultBranch")}
                className="flex-row flex-wrap gap-2"
              >
                {[{ id: null, name: t("mobile.frontDesk.branchAll") }, ...branches].map((x) => {
                  const on = x.id === branch;
                  return (
                    <PressableFeedback
                      key={x.id ?? "all"}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={x.name}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        setBranchPick(x.id);
                      }}
                      className={`rounded-full border px-3 py-1.5 ${on ? "border-accent bg-accent-soft" : "border-border bg-surface"}`}
                    >
                      <Text className="font-body-semibold text-sm text-foreground">{x.name}</Text>
                    </PressableFeedback>
                  );
                })}
              </View>
            ) : null;
          if (!sessions.length)
            return (
              <>
                {filter}
                <Empty
                  icon={DoorOpen}
                  title={t("mobile.frontDesk.emptyTitle")}
                  description={t("mobile.frontDesk.emptyDescription")}
                />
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
              {filter}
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
                        onPress={() => {
                          void Haptics.selectionAsync();
                          setPicked(s.eventId);
                        }}
                        className={`rounded-md border px-3 py-2 ${on ? "border-accent bg-accent-soft" : "border-border bg-surface"}`}
                      >
                        <Text className="font-body-semibold text-sm text-foreground">
                          {s.teamName}
                        </Text>
                        <Text className="font-body text-xs text-muted">{time(s.startsAt)}</Text>
                      </PressableFeedback>
                    );
                  })}
                </View>
              ) : null}
              <SessionRoster s={current} />
            </>
          );
        }}
      </QueryState>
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

function SessionRoster({ s }: { s: ReceptionSession }) {
  const { t } = useI18n();
  const checkIn = useDeskCheckIn();
  const { toast } = useToast();
  const mark = (a: ArrivalRow) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    checkIn.mutate(
      { eventId: s.eventId as Id<"event">, athleteIds: [a.athleteId], stage: "checked_in" },
      {
        onError: (e) =>
          toast.show({
            variant: "danger",
            label: t("mobile.frontDesk.checkInFailed"),
            description: e instanceof Error ? e.message : undefined,
          }),
      },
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
      <View className="mt-3 overflow-hidden rounded-md border border-border bg-surface">
        {s.arrivals.map((a, i) => {
          const canMark = a.state === "expected" || a.state === "arrived";
          const pending = checkIn.isPending && checkIn.variables?.athleteIds.includes(a.athleteId);
          return (
            <View
              key={a.athleteId}
              className={`min-h-14 flex-row items-center gap-3 px-4 py-2 ${i ? "border-t border-border" : ""}`}
            >
              <View className="flex-1 gap-1">
                <Text className="font-body-semibold text-base text-foreground">{a.name}</Text>
                <Pill label={t(ARRIVAL_LABEL[a.state])} tone={TONE[a.state]} />
              </View>
              {canMark ? (
                <PressableFeedback
                  accessibilityRole="button"
                  accessibilityLabel={t("mobile.frontDesk.checkInLabel", { name: a.name })}
                  accessibilityState={{ busy: !!pending }}
                  isDisabled={!!pending}
                  onPress={() => mark(a)}
                  className="min-h-12 flex-row items-center gap-1.5 rounded-md bg-accent px-4"
                >
                  <Icon as={Check} size={18} color="accent-foreground" />
                  <Text className="font-body-semibold text-accent-foreground">
                    {pending ? t("mobile.frontDesk.checkingIn") : t("mobile.frontDesk.checkIn")}
                  </Text>
                </PressableFeedback>
              ) : null}
            </View>
          );
        })}
      </View>
    </Section>
  );
}
