import type { SafetyRosterRow, SessionSafetyView } from "@academorix/api";
import { useAdvanceSession, useSessionSafety } from "@academorix/api/react";
import { SESSION_STAGE_LABELS, type Id, type SessionStage } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Button, Spinner, useToast } from "heroui-native";
import {
  CircleAlert,
  ClipboardPlus,
  EyeOff,
  HeartPulse,
  KeyRound,
  Megaphone,
  MessageSquareWarning,
  ShieldCheck,
  ShieldX,
  Square,
  SquareCheck,
  UserCheck,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { Callout } from "@/components/safety/callout";
import { moduleOn } from "@/lib/config";
import { errorText, splitName } from "@/components/safety/labels";
import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Eyebrow, Title } from "@/components/ui/typography";
import { timeRange } from "@/lib/format";

type Step = Exclude<SessionStage, "picked_up">;

const STAGE_TONE: Record<SessionStage, Tone> = {
  arrived: "info",
  checked_in: "success",
  running: "success",
  ended: "neutral",
  picked_up: "neutral",
};

/**
 * Coach session safety: ratio guard, staff verification, the roster with each athlete's
 * tracker stage, bulk stage actions, pickup verification, incidents, concerns and roll-calls.
 */
export default function SessionSafetyScreen() {
  const { eventId } = useLocalSearchParams<{ eventId: Id<"event"> }>();
  const q = useSessionSafety(eventId);
  return (
    <>
      <Stack.Screen options={{ title: "Session safety" }} />
      <QueryState query={q}>
        {(d) => <Body d={d} eventId={eventId} refetch={q.refetch} />}
      </QueryState>
    </>
  );
}

