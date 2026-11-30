import type { EventDetail } from "@academorix/api";
import { useEvent } from "@academorix/api/react";
import { type CoachRole, type Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import {
  Ban,
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  Clock,
  Flag,
  MapPin,
  NotebookText,
  Swords,
  type LucideIcon,
} from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { PressableFeedback } from "heroui-native";
import { Linking, Platform, Text, View } from "react-native";

import { useNow } from "@/src/components/coach/use-now";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useToast } from "@/src/functions/toast.function";
import { CoachPanel } from "@/src/components/event/coach-panel";
import { ConflictBanner } from "@/src/components/schedule/conflict-banner";
import { FamilyPanel } from "@/src/components/event/family-panel";
import { SessionBookingPanel } from "@/src/components/event/session-booking-panel";
import { AvatarGroup, Face, StaffAvatar } from "@/src/components/ui/staff-avatar";
import { CountUp } from "@/src/components/ui/count-up";
import { ExternalMark } from "@/src/components/ui/external-mark";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import type { Tone } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { ProgrammeTag } from "@/src/components/brand/programme-tag";
import { PermissionPrimerModal, primerStatus } from "@/src/components/onboarding/permission-primer";
import { addEventToCalendar } from "@/src/functions/calendar.function";
import { dayLabel, longDate, time, timeRange } from "@/src/functions/format.function";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import type { AcademorixMessageKey, T } from "@/src/types/message.type";

const ROLE: Record<CoachRole, AcademorixMessageKey> = {
  head_coach: "mobile.event.detail.role.headCoach",
  assistant: "mobile.event.detail.role.assistant",
};

const OUTCOME: Record<
  "win" | "draw" | "loss",
  { shortKey: AcademorixMessageKey; labelKey: AcademorixMessageKey; tone: Tone }
> = {
  win: {
    shortKey: "mobile.event.detail.outcome.shortWin",
    labelKey: "mobile.event.detail.outcome.win",
    tone: "success",
  },
  draw: {
    shortKey: "mobile.event.detail.outcome.shortDraw",
    labelKey: "mobile.event.detail.outcome.draw",
    tone: "neutral",
  },
  loss: {
    shortKey: "mobile.event.detail.outcome.shortLoss",
    labelKey: "mobile.event.detail.outcome.loss",
    tone: "danger",
  },
};

/** The screen title for an event: the sport's word for a match or a training. */
export function eventKindTitle(t: T, detail: EventDetail): string {
  const terms = localizedSport(t, detail.event.sportKey).terminology;
  return detail.event.kind === "match" ? terms.event : terms.training;
}

/**
 * Event detail body for every persona — header, details, coaches and the panel chosen by the
 * server's `canManage`. Rendered by the `/events/[id]` route and by the coach Today detail
 * pane on tablets; it renders inside a `Screen` and never touches route params.
 */
export function EventDetailBody({ detail: d }: { detail: EventDetail }) {
  // The coach's session card: the same poster as the family's (no faces), then the blocks arrive
  // in order. The accent action, Take attendance, lives in the coach panel.
  if (d.canManage)
    return (
      <>
        <FamilyHeader detail={d} faces={false} />
        <Rise index={2} className="gap-6">
          <ConflictBanner conflicts={d.conflicts} />
          <Details detail={d} />
        </Rise>
        {d.coaches.length > 0 ? (
          <Rise index={3}>
            <Coaches detail={d} />
          </Rise>
        ) : null}
        <Rise index={4}>
          <CoachPanel detail={d} />
        </Rise>
      </>
    );
  // Family and athlete: a poster in the programme's tone, then the blocks arrive in order.
  return (
    <>
      <FamilyHeader detail={d} />
      <Rise index={2}>
        <Details detail={d} />
      </Rise>
      {d.coaches.length > 0 ? (
        <Rise index={3}>
          <Coaches detail={d} />
        </Rise>
      ) : null}
      <FamilyPanel detail={d} index={4} />
      <SessionBookingPanel detail={d} />
    </>
  );
}

