import type { EventDetail } from "@academorix/api";
import { isApiError } from "@academorix/api";
import { useCancelEvent, useChaseRsvps } from "@academorix/api/react";
import { type RsvpStatus } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { BusyButton } from "@/src/components/ui/busy-button";
import {
  Ban,
  BellRing,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ShieldCheck,
  X,
} from "lucide-react-native";
import { useState } from "react";
import { Alert, Platform, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { memberText } from "@/src/functions/member-text.function";
import { AiCard } from "@/src/components/ai/ai-card";
import { ReasonPrompt } from "@/src/components/coach/reason-prompt";
import { attendanceOpen, useNow } from "@/src/components/coach/use-now";
import { RSVP } from "@/src/components/status/status";
import { Icon } from "@/src/components/ui/icon";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Face } from "@/src/components/ui/staff-avatar";
import { Section } from "@/src/components/ui/section";
import { RsvpBar } from "@/src/components/viz/rsvp-bar";
import { EventLoadPanel } from "@/src/components/wearables/event-load-panel";
import { relativeFromNow } from "@/src/functions/format.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useSignedIn } from "@/src/components/session/session";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";

type Rsvps = EventDetail["rsvps"];

const BUCKETS: readonly {
  key: string;
  titleKey: AcademorixMessageKey;
  tone: Tone;
  match: readonly RsvpStatus[];
}[] = [
  {
    key: "going",
    titleKey: RSVP.confirmed.labelKey,
    tone: RSVP.confirmed.tone,
    match: ["confirmed"],
  },
  { key: "awaiting", titleKey: RSVP.pending.labelKey, tone: RSVP.pending.tone, match: ["pending"] },
  {
    key: "not",
    titleKey: RSVP.declined.labelKey,
    tone: RSVP.declined.tone,
    match: ["declined", "cancelled"],
  },
];

/**
 * Coach actions on the event screen (C7): RSVP buckets, chase reminders, cancel,
 * take attendance. Rendered by events/[id] when `detail.canManage`.
 */
