import type { EventDetail } from "@academorix/api";
import { isApiError } from "@academorix/api";
import { useCancelEvent, useChaseRsvps } from "@academorix/api/react";
import { sport, type RsvpStatus } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { Button, Spinner, useToast } from "heroui-native";
import {
  Ban,
  BellRing,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ShieldCheck,
} from "lucide-react-native";
import { useState } from "react";
import { Alert, Platform, Pressable, Text, View } from "react-native";

import { AiCard } from "@/components/ai/ai-card";
import { ReasonPrompt } from "@/components/coach/reason-prompt";
import { attendanceOpen, useNow } from "@/components/coach/use-now";
import { RSVP } from "@/components/status";
import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { Pill, type Tone } from "@/components/ui/pill";
import { Section } from "@/components/ui/section";
import { RsvpBar } from "@/components/viz/rsvp-bar";
import { EventLoadPanel } from "@/components/wearables/event-load-panel";
import { relativeFromNow } from "@/lib/format";
import { useSignedIn } from "@/lib/session";

type Rsvps = EventDetail["rsvps"];

const BUCKETS: readonly { key: string; title: string; tone: Tone; match: readonly RsvpStatus[] }[] =
  [
    { key: "going", title: RSVP.confirmed.label, tone: RSVP.confirmed.tone, match: ["confirmed"] },
    { key: "awaiting", title: RSVP.pending.label, tone: RSVP.pending.tone, match: ["pending"] },
    {
      key: "not",
      title: RSVP.declined.label,
      tone: RSVP.declined.tone,
      match: ["declined", "cancelled"],
    },
  ];

/**
 * Coach actions on the event screen (C7): RSVP buckets, chase reminders, cancel,
 * take attendance. Rendered by events/[id] when `detail.canManage`.
 */
export function CoachPanel({ detail }: { detail: EventDetail }) {
  const { event } = detail;
  const { me } = useSignedIn();
  const { toast } = useToast();
  const now = useNow();
  const chase = useChaseRsvps();
  const cancel = useCancelEvent();
  const [prompting, setPrompting] = useState(false);

  const t = sport(event.sportKey).terminology;
  const kind = (event.kind === "match" ? t.event : t.training).toLowerCase();
  const scheduled = event.status === "scheduled";
  const started = new Date(event.startsAt).getTime() <= now.getTime();
  const pending = detail.rsvps.filter((r) => r.status === "pending").length;
  // Presentation only — the server re-checks the head-coach role on cancel.
  const isHeadCoach = detail.coaches.some((c) => c.id === me.staffId && c.role === "head_coach");
  const sheetState = detail.attendance?.state;
  const attendanceTaken = sheetState === "submitted" || sheetState === "confirmed";

  const sendReminder = () =>
    chase.mutate(
      { eventId: event.id },
      {
        onSuccess: ({ chased }) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: chased ? `Reminder sent · ${chased} awaiting reply` : "No one to remind",
          });
        },
        onError: (e) =>
          toast.show(
            isApiError(e, "resource_exhausted")
              ? { variant: "warning", label: "Already reminded in the last 24h" }
              : {
                  variant: "danger",
                  label: "Couldn't send reminder",
                  description: e instanceof Error ? e.message : undefined,
                },
          ),
      },
    );

  const doCancel = (reason: string) => {
    setPrompting(false);
    if (!reason.trim()) {
      toast.show({ variant: "warning", label: "A reason is required to cancel" });
      return;
    }
    cancel.mutate(
      { eventId: event.id, reason: reason.trim() },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: `${event.title} cancelled`,
            description: reason.trim(),
          });
        },
        onError: (e) =>
          toast.show({
            variant: "danger",
            label: "Couldn't cancel",
            description: e instanceof Error ? e.message : undefined,
          }),
      },
    );
  };

  const askCancel = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const title = `Cancel this ${kind}?`;
    const message = "Families will see this reason on the event.";
    if (Platform.OS === "ios")
      Alert.prompt(
        title,
        message,
        [
          { text: "Keep", style: "cancel" },
          {
            text: `Cancel ${kind}`,
            style: "destructive",
            onPress: (v?: string) => doCancel(v ?? ""),
          },
        ],
        "plain-text",
      );
    else setPrompting(true);
  };

  return (
    <View className="gap-6">
      <Section title="Replies" pictogram="message">
        <RsvpBar rsvp={detail.rsvp} className="px-1" />
        <View className="overflow-hidden rounded-md border border-border bg-surface">
          {BUCKETS.map((b, i) => (
            <Bucket
              key={b.key}
              title={b.title}
              tone={b.tone}
              rsvps={detail.rsvps.filter((r) => b.match.includes(r.status))}
              first={i === 0}
              initiallyOpen={b.key === "awaiting" && pending > 0}
            />
          ))}
        </View>
      </Section>

      <View className="gap-3">
        {scheduled && !started ? (
          <View className="gap-1.5">
            <Button
              variant="secondary"
              onPress={sendReminder}
              isDisabled={chase.isPending || pending === 0}
              accessibilityLabel={
                pending ? `Send reminder to ${pending} awaiting reply` : "Everyone has replied"
              }
            >
              {chase.isPending ? <Spinner size="sm" /> : <Icon as={BellRing} size={16} />}
              <Button.Label className="font-body-semibold">
                {pending ? `Send reminder (${pending})` : "Everyone has replied"}
              </Button.Label>
            </Button>
            {detail.lastChasedAt ? (
              <Text className="text-center font-body text-xs text-muted">
                Last reminded {relativeFromNow(detail.lastChasedAt, now)}
              </Text>
            ) : null}
          </View>
        ) : null}

        {event.status !== "cancelled" &&
        (attendanceTaken || attendanceOpen(event.startsAt, now)) ? (
          <Button
            variant={attendanceTaken ? "secondary" : "primary"}
            onPress={() =>
              router.push({ pathname: "/attendance/[eventId]", params: { eventId: event.id } })
            }
          >
            <Icon
              as={ClipboardCheck}
              size={16}
              color={attendanceTaken ? "foreground" : "accent-foreground"}
            />
            <Button.Label className="font-body-semibold">
              {attendanceTaken ? "View attendance" : "Take attendance"}
            </Button.Label>
          </Button>
        ) : null}

        {event.status !== "cancelled" ? (
          <Button
            variant="secondary"
            onPress={() =>
              router.push({ pathname: "/safety/session/[eventId]", params: { eventId: event.id } })
            }
            accessibilityLabel="Session safety: ratio, check-in, pickup, incidents"
          >
            <Icon as={ShieldCheck} size={16} />
            <Button.Label className="font-body-semibold">Session safety</Button.Label>
          </Button>
        ) : null}

        {isHeadCoach && scheduled ? (
          <Button variant="danger-soft" onPress={askCancel} isDisabled={cancel.isPending}>
            {cancel.isPending ? <Spinner size="sm" /> : <Icon as={Ban} size={16} color="danger" />}
            <Button.Label className="font-body-semibold">Cancel {kind}</Button.Label>
          </Button>
        ) : null}
      </View>

      {/* Footbar data for a finished session / match (hidden when no one has a tracker). */}
      {event.status !== "cancelled" && new Date(event.endsAt).getTime() <= now.getTime() ? (
        <EventLoadPanel eventId={event.id} />
      ) : null}

      {/* Academorix AI (coming soon): opens the assistant; it never writes notes itself. */}
      {event.status !== "cancelled" &&
      (attendanceTaken || new Date(event.endsAt).getTime() <= now.getTime()) ? (
        <AiCard
          topic="coach.session-notes"
          title="Draft session notes"
          description="Will draft notes from attendance and replies for you to edit and save."
          record={{ kind: "event", id: event.id, label: event.title }}
        />
      ) : null}

      {Platform.OS !== "ios" && prompting ? (
        <ReasonPrompt
          open
          title={`Cancel this ${kind}?`}
          message="Families will see this reason on the event."
          confirmLabel={`Cancel ${kind}`}
          onCancel={() => setPrompting(false)}
          onConfirm={doCancel}
        />
      ) : null}
    </View>
  );
}

