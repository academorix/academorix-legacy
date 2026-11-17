import type { EventDetail } from "@academorix/api";
import { useEvent } from "@academorix/api/react";
import { type CoachRole, type Id } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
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
import { Linking, Platform, Pressable, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { CoachPanel } from "@/components/event/coach-panel";
import { ConflictBanner } from "@/components/schedule/conflict-banner";
import { FamilyPanel } from "@/components/event/family-panel";
import { SessionBookingPanel } from "@/components/event/session-booking-panel";
import { AvatarGroup, Face, StaffAvatar } from "@/components/ui/staff-avatar";
import { CountUp } from "@/components/ui/count-up";
import { ExternalMark } from "@/components/ui/external-mark";
import { HeroPoster } from "@/components/ui/hero-poster";
import { Icon } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/press";
import { Rise } from "@/components/ui/rise";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { BigNum, Title } from "@/components/ui/typography";
import { ProgrammeTag } from "@/components/brand/programme-tag";
import { SportIcon } from "@/components/coach/sport-icon";
import { PermissionPrimerModal, primerStatus } from "@/components/onboarding/permission-primer";
import { addEventToCalendar } from "@/lib/calendar";
import { dayLabel, longDate, time, timeRange } from "@/lib/format";
import { localizedSport } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey, T } from "@/lib/message";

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
  // The coach's session card keeps its own layout (it has its own item, C-coach-today).
  if (d.canManage)
    return (
      <>
        <Header detail={d} />
        <ConflictBanner conflicts={d.conflicts} />
        <Details detail={d} />
        {d.coaches.length > 0 ? <Coaches detail={d} /> : null}
        <CoachPanel detail={d} />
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
  return (
    <QueryState query={query}>
      {(d) => (
        <Screen onRefresh={() => query.refetch()}>
          <EventDetailBody detail={d} />
        </Screen>
      )}
    </QueryState>
  );
}

function Header({ detail }: { detail: EventDetail }) {
  const { t } = useI18n();
  const { event, team } = detail;
  const cfg = localizedSport(t, event.sportKey);
  const kindLabel = event.kind === "match" ? cfg.terminology.event : cfg.terminology.training;
  const cancelled = event.status === "cancelled";
  const result = event.result;

  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap items-center gap-2">
        <ProgrammeTag sportKey={event.sportKey} />
        <Pill label={kindLabel} tone="accent" />
        <PressableFeedback
          accessibilityRole="link"
          accessibilityLabel={t("mobile.event.detail.openTeam", { name: team.name })}
          onPress={() => router.push({ pathname: "/teams/[id]", params: { id: team.id } })}
          className="flex-row items-center gap-1 rounded-full px-1 py-1"
        >
          <Text className="font-body-semibold text-sm text-muted">{team.name}</Text>
          <Icon as={ChevronRight} mirror size={14} color="muted" />
        </PressableFeedback>
      </View>
      <View className="flex-row items-start gap-3">
        <SportIcon sportKey={event.sportKey} size={32} />
        <Title className={`flex-1 ${cancelled ? "line-through opacity-60" : ""}`}>
          {event.title}
        </Title>
      </View>

      {cancelled ? <CancelledBanner event={event} /> : null}

      {result ? (
        <View
          accessible
          accessibilityLabel={t("mobile.event.detail.resultA11y", {
            outcome: t(OUTCOME[result.outcome].labelKey),
            ours: result.ours,
            theirs: result.theirs,
            hasOpponent: event.opponent ? "yes" : "no",
            opponent: event.opponent ?? "",
          })}
          className="flex-row items-center gap-4 rounded-md border border-border bg-surface p-4"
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
            <BigNum className="text-4xl leading-10">
              {result.ours} – {result.theirs}
            </BigNum>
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
      ) : null}
    </View>
  );
}

function CancelledBanner({ event }: { event: EventDetail["event"] }) {
  const { t } = useI18n();
  return (
    <View
      testID="event.cancelled"
      accessible
      accessibilityRole="alert"
      accessibilityLabel={
        event.cancelReason
          ? t("mobile.event.detail.cancelledReasonA11y", { reason: event.cancelReason })
          : t("mobile.event.detail.cancelled")
      }
      className="flex-row gap-3 rounded-md border border-danger bg-danger-soft p-4"
    >
      <Icon as={Ban} size={20} color="danger-soft-foreground" />
      <View className="flex-1 gap-0.5">
        <Text className="font-body-bold text-base text-danger-soft-foreground">
          {t("mobile.event.detail.cancelled")}
        </Text>
        {event.cancelReason ? (
          <Text className="font-body text-sm text-foreground">{event.cancelReason}</Text>
        ) : null}
      </View>
    </View>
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
 * The family and athlete top of an event: a poster in the programme's tone (the day and time over
 * the title, the child's drawn face on the end side), the team link, then the cancelled notice
 * and the score when there are any. The poster carries no action: the one accent action of this
 * screen is the "Going" button of the first reply below.
 */
function FamilyHeader({ detail }: { detail: EventDetail }) {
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
        {...(people.length > 0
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
    <Pressable
      testID={testID}
      accessibilityRole={external ? "link" : "button"}
      accessibilityLabel={accessibilityLabel ?? `${label}: ${String(value)}`}
      onPress={onPress}
    >
      {body}
    </Pressable>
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
      void openMaps(event.venue).catch(() => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({ variant: "danger", label: t("mobile.event.detail.mapsFailed") });
      }),
  });
  // Upcoming, not cancelled: past sessions have nothing to add.
  if (event.status !== "cancelled" && Date.parse(event.endsAt) > Date.now())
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
              {event.notes}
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