function Body({
  d,
  eventId,
  refetch,
}: {
  d: SessionSafetyView;
  eventId: Id<"event">;
  refetch: () => Promise<unknown>;
}) {
  const advance = useAdvanceSession();
  const { toast } = useToast();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pendingStage, setPendingStage] = useState<Step | null>(null);
  const present = d.roster.filter((r) => !r.declined);
  const unverified = d.staff.filter((s) => !s.verified);

  const toggle = (id: string) => {
    void Haptics.selectionAsync();
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const run = (stage: Step, scoped: boolean) => {
    const ids = scoped && selected.size ? ([...selected] as Id<"athlete">[]) : [];
    setPendingStage(stage);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    advance.mutate(
      { eventId, athleteIds: ids, stage },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: `${SESSION_STAGE_LABELS[stage]}${ids.length ? ` · ${ids.length} athlete${ids.length === 1 ? "" : "s"}` : ""}`,
            description: "Guardians see it on their tracker.",
          });
          setSelected(new Set());
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: `Couldn't record "${SESSION_STAGE_LABELS[stage]}"`,
            description: errorText(e),
          });
        },
        onSettled: () => setPendingStage(null),
      },
    );
  };

  const scopeLabel = selected.size ? `${selected.size} selected` : "everyone";
  const busy = advance.isPending;

  return (
    <Screen onRefresh={refetch}>
      <View className="gap-1">
        <Eyebrow>{d.session.teamName}</Eyebrow>
        <Title>{d.session.title}</Title>
        <Text className="font-body text-sm text-muted">
          {timeRange(d.session.startsAt, d.session.endsAt)} · {d.session.venue}
        </Text>
      </View>

      {d.activeAlerts.map((a) => (
        <Callout
          key={a.id}
          tone="danger"
          role="alert"
          icon={Megaphone}
          title={`Emergency: ${a.title}`}
          onPress={() => router.push({ pathname: "/safety/roll-call/[id]", params: { id: a.id } })}
          accessibilityHint="Opens the live roll-call"
        >
          {`${a.message} Tap for the roll-call.`}
        </Callout>
      ))}

      {d.ratio.ok ? (
        <Callout tone="success" icon={ShieldCheck} title={`In ratio · ${d.ratio.ratioLabel}`}>
          {`${d.ratio.staffCount} verified staff for ${d.ratio.athleteCount} athletes.`}
        </Callout>
      ) : (
        <Callout
          tone="danger"
          role="alert"
          icon={ShieldX}
          title={d.ratio.blocksStart ? "Below ratio — can't start" : "Below ratio"}
        >
          {d.ratio.message}
        </Callout>
      )}

      <Section title="Staff on duty">
        <View className="overflow-hidden rounded-md border border-border bg-surface">
          {d.staff.map((s, i) => (
            <View
              key={s.staffId}
              accessible
              accessibilityLabel={`${s.name}, ${s.verified ? "verified" : `not verified${s.blockedReason ? `: ${s.blockedReason}` : ""}`}`}
              className={`gap-1 px-4 py-3 ${i ? "border-t border-border" : ""}`}
            >
              <View className="flex-row items-center justify-between gap-2">
                <Text className="font-body-semibold text-base text-foreground">{s.name}</Text>
                <Pill
                  label={s.verified ? "Verified" : "Not verified"}
                  tone={s.verified ? "success" : "danger"}
                />
              </View>
              {s.blockedReason ? (
                <Text className="font-body text-xs text-danger">{s.blockedReason}</Text>
              ) : null}
            </View>
          ))}
        </View>
        {unverified.length ? (
          <Text className="px-1 font-body text-xs text-muted">
            Unverified staff don't count towards the ratio. The academy office can update
            credentials.
          </Text>
        ) : null}
      </Section>

      <Section
        title={`Roster · ${present.length}`}
        action={selected.size ? "Clear" : "Select all"}
        onAction={() =>
          setSelected(
            selected.size
              ? new Set()
              : new Set(present.filter((r) => !r.pickedUpBy).map((r) => r.athleteId)),
          )
        }
      >
        <View className="overflow-hidden rounded-md border border-border bg-surface">
          {d.roster.map((r, i) => (
            <RosterRow
              key={r.athleteId}
              row={r}
              first={i === 0}
              selected={selected.has(r.athleteId)}
              onToggle={() => toggle(r.athleteId)}
              eventId={eventId}
            />
          ))}
        </View>
        <Text className="px-1 font-body text-xs text-muted">
          Tap athletes to select; Arrived and Check in apply to {scopeLabel}.
        </Text>
      </Section>

      <View className="gap-2">
        <View className="flex-row gap-2">
          <StageButton
            label="Arrived"
            stage="arrived"
            pending={pendingStage}
            busy={busy}
            onPress={() => run("arrived", true)}
            scope={scopeLabel}
          />
          <StageButton
            label="Check in"
            stage="checked_in"
            pending={pendingStage}
            busy={busy}
            onPress={() => run("checked_in", true)}
            scope={scopeLabel}
          />
        </View>
        {!d.started ? (
          <Button
            size="lg"
            variant={d.canStart ? "primary" : "secondary"}
            isDisabled={busy}
            onPress={() => run("running", false)}
            accessibilityLabel={
              d.canStart ? "Start session" : `Start session. Blocked: ${d.ratio.message}`
            }
          >
            {pendingStage === "running" ? (
              <Spinner size="sm" />
            ) : !d.canStart ? (
              <Icon as={CircleAlert} size={16} color="danger" />
            ) : null}
            <Button.Label className="font-body-semibold">
              {d.canStart ? "Start session" : "Start session (below ratio)"}
            </Button.Label>
          </Button>
        ) : (
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => run("ended", false)}
            accessibilityLabel="End session"
          >
            {pendingStage === "ended" ? <Spinner size="sm" /> : null}
            <Button.Label className="font-body-semibold">End session</Button.Label>
          </Button>
        )}
      </View>

      <Section title="Safety actions">
        <View className="gap-2">
          <Button
            variant="secondary"
            onPress={() =>
              router.push({ pathname: "/safety/verify/[eventId]", params: { eventId } })
            }
          >
            <Icon as={KeyRound} size={16} />
            <Button.Label className="font-body-semibold">Verify pickup</Button.Label>
          </Button>
          <Button
            variant="secondary"
            onPress={() =>
              router.push({ pathname: "/safety/report-incident", params: { eventId } })
            }
          >
            <Icon as={ClipboardPlus} size={16} />
            <Button.Label className="font-body-semibold">Report an incident</Button.Label>
          </Button>
          {moduleOn("raiseConcern") ? (
            <Button
              variant="danger-soft"
              onPress={() => router.push({ pathname: "/safety/concern", params: { eventId } })}
            >
              <Icon as={MessageSquareWarning} size={16} color="danger" />
              <Button.Label className="font-body-semibold">I'm concerned</Button.Label>
            </Button>
          ) : null}
        </View>
      </Section>
    </Screen>
  );
}