function Bucket({
  title,
  tone,
  rsvps,
  first,
  initiallyOpen,
}: {
  title: string;
  tone: Tone;
  rsvps: Rsvps;
  first: boolean;
  initiallyOpen: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const sorted = [...rsvps].sort((a, b) => a.athlete.firstName.localeCompare(b.athlete.firstName));
  return (
    <View className={first ? "" : "border-t border-border"}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled: rsvps.length === 0 }}
        accessibilityLabel={`${title}, ${rsvps.length}`}
        disabled={rsvps.length === 0}
        onPress={() => setOpen((o) => !o)}
        className="flex-row items-center gap-3 px-4 py-3"
      >
        <Pill label={String(rsvps.length)} tone={tone} />
        <Text className="flex-1 font-body-semibold text-base text-foreground">{title}</Text>
        {rsvps.length ? (
          <Icon as={open ? ChevronDown : ChevronRight} mirror={!open} size={16} color="muted" />
        ) : null}
      </Pressable>
      {open && rsvps.length ? (
        <View className="gap-2 px-4 pb-3">
          {sorted.map((r) => (
            <View key={r.athleteId} className="flex-row items-center gap-3">
              <Avatar
                firstName={r.athlete.firstName}
                lastName={r.athlete.lastName}
                photoUrl={r.athlete.photoUrl}
                seed={r.athleteId}
                size="sm"
              />
              <View className="flex-1">
                <Text className="font-body text-sm text-foreground">
                  {r.athlete.firstName} {r.athlete.lastName}
                </Text>
                {r.note ? (
                  <Text numberOfLines={2} className="font-body text-xs text-muted">
                    “{r.note}”
                  </Text>
                ) : null}
              </View>
              {r.status === "cancelled" ? (
                <Pill label={RSVP.cancelled.label} tone="danger" />
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