/** A self-loading event detail for a tablet detail pane (no route, its own scroll view). */
export function EventDetailPane({ id }: { id: Id<"event"> }) {
  const query = useEvent(id);
  const { t } = useI18n();
  return (
    <QueryState query={query} title={t("mobile.queryState.title.session")}>
      {(d) => (
        <Screen onRefresh={() => query.refetch()}>
          <EventDetailBody detail={d} />
        </Screen>
      )}
    </QueryState>
  );
}

function CancelledBanner({ event }: { event: EventDetail["event"] }) {
  const { t } = useI18n();
  return (
    <Notice
      tone="danger"
      icon={Ban}
      tight
      role="alert"
      title={t("mobile.event.detail.cancelled")}
      testID="event.cancelled"
      accessibilityLabel={
        event.cancelReason
          ? t("mobile.event.detail.cancelledReasonA11y", { reason: event.cancelReason })
          : t("mobile.event.detail.cancelled")
      }
    >
      {event.cancelReason ? memberText(event.cancelReason) : null}
    </Notice>
  );
}

/** The score of a played match; each number counts up once. */
function ResultCard({ event }: { event: EventDetail["event"] }) {
  const { t } = useI18n();
  const result = event.result;
  if (!result) return null;
  return (
    <View
      testID="event.result"
      accessible
      accessibilityLabel={t("mobile.event.detail.resultA11y", {
        outcome: t(OUTCOME[result.outcome].labelKey),
        ours: result.ours,
        theirs: result.theirs,
        hasOpponent: event.opponent ? "yes" : "no",
        opponent: event.opponent ?? "",
      })}
      className="flex-row items-center gap-4 rounded-lg border border-border bg-surface p-4"
    >
      <View
        className={`size-12 items-center justify-center rounded-md ${result.outcome === "win" ? "bg-success-soft" : result.outcome === "loss" ? "bg-danger-soft" : "bg-surface-tertiary"}`}
      >
        <Text
          className={`font-body-bold text-xl ${result.outcome === "win" ? "text-success-soft-foreground" : result.outcome === "loss" ? "text-danger-soft-foreground" : "text-foreground"}`}
        >
          {t(OUTCOME[result.outcome].shortKey)}
        </Text>
      </View>
      <View className="flex-1">
        <View className="flex-row items-baseline gap-2">
          <CountUp value={result.ours} className="text-4xl leading-10" />
          <Text className="font-display text-3xl leading-10 text-muted">–</Text>
          <CountUp value={result.theirs} className="text-4xl leading-10" />
        </View>
        <Text className="font-body text-sm text-muted">
          {event.opponent
            ? t("mobile.event.detail.outcomeVs", {
                outcome: t(OUTCOME[result.outcome].labelKey),
                opponent: event.opponent,
              })
            : t(OUTCOME[result.outcome].labelKey)}
        </Text>
      </View>
    </View>
  );
}

/**
 * The top of an event: a poster in the programme's tone (the day and time over
 * the title, the child's drawn face on the end side), the team link, then the cancelled notice
 * and the score when there are any. The poster carries no action: the one accent action of this
 * screen is the "Going" button of the first reply below (the family) or Take attendance (the
 * coach, who sees no faces on the poster: `faces={false}`).
 */
