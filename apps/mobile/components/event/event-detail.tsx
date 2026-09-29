import type { EventDetail } from "@academorix/api";
import { useEvent } from "@academorix/api/react";
import { sport, type CoachRole, type Id } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback, useToast } from "heroui-native";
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
import type { ReactNode } from "react";
import { Linking, Platform, Pressable, Text, View } from "react-native";

import { CoachPanel } from "@/components/event/coach-panel";
import { ConflictBanner } from "@/components/schedule/conflict-banner";
import { FamilyPanel } from "@/components/event/family-panel";
import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { BigNum, Title } from "@/components/ui/typography";
import { ProgrammeTag } from "@/components/brand/programme-tag";
import { SportIcon } from "@/components/coach/sport-icon";
import { addEventToCalendar } from "@/lib/calendar";
import { longDate, time, timeRange } from "@/lib/format";

const ROLE: Record<CoachRole, string> = { head_coach: "Head coach", assistant: "Assistant" };

const OUTCOME: Record<"win" | "draw" | "loss", { short: string; label: string; tone: Tone }> = {
  win: { short: "W", label: "Win", tone: "success" },
  draw: { short: "D", label: "Draw", tone: "neutral" },
  loss: { short: "L", label: "Loss", tone: "danger" },
};

/** The screen title for an event: the sport's word for a match or a training. */
export function eventKindTitle(detail: EventDetail): string {
  const t = sport(detail.event.sportKey).terminology;
  return detail.event.kind === "match" ? t.event : t.training;
}

/**
 * Event detail body for every persona — header, details, coaches and the panel chosen by the
 * server's `canManage`. Rendered by the `/events/[id]` route and by the coach Today detail
 * pane on tablets; it renders inside a `Screen` and never touches route params.
 */