export function CoachPanel({ detail }: { detail: EventDetail }) {
  const { t } = useI18n();
  const { event } = detail;
  const { me } = useSignedIn();
  const { toast } = useToast();
  const online = useIsOnline();
  const now = useNow();
  const chase = useChaseRsvps();
  const cancel = useCancelEvent();
  const [prompting, setPrompting] = useState(false);

  const terms = localizedSport(t, event.sportKey).terminology;
  const kind = (event.kind === "match" ? terms.event : terms.training).toLowerCase();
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
            label: chased
              ? t("mobile.event.coach.reminderSent", { count: chased })
              : t("mobile.event.coach.noOneToRemind"),
          });
        },
        onError: (e) =>
          isApiError(e, "resource_exhausted")
            ? toast.show({ variant: "warning", label: t("mobile.event.coach.alreadyReminded") })
            : toastFailure(toast, t("mobile.event.coach.reminderFailed"), e),
      },
    );

  const doCancel = (reason: string) => {
    setPrompting(false);
    if (!reason.trim()) {
      toast.show({ variant: "warning", label: t("mobile.event.coach.reasonRequired") });
      return;
    }
    cancel.mutate(
      { eventId: event.id, reason: reason.trim() },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: t("mobile.event.coach.cancelled", { title: event.title }),
            description: reason.trim(),
          });
        },
        onError: (e) => {
          toastFailure(toast, t("mobile.event.coach.cancelFailed"), e);
        },
      },
    );
  };

  const askCancel = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const title = t("mobile.event.coach.cancelTitle", { kind });
    const message = t("mobile.event.coach.cancelMessage");
    if (Platform.OS === "ios")
      Alert.prompt(
        title,
        message,
        [
          { text: t("mobile.event.coach.keep"), style: "cancel" },
          {
            text: t("mobile.event.coach.cancelAction", { kind }),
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
      <Section title={t("mobile.event.coach.replies")} pictogram="message">
        <RsvpBar rsvp={detail.rsvp} className="px-1" />
        <View className="overflow-hidden rounded-lg border border-border bg-surface">
          {BUCKETS.map((b, i) => (
            <Bucket
              key={b.key}
              id={b.key}
              sportKey={event.sportKey}
              title={t(b.titleKey)}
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
            <BusyButton
              busy={chase.isPending}
              testID="event.sendReminder"
              variant="secondary"
              className="min-h-11"
              onPress={sendReminder}
              isDisabled={chase.isPending || pending === 0 || !online}
              accessibilityLabel={
                pending
                  ? t("mobile.event.coach.sendReminderA11y", { count: pending })
                  : t("mobile.event.coach.everyoneReplied")
              }
            >
              <Icon as={BellRing} size={16} />
              <Button.Label className="font-body-semibold">
                {pending
                  ? t("mobile.event.coach.sendReminder", { count: pending })
                  : t("mobile.event.coach.everyoneReplied")}
              </Button.Label>
            </BusyButton>
            {detail.lastChasedAt ? (
              <Text className="text-center font-body text-xs text-muted">
                {t("mobile.event.coach.lastReminded", {
                  when: relativeFromNow(detail.lastChasedAt, now),
                })}
              </Text>
            ) : null}
          </View>
        ) : null}

        {event.status !== "cancelled" &&
        (attendanceTaken || attendanceOpen(event.startsAt, now)) ? (
          <Button
            testID="event.takeAttendance"
            variant={attendanceTaken ? "secondary" : "primary"}
            className="min-h-11"
            accessibilityLabel={
              attendanceTaken
                ? t("mobile.event.coach.viewAttendance")
                : t("mobile.event.coach.takeAttendance")
            }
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
              {attendanceTaken
                ? t("mobile.event.coach.viewAttendance")
                : t("mobile.event.coach.takeAttendance")}
            </Button.Label>
          </Button>
        ) : null}

        {event.status !== "cancelled" ? (
          <Button
            testID="event.sessionSafety"
            variant="secondary"
            className="min-h-11"
            onPress={() =>
              router.push({ pathname: "/safety/session/[eventId]", params: { eventId: event.id } })
            }
            accessibilityLabel={t("mobile.event.coach.safetyA11y")}
          >
            <Icon as={ShieldCheck} size={16} />
            <Button.Label className="font-body-semibold">
              {t("mobile.event.coach.safety")}
            </Button.Label>
          </Button>
        ) : null}

        {!online && scheduled && (!started || isHeadCoach) ? (
          <Text
            testID="event.offlineNote"
            className="text-center font-body text-xs text-muted"
            accessibilityLiveRegion="polite"
          >
            {t("mobile.offline.needsConnection")}
          </Text>
        ) : null}

        {isHeadCoach && scheduled ? (
          <BusyButton
            busy={cancel.isPending}
            testID="event.cancel"
            variant="danger-soft"
            className="min-h-11"
            onPress={askCancel}
            isDisabled={cancel.isPending || !online}
          >
            <Icon as={Ban} size={16} color="danger" />
            <Button.Label className="font-body-semibold">
              {t("mobile.event.coach.cancelAction", { kind })}
            </Button.Label>
          </BusyButton>
        ) : null}
      </View>

      {/* Footbar data for a finished session / match (hidden when no one has a tracker). */}
      {event.status !== "cancelled" && new Date(event.endsAt).getTime() <= now.getTime() ? (
        <EventLoadPanel eventId={event.id} />
      ) : null}

      {/* Academorix AI: opens the assistant; it never writes notes itself. */}
      {event.status !== "cancelled" &&
      (attendanceTaken || new Date(event.endsAt).getTime() <= now.getTime()) ? (
        <AiCard
          topic="coach.session-notes"
          title={t("mobile.event.coach.draftNotes")}
          description={t("mobile.event.coach.draftNotesDescription")}
          record={{ kind: "event", id: event.id, label: event.title }}
        />
      ) : null}

      {Platform.OS !== "ios" && prompting ? (
        <ReasonPrompt
          open
          title={t("mobile.event.coach.cancelTitle", { kind })}
          message={t("mobile.event.coach.cancelMessage")}
          confirmLabel={t("mobile.event.coach.cancelAction", { kind })}
          onCancel={() => setPrompting(false)}
          onConfirm={doCancel}
        />
      ) : null}
    </View>
  );
}

function Bucket({
  id,
  sportKey,
  title,
  tone,
  rsvps,
  first,
  initiallyOpen,
}: {
  id: string;
  sportKey: string;
  title: string;
  tone: Tone;
  rsvps: Rsvps;
  first: boolean;
  initiallyOpen: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(initiallyOpen);
  const sorted = [...rsvps].sort((a, b) => a.athlete.firstName.localeCompare(b.athlete.firstName));
  return (
    <View className={first ? "" : "border-t border-border"}>
      <PressableScale
        testID={`event.replies.${id}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled: rsvps.length === 0 }}
        accessibilityLabel={`${title}, ${rsvps.length}`}
        disabled={rsvps.length === 0}
        onPress={() => setOpen((o) => !o)}
        className="min-h-12 flex-row items-center gap-3 px-4 py-3"
      >
        <Pill label={String(rsvps.length)} tone={tone} icon={tone === "neutral" ? X : undefined} />
        <Text className="flex-1 font-body-semibold text-base text-foreground">{title}</Text>
        {rsvps.length ? (
          <Icon as={open ? ChevronDown : ChevronRight} mirror={!open} size={16} color="muted" />
        ) : null}
      </PressableScale>
      {open && rsvps.length ? (
        <View className="gap-3 px-4 pb-3">
          {sorted.map((r) => {
            const name = `${r.athlete.firstName} ${r.athlete.lastName}`;
            return (
              <View
                key={r.athleteId}
                accessible
                accessibilityLabel={
                  r.note
                    ? t("mobile.event.coach.replyReasonA11y", {
                        name,
                        status: title,
                        reason: r.note,
                      })
                    : `${name}, ${title}`
                }
                className="gap-1.5"
              >
                <View className="flex-row items-center gap-3">
                  <Face
                    kind="athlete"
                    size="sm"
                    firstName={r.athlete.firstName}
                    lastName={r.athlete.lastName}
                    photoUrl={r.athlete.photoUrl}
                    seed={r.athleteId}
                    sportKey={sportKey}
                  />
                  <Text className="flex-1 font-body text-sm text-foreground">{name}</Text>
                  {r.status === "cancelled" ? (
                    <Pill label={t(RSVP.cancelled.labelKey)} tone="danger" />
                  ) : null}
                </View>
                {r.note ? (
                  <View className="ms-11 rounded-md bg-surface-secondary px-3 py-2">
                    <Text numberOfLines={3} className="font-body text-sm text-foreground">
                      {memberText(`“${r.note}”`)}
                    </Text>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