function FamilyHeader({ detail, faces = true }: { detail: EventDetail; faces?: boolean }) {
  const { t } = useI18n();
  const { event, team, rsvps } = detail;
  const cfg = localizedSport(t, event.sportKey);
  const kindLabel = event.kind === "match" ? cfg.terminology.event : cfg.terminology.training;
  const eyebrow = `${kindLabel} · ${dayLabel(event.startsAt)} · ${time(event.startsAt)}`;
  const people = rsvps.map((r) => ({
    id: r.athleteId,
    kind: "athlete" as const,
    firstName: r.athlete.firstName,
    lastName: r.athlete.lastName,
    photoUrl: r.athlete.photoUrl,
    seed: r.athlete.id,
    sportKey: event.sportKey,
  }));
  const only = people.length === 1 ? people[0]! : null;
  return (
    <View className="gap-4">
      <HeroPoster
        index={0}
        testID="event.poster"
        programme={event.sportKey}
        eyebrow={eyebrow}
        title={event.title}
        {...(faces && people.length > 0
          ? {
              cutout: only ? (
                <Face {...only} size="lg" />
              ) : (
                <AvatarGroup people={people} size="base" max={3} />
              ),
            }
          : {})}
      />
      <Rise index={1} className="gap-4">
        <PressableScale
          testID="event.team"
          accessibilityRole="link"
          accessibilityLabel={t("mobile.event.detail.openTeam", { name: team.name })}
          onPress={() => router.push({ pathname: "/teams/[id]", params: { id: team.id } })}
          className="min-h-11 flex-row items-center gap-1 self-start rounded-full px-1"
        >
          <ProgrammeTag sportKey={event.sportKey} />
          <Text className="font-body-semibold text-sm text-muted">{team.name}</Text>
          <Icon as={ChevronRight} mirror size={14} color="muted" />
        </PressableScale>
        {event.status === "cancelled" ? <CancelledBanner event={event} /> : null}
        <ResultCard event={event} />
      </Rise>
    </View>
  );
}

function Row({
  icon,
  label,
  value,
  onPress,
  accessibilityLabel,
  external = false,
  testID,
  last = false,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  /** Pressing leaves the app (Maps): the external mark instead of a chevron. */
  external?: boolean;
  testID?: string;
  last?: boolean;
}) {
  const body = (
    <View className={`flex-row items-start gap-3 py-3 ${last ? "" : "border-b border-border"}`}>
      <View className="size-8 items-center justify-center rounded-sm bg-surface-secondary">
        <Icon as={icon} size={16} color="muted" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="font-body text-xs text-muted">{label}</Text>
        {typeof value === "string" ? (
          <Text
            className={`font-body-semibold text-base ${onPress ? "text-link" : "text-foreground"}`}
          >
            {value}
          </Text>
        ) : (
          value
        )}
      </View>
      {onPress ? (
        <View className="self-center">
          {external ? (
            <ExternalMark size={16} />
          ) : (
            <Icon as={ChevronRight} mirror size={16} color="muted" />
          )}
        </View>
      ) : null}
    </View>
  );
  if (!onPress)
    return (
      <View
        testID={testID}
        accessible
        accessibilityLabel={accessibilityLabel ?? `${label}: ${String(value)}`}
      >
        {body}
      </View>
    );
  return (
    <PressableFeedback
      testID={testID}
      accessibilityRole={external ? "link" : "button"}
      accessibilityLabel={accessibilityLabel ?? `${label}: ${String(value)}`}
      onPress={onPress}
    >
      <PressableFeedback.Highlight />
      {body}
    </PressableFeedback>
  );
}