function StageButton({
  label,
  stage,
  pending,
  busy,
  scope,
  onPress,
}: {
  label: string;
  stage: Step;
  pending: Step | null;
  busy: boolean;
  scope: string;
  onPress: () => void;
}) {
  return (
    <Button
      className="flex-1"
      variant="secondary"
      isDisabled={busy}
      onPress={onPress}
      accessibilityLabel={`Mark ${scope} ${label.toLowerCase()}`}
    >
      {pending === stage ? <Spinner size="sm" /> : <Icon as={UserCheck} size={16} />}
      <Button.Label className="font-body-semibold">{label}</Button.Label>
    </Button>
  );
}

function RosterRow({
  row: r,
  first,
  selected,
  onToggle,
  eventId,
}: {
  row: SafetyRosterRow;
  first: boolean;
  selected: boolean;
  onToggle: () => void;
  eventId: Id<"event">;
}) {
  const { firstName, lastName } = splitName(r.name);
  const stage = r.declined ? "Not coming" : r.stage ? SESSION_STAGE_LABELS[r.stage] : "Not arrived";
  const tone: Tone = r.declined ? "neutral" : r.stage ? STAGE_TONE[r.stage] : "warning";
  const selectable = !r.declined && !r.pickedUpBy;
  return (
    <View
      className={`flex-row items-center gap-3 px-3 py-2.5 ${first ? "" : "border-t border-border"}`}
    >
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: selected, disabled: !selectable }}
        accessibilityLabel={`${r.name}, ${stage}${r.pickedUpBy ? `, picked up by ${r.pickedUpBy}` : ""}${r.mediaConsent ? "" : ", no photos"}${r.hasMedicalAlert ? ", has a medical alert" : ""}`}
        disabled={!selectable}
        onPress={onToggle}
        className="flex-1 flex-row items-center gap-3"
      >
        <Icon
          as={selected ? SquareCheck : Square}
          size={20}
          color={selectable ? (selected ? "foreground" : "muted") : "muted"}
        />
        <View>
          <Avatar
            firstName={firstName}
            lastName={lastName}
            photoUrl={r.mediaConsent ? r.photoUrl : null}
            size="sm"
            seed={r.athleteId}
          />
          {!r.mediaConsent ? (
            <View className="absolute -bottom-1 -end-1 size-4 items-center justify-center rounded-full border border-border bg-surface">
              <Icon as={EyeOff} size={10} color="muted" />
            </View>
          ) : null}
        </View>
        <View className="flex-1 gap-0.5">
          <Text
            numberOfLines={1}
            className={`font-body-semibold text-sm ${r.declined ? "text-muted" : "text-foreground"}`}
          >
            {r.name}
          </Text>
          <View className="flex-row flex-wrap items-center gap-1.5">
            <Pill label={stage} tone={tone} />
            {!r.mediaConsent ? (
              <Text className="font-body text-xs text-muted">No photos</Text>
            ) : null}
          </View>
          {r.pickedUpBy ? (
            <Text className="font-body text-xs text-muted">Picked up by {r.pickedUpBy}</Text>
          ) : null}
        </View>
      </Pressable>
      {r.hasMedicalAlert && !moduleOn("medicalRecords") ? (
        // Medical cards are off here (pilot: medical status only): keep the alert, no dead link.
        <View
          accessible
          accessibilityLabel={`Medical alert for ${r.name}`}
          className="size-9 items-center justify-center rounded-full bg-danger-soft"
        >
          <Icon as={HeartPulse} size={18} color="danger-soft-foreground" />
        </View>
      ) : r.hasMedicalAlert ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Medical alert for ${r.name}. Open medical card`}
          hitSlop={8}
          onPress={() =>
            router.push({
              pathname: "/safety/medical/[athleteId]",
              params: { athleteId: r.athleteId, eventId },
            })
          }
          className="size-9 items-center justify-center rounded-full bg-danger-soft"
        >
          <Icon as={HeartPulse} size={18} color="danger-soft-foreground" />
        </Pressable>
      ) : null}
    </View>
  );
}
