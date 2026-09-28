import type { ArrivalRow, ReceptionSession } from "@academorix/api";
import { useDeskCheckIn, useReceptionBoard } from "@academorix/api/react";
import { ARRIVAL_STATE_LABELS, type ArrivalState, type Id } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import * as Haptics from "expo-haptics";
import { PressableFeedback, useToast } from "heroui-native";
import { Check, DoorOpen } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum, Eyebrow, Title } from "@/components/ui/typography";
import { time } from "@/lib/format";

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

export default function FrontDeskScreen() {
  const allowed = useCan("reception.checkin");
  const board = useReceptionBoard(undefined, allowed);
  const [picked, setPicked] = useState<string | null>(null);

  if (!allowed)
    return (
      <View className="flex-1 bg-background">
        <Empty
          icon={DoorOpen}
          title="Front desk isn't part of your role"
          description="Ask an academy admin if you should be checking athletes in."
        />
      </View>
    );

  return (
    <Screen onRefresh={() => board.refetch()}>
      <QueryState query={board}>
        {(b) => {
          const sessions = b.sessions.filter((s) => s.canCheckIn && !s.cancelled);
          if (!sessions.length)
            return (
              <Empty
                icon={DoorOpen}
                title="No sessions to check in today"
                description="Pull down to refresh."
              />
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
              <View className="flex-row gap-3">
                <Stat label="Here" value={b.totals.here} />
                <Stat label="Expected" value={b.totals.expected} />
                <Stat label="Picked up" value={b.totals.pickedUp} />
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
                        accessibilityLabel={`${s.title}, ${s.teamName}, ${time(s.startsAt)}`}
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
            label: "Couldn't check in",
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
          {s.counts.here} here · {s.counts.expected} expected · {s.counts.notComing} not coming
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
                <Pill label={ARRIVAL_STATE_LABELS[a.state]} tone={TONE[a.state]} />
              </View>
              {canMark ? (
                <PressableFeedback
                  accessibilityRole="button"
                  accessibilityLabel={`Check in ${a.name}`}
                  accessibilityState={{ busy: !!pending }}
                  isDisabled={!!pending}
                  onPress={() => mark(a)}
                  className="min-h-12 flex-row items-center gap-1.5 rounded-md bg-accent px-4"
                >
                  <Icon as={Check} size={18} color="accent-foreground" />
                  <Text className="font-body-semibold text-accent-foreground">
                    {pending ? "Checking…" : "Check in"}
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