function openMaps(venue: string) {
  const q = encodeURIComponent(venue);
  const url = Platform.OS === "ios" ? `maps://?q=${q}` : `geo:0,0?q=${q}`;
  return Linking.openURL(url).catch(() =>
    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${q}`),
  );
}

function Details({ detail }: { detail: EventDetail }) {
  const { t } = useI18n();
  const { event } = detail;
  const cfg = localizedSport(t, event.sportKey);
  const { toast } = useToast();
  const [primer, setPrimer] = useState(false);
  const now = useNow(60_000);

  const addToCalendar = () =>
    void addEventToCalendar({
      title: event.title,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      location: event.venue,
      notes: event.notes ?? undefined,
    }).then((r) => {
      if (r.ok) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({ variant: "success", label: t("mobile.event.detail.addedToCalendar") });
        return;
      }
      if (r.reason !== "denied")
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: r.reason === "denied" ? "default" : "danger",
        label:
          r.reason === "denied"
            ? t("mobile.event.detail.calendarDenied")
            : t("mobile.event.detail.calendarFailed"),
      });
    });

  const rows: {
    key: string;
    icon: LucideIcon;
    label: string;
    value: string;
    onPress?: () => void;
    a11y?: string;
    external?: boolean;
  }[] = [
    {
      key: "date",
      icon: CalendarDays,
      label: t("mobile.event.detail.date"),
      value: longDate(event.startsAt),
    },
    {
      key: "time",
      icon: Clock,
      label: t("mobile.event.detail.time"),
      value: timeRange(event.startsAt, event.endsAt),
    },
  ];
  if (event.meetAt)
    rows.push({
      key: "meet",
      icon: Flag,
      label: t("mobile.event.detail.meetAt"),
      value: time(event.meetAt),
    });
  rows.push({
    key: "venue",
    icon: MapPin,
    label: cfg.terminology.venue,
    value: event.venue,
    a11y: t("mobile.event.detail.venueA11y", { venue: cfg.terminology.venue, place: event.venue }),
    external: true,
    onPress: () =>
      void openMaps(event.venue).catch((e: unknown) =>
        toastFailure(toast, t("mobile.event.detail.mapsFailed"), e, {
          fallback: t("mobile.feedback.wentWrong"),
        }),
      ),
  });
  // Upcoming, not cancelled: past sessions have nothing to add.
  if (event.status !== "cancelled" && Date.parse(event.endsAt) > now.getTime())
    rows.push({
      key: "add-to-calendar",
      icon: CalendarPlus,
      label: t("mobile.event.detail.calendar"),
      value: t("mobile.event.detail.addToCalendar"),
      a11y: t("mobile.event.detail.addToCalendarA11y"),
      // First use: the calendar primer before the OS prompt (spec 057 V.34).
      onPress: () =>
        void primerStatus("calendar").then((p) =>
          p === "undetermined" || p === "denied" ? setPrimer(true) : addToCalendar(),
        ),
    });
  if (event.opponent) {
    const side = event.homeAway === "home" ? "home" : event.homeAway === "away" ? "away" : null;
    rows.push({
      key: "opponent",
      icon: Swords,
      label: side
        ? t("mobile.event.detail.opponentSide", { side })
        : t("mobile.event.detail.opponent"),
      value: event.opponent,
    });
  }

  return (
    <View className="gap-4">
      <PermissionPrimerModal
        kind="calendar"
        visible={primer}
        onClose={() => setPrimer(false)}
        onGranted={addToCalendar}
      />
      <Card className="py-1">
        {rows.map((r, i) => (
          <Row
            key={r.key}
            icon={r.icon}
            label={r.label}
            value={r.value}
            onPress={r.onPress}
            accessibilityLabel={r.a11y}
            external={r.external ?? false}
            testID={`event.detail.${r.key}`}
            last={i === rows.length - 1}
          />
        ))}
      </Card>
      {event.notes ? (
        <Section title={t("mobile.tab.notes")} pictogram="message">
          <Card className="flex-row gap-3">
            <Icon as={NotebookText} size={18} color="muted" />
            <Text className="flex-1 font-body text-base leading-6 text-foreground">
              {memberText(event.notes)}
            </Text>
          </Card>
        </Section>
      ) : null}
    </View>
  );
}

function Coaches({ detail }: { detail: EventDetail }) {
  const { t } = useI18n();
  return (
    <Section title={t("mobile.event.detail.coaches")} pictogram="coach">
      <Card className="gap-3">
        {detail.coaches.map((c) => {
          const [first = "", ...rest] = c.displayName.split(" ");
          return (
            <View
              key={c.id}
              accessible
              accessibilityLabel={`${c.displayName}, ${t(ROLE[c.role])}`}
              className="flex-row items-center gap-3"
            >
              <StaffAvatar
                userId={c.userId || null}
                role="coach"
                firstName={first}
                lastName={rest.join(" ")}
                seed={c.id}
              />
              <View className="flex-1">
                <Text className="font-body-semibold text-base text-foreground">
                  {c.displayName}
                </Text>
                <Text className="font-body text-sm text-muted">{t(ROLE[c.role])}</Text>
              </View>
            </View>
          );
        })}
      </Card>
    </Section>
  );
}