export function EventDetailBody({ detail: d }: { detail: EventDetail }) {
  return (
    <>
      <Header detail={d} />
      {d.canManage ? <ConflictBanner conflicts={d.conflicts} /> : null}
      <Details detail={d} />
      {d.coaches.length > 0 ? <Coaches detail={d} /> : null}
      {d.canManage ? <CoachPanel detail={d} /> : <FamilyPanel detail={d} />}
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
  const { event, team } = detail;
  const cfg = sport(event.sportKey);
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
          accessibilityLabel={`Open team ${team.name}`}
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

      {cancelled ? (
        <View
          accessible
          accessibilityRole="alert"
          accessibilityLabel={`Cancelled${event.cancelReason ? `: ${event.cancelReason}` : ""}`}
          className="flex-row gap-3 rounded-md border border-danger bg-danger-soft p-4"
        >
          <Icon as={Ban} size={20} color="danger-soft-foreground" />
          <View className="flex-1 gap-0.5">
            <Text className="font-body-bold text-base text-danger-soft-foreground">Cancelled</Text>
            {event.cancelReason ? (
              <Text className="font-body text-sm text-foreground">{event.cancelReason}</Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {result ? (
        <View
          accessible
          accessibilityLabel={`Result: ${OUTCOME[result.outcome].label}, ${result.ours} to ${result.theirs}${event.opponent ? ` against ${event.opponent}` : ""}`}
          className="flex-row items-center gap-4 rounded-md border border-border bg-surface p-4"
        >
          <View
            className={`size-12 items-center justify-center rounded-md ${result.outcome === "win" ? "bg-success-soft" : result.outcome === "loss" ? "bg-danger-soft" : "bg-surface-tertiary"}`}
          >
            <Text
              className={`font-body-bold text-xl ${result.outcome === "win" ? "text-success-soft-foreground" : result.outcome === "loss" ? "text-danger-soft-foreground" : "text-foreground"}`}
            >
              {OUTCOME[result.outcome].short}
            </Text>
          </View>
          <View className="flex-1">
            <BigNum className="text-4xl leading-10">
              {result.ours} – {result.theirs}
            </BigNum>
            <Text className="font-body text-sm text-muted">
              {OUTCOME[result.outcome].label}
              {event.opponent ? ` vs ${event.opponent}` : ""}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Row({
  icon,
  label,
  value,
  onPress,
  accessibilityLabel,
  last = false,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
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
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </View>
      ) : null}
    </View>
  );
  if (!onPress)
    return (
      <View accessible accessibilityLabel={accessibilityLabel ?? `${label}: ${String(value)}`}>
        {body}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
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
  const { event } = detail;
  const cfg = sport(event.sportKey);
  const { toast } = useToast();

  const rows: {
    key: string;
    icon: LucideIcon;
    label: string;
    value: string;
    onPress?: () => void;
    a11y?: string;
  }[] = [
    { key: "date", icon: CalendarDays, label: "Date", value: longDate(event.startsAt) },
    { key: "time", icon: Clock, label: "Time", value: timeRange(event.startsAt, event.endsAt) },
  ];
  if (event.meetAt)
    rows.push({ key: "meet", icon: Flag, label: "Meet at", value: time(event.meetAt) });
  rows.push({
    key: "venue",
    icon: MapPin,
    label: cfg.terminology.venue,
    value: event.venue,
    a11y: `${cfg.terminology.venue}: ${event.venue}. Opens Maps`,
    onPress: () =>
      void openMaps(event.venue).catch(() =>
        toast.show({ variant: "danger", label: "Couldn't open Maps" }),
      ),
  });
  // Upcoming, not cancelled: past sessions have nothing to add.
  if (event.status !== "cancelled" && Date.parse(event.endsAt) > Date.now())
    rows.push({
      key: "add-to-calendar",
      icon: CalendarPlus,
      label: "Calendar",
      value: "Add to my calendar",
      a11y: "Add this event to your phone's calendar",
      onPress: () =>
        void addEventToCalendar({
          title: event.title,
          startsAt: event.startsAt,
          endsAt: event.endsAt,
          location: event.venue,
          notes: event.notes ?? undefined,
        }).then((r) =>
          r.ok
            ? toast.show({ variant: "success", label: "Added to your calendar" })
            : toast.show({
                variant: r.reason === "denied" ? "default" : "danger",
                label:
                  r.reason === "denied"
                    ? "Allow calendar access in Settings to add events"
                    : "Couldn't add it to your calendar",
              }),
        ),
    });
  if (event.opponent) {
    const side = event.homeAway === "home" ? "Home" : event.homeAway === "away" ? "Away" : null;
    rows.push({
      key: "opponent",
      icon: Swords,
      label: side ? `Opponent · ${side}` : "Opponent",
      value: event.opponent,
    });
  }

  return (
    <View className="gap-4">
      <Card className="py-1">
        {rows.map((r, i) => (
          <Row
            key={r.key}
            icon={r.icon}
            label={r.label}
            value={r.value}
            onPress={r.onPress}
            accessibilityLabel={r.a11y}
            last={i === rows.length - 1}
          />
        ))}
      </Card>
      {event.notes ? (
        <Section title="Notes" pictogram="message">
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
  return (
    <Section title="Coaches" pictogram="coach">
      <Card className="gap-3">
        {detail.coaches.map((c) => {
          const [first = "", ...rest] = c.displayName.split(" ");
          return (
            <View
              key={c.id}
              accessible
              accessibilityLabel={`${c.displayName}, ${ROLE[c.role]}`}
              className="flex-row items-center gap-3"
            >
              <Avatar
                firstName={first}
                lastName={rest.join(" ")}
                photoUrl={c.avatarUrl}
                seed={c.id}
              />
              <View className="flex-1">
                <Text className="font-body-semibold text-base text-foreground">
                  {c.displayName}
                </Text>
                <Text className="font-body text-sm text-muted">{ROLE[c.role]}</Text>
              </View>
            </View>
          );
        })}
      </Card>
    </Section>
  );
}
