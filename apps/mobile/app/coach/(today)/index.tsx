import type { EventSummary } from "@academorix/api";
import { useCoachToday } from "@academorix/api/react";
import { router } from "expo-router";
import { Button, Skeleton } from "heroui-native";
import { sport } from "@academorix/domain";
import {
  ChevronRight,
  ClipboardCheck,
  Clock,
  Crosshair,
  MapPin,
  ShieldCheck,
} from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { CommunityStrip } from "@/components/community/home-strip";
import { FirstRunChecklist } from "@/components/onboarding/first-run-checklist";
import { AiCard } from "@/components/ai/ai-card";
import { AtRiskList, WorkloadCard } from "@/components/coach/insights";
import { attendanceOpen, useNow } from "@/components/coach/use-now";
import { AcademyHeader } from "@/components/brand/academy-header";
import { Pictogram, type PictoName } from "@/components/brand/pictogram";
import { EventDetailPane } from "@/components/event/event-detail";
import { FrontDeskEntry } from "@/components/front-desk/front-desk-entry";
import { CoachSessionRow } from "@/components/coach/session-row";
import { TrialSessions } from "@/components/coach/trial-sessions";
import { CoachPrivateSessions } from "@/components/private-sessions/coach-private-sessions";
import { SnapshotCards } from "@/components/reports/snapshot-cards";
import { DetailPlaceholder, MasterDetail, useIsWide } from "@/components/ui/adaptive";
import { Icon } from "@/components/ui/icon";
import { QueryState, Screen } from "@/components/ui/screen";
import { Empty } from "@/components/ui/empty";
import { Section } from "@/components/ui/section";
import { CountUp } from "@/components/ui/count-up";
import { HeroPoster } from "@/components/ui/hero-poster";
import { PressableScale } from "@/components/ui/press";
import { Rise } from "@/components/ui/rise";
import { StripeRow } from "@/components/ui/stripe-row";
import { ToneGlow } from "@/components/ui/tone-glow";
import { Pill } from "@/components/ui/pill";
import { RsvpBar } from "@/components/viz/rsvp-bar";
import { dayLabel, relativeFromNow, time, timeRange, weekdayDayMonth } from "@/lib/format";
import { programmeOf, sportPictogram } from "@/lib/programme";
import { CoachFixturesLink } from "@/components/development/coach-fixtures-link";
import { CoachGradingsLink } from "@/components/development/coach-gradings-link";
import { SkillsLink } from "@/components/skills/skills-link";
import { localizedSport } from "@/lib/domain-labels";
import type { T } from "@/lib/message";
import { useI18n } from "@/lib/i18n";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { useQueue } from "@/lib/queue-runtime";
import { Callout } from "@/components/safety/callout";

const openAttendance = (eventId: string) =>
  router.push({ pathname: "/attendance/[eventId]", params: { eventId } });

type EventId = EventSummary["event"]["id"];

function kindLabel(t: T, s: EventSummary): string {
  const terms = localizedSport(t, s.event.sportKey).terminology;
  return s.event.kind === "match" ? terms.event : terms.training;
}

/** The session a coach should be thinking about now: the next one today not yet over, else the next upcoming. */
function pickNextUp(today: readonly EventSummary[], upcoming: readonly EventSummary[], now: Date) {
  const live = today.find(
    (s) => s.event.status === "scheduled" && new Date(s.event.endsAt).getTime() > now.getTime(),
  );
  return live ?? upcoming.find((s) => s.event.status === "scheduled") ?? null;
}

/**
 * The poster for the session to think about now (kit: hero poster, in the session's programme
 * tone): the kind and the countdown above the title. Once the register opens it carries the
 * screen's one accent action, Take attendance; before that it carries none.
 */
function NextUpPoster({
  summary,
  now,
  index,
}: {
  summary: EventSummary;
  now: Date;
  index: number;
}) {
  const { t } = useI18n();
  const { event } = summary;
  const started = new Date(event.startsAt).getTime() <= now.getTime();
  const countdown = started
    ? t("mobile.coach.today.happeningNow")
    : t("mobile.coach.today.starts", { when: relativeFromNow(event.startsAt, now) });
  return (
    <HeroPoster
      testID="today.poster"
      index={index}
      programme={event.sportKey}
      eyebrow={`${kindLabel(t, summary)} · ${countdown}`}
      title={event.title}
      {...(attendanceOpen(event.startsAt, now)
        ? {
            action: {
              label: t("mobile.coach.today.takeAttendance"),
              accessibilityLabel: t("mobile.coach.today.takeAttendanceFor", {
                title: event.title,
              }),
              testID: `today.takeAttendance.${event.id}`,
              onPress: () => openAttendance(event.id),
            },
          }
        : {})}
    />
  );
}

/**
 * The details of the session under its poster: the programme stripe, the team, the day and
 * time, the countdown as a word and an icon, the venue, the replies as a stacked bar, and the
 * two secondary actions once the register is open (session safety, tag shots and events).
 */
function NextUpCard({
  summary,
  now,
  onOpen,
  selected = false,
}: {
  summary: EventSummary;
  now: Date;
  /** Tablet master/detail: select into the detail pane instead of pushing the event route. */
  onOpen?: () => void;
  selected?: boolean;
}) {
  const { t } = useI18n();
  const { event, team, rsvp } = summary;
  const started = new Date(event.startsAt).getTime() <= now.getTime();
  const canTake = attendanceOpen(event.startsAt, now);
  const countdown = started
    ? t("mobile.coach.today.happeningNow")
    : t("mobile.coach.today.starts", { when: relativeFromNow(event.startsAt, now) });
  return (
    <StripeRow
      testID="today.nextUp"
      programme={programmeOf(event.sportKey)}
      title={team.name}
      subtitle={`${dayLabel(event.startsAt, now)} ${timeRange(event.startsAt, event.endsAt)}${
        event.meetAt ? ` · ${t("mobile.coach.today.meet", { time: time(event.meetAt) })}` : ""
      }`}
      subtitleLines={2}
      selected={selected}
      accessibilityLabel={t("mobile.coach.today.nextUpA11y", {
        kind: kindLabel(t, summary),
        title: event.title,
        team: team.name,
        countdown,
      })}
      accessibilityHint={t("mobile.schedule.row.openHint")}
      onPress={
        onOpen ?? (() => router.push({ pathname: "/events/[id]", params: { id: event.id } }))
      }
      leading={
        <View className="size-12 items-center justify-center rounded-md bg-surface-secondary">
          <Pictogram name={sportPictogram(event.sportKey)} size={32} color="foreground" />
        </View>
      }
      trailing={<Pill label={countdown} tone={started ? "success" : "neutral"} icon={Clock} />}
      footer={
        <>
          <View className="flex-row items-center gap-1">
            <Icon as={MapPin} size={14} color="muted" />
            <Text numberOfLines={1} className="flex-1 font-body text-sm text-muted">
              {event.venue}
            </Text>
          </View>
          <RsvpBar rsvp={rsvp} />
          {canTake ? (
            <Button
              testID={`today.sessionSafety.${event.id}`}
              variant="secondary"
              className="min-h-11"
              onPress={() =>
                router.push({
                  pathname: "/safety/session/[eventId]",
                  params: { eventId: event.id },
                })
              }
              accessibilityLabel={t("mobile.coach.today.sessionSafetyFor", { title: event.title })}
            >
              <Icon as={ShieldCheck} size={16} />
              <Button.Label className="font-body-semibold">
                {t("mobile.coach.today.sessionSafety")}
              </Button.Label>
            </Button>
          ) : null}
          {/* ACA-315: two-tap shot & event tagging, for sports with an event map. */}
          {canTake && sport(event.sportKey).studio.eventMap ? (
            <Button
              testID={`today.tagEvents.${event.id}`}
              variant="secondary"
              className="min-h-11"
              onPress={() =>
                router.push({
                  pathname: "/studio/event-map/[eventId]",
                  params: {
                    eventId: event.id,
                    teamId: team.id,
                    startsAt: event.startsAt,
                    endsAt: event.endsAt,
                  },
                })
              }
              accessibilityLabel={t("mobile.coach.today.tagEventsFor", { title: event.title })}
            >
              <Icon as={Crosshair} size={16} />
              <Button.Label className="font-body-semibold">
                {t("console.studio.eventMap.tagTitle")}
              </Button.Label>
            </Button>
          ) : null}
        </>
      }
    />
  );
}

/** One count that counts up once, with its pictogram and word. */
function Stat({ icon, value, label }: { icon: PictoName; value: number; label: string }) {
  return (
    <View
      accessible
      accessibilityLabel={`${value} ${label}`}
      className="flex-1 gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <Pictogram name={icon} size={20} color="muted" />
      <CountUp value={value} className="text-3xl leading-9" />
      <Text className="font-body text-xs text-muted">{label}</Text>
    </View>
  );
}

/** A register still to take: the programme stripe, the session, and the words "Register due" with an icon. */
function AttendanceDueRow({ summary }: { summary: EventSummary }) {
  const { t } = useI18n();
  const { event, team } = summary;
  return (
    <StripeRow
      testID={`today.attendanceDue.${event.id}`}
      programme={programmeOf(event.sportKey)}
      title={event.title}
      subtitle={`${team.name} · ${dayLabel(event.startsAt)} ${time(event.startsAt)}`}
      accessibilityLabel={t("mobile.coach.today.takeAttendanceForTeam", {
        title: event.title,
        team: team.name,
      })}
      onPress={() => openAttendance(event.id)}
      leading={
        <View className="size-10 items-center justify-center rounded-md bg-warning-soft">
          <Icon as={ClipboardCheck} size={20} color="warning-soft-foreground" />
        </View>
      }
      trailing={<Pill label={t("mobile.coach.today.registerDue")} tone="warning" />}
    />
  );
}

function TodaySkeleton() {
  return (
    <View className="gap-4 px-4 pt-4">
      <Skeleton className="h-5 w-48 rounded-md" />
      <Skeleton className="h-64 w-full rounded-md" />
      <View className="flex-row gap-3">
        <Skeleton className="h-24 flex-1 rounded-md" />
        <Skeleton className="h-24 flex-1 rounded-md" />
        <Skeleton className="h-24 flex-1 rounded-md" />
      </View>
      <Skeleton className="h-20 w-full rounded-md" />
    </View>
  );
}

const shortDay = weekdayDayMonth;

/** A link row into the two-week agenda ("Week"), which lives under Today. */
function WeekLink({ count }: { count: number }) {
  const { t } = useI18n();
  return (
    <PressableScale
      testID="today.week"
      accessibilityRole="button"
      accessibilityLabel={t("mobile.coach.today.weekA11y", { count })}
      onPress={() => router.push("/coach/schedule")}
      className="min-h-11 flex-row items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3"
    >
      <Pictogram name="schedule" size={24} color="muted" />
      <View className="flex-1">
        <Text className="font-body-semibold text-base text-foreground">{t("mobile.tab.week")}</Text>
        <Text className="font-body text-sm text-muted">
          {t("mobile.coach.today.weekSub", { count })}
        </Text>
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableScale>
  );
}

/** Pitch-side test entry (offline-queued), reached from Today. */
function TestsLink() {
  const { t } = useI18n();
  const { pending, conflicts } = useQueue();
  const waiting = [...pending, ...conflicts].filter((e) => e.payload.kind === "test.record").length;
  return (
    <PressableScale
      testID="today.recordTests"
      accessibilityRole="button"
      accessibilityLabel={t("mobile.tests.linkA11y")}
      onPress={() => router.push("/tests")}
      className="min-h-11 flex-row items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3"
    >
      <Pictogram name="report" size={24} color="muted" />
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">
          {t("mobile.tests.title")}
        </Text>
        <Text className="font-body text-sm text-muted">{t("mobile.tests.linkSub")}</Text>
        {waiting > 0 ? (
          <Pill label={t("mobile.tests.waiting", { count: waiting })} tone="warning" />
        ) : null}
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableScale>
  );
}

/** C1 — the coach's day: what's next, what needs doing, what's coming. */
export default function CoachToday() {
  const { t } = useI18n();
  const q = useCoachToday();
  const now = useNow();
  // Tablets (width ≥ 600): the session list and the selected session's detail side by side.
  const wide = useIsWide();
  const [selectedId, setSelectedId] = useState<EventId | null>(null);
  const { conflicts } = useQueue();
  return (
    <QueryState query={q} skeleton={<TodaySkeleton />}>
      {(d) => {
        const next = pickNextUp(d.today, d.upcoming, now);
        const restToday = d.today.filter((s) => s.event.id !== next?.event.id);
        const branch = next?.branchName ?? d.today[0]?.branchName ?? null;
        const shownId = selectedId ?? next?.event.id ?? null;
        // Phones keep the default push; tablets select into the detail pane.
        const select = (id: EventId) => (wide ? () => setSelectedId(id) : undefined);
        const isShown = (id: EventId) => wide && id === shownId;
        const master = (
          <Screen testID="today.content" onRefresh={q.refetch}>
            <OfflineBanner />
            {conflicts.length > 0 ? (
              <View testID="sync-conflicts-link">
                <Callout
                  tone="warning"
                  title={t("mobile.sync.conflicts.badge", { count: conflicts.length })}
                  onPress={() => router.push("/sync-conflicts")}
                  accessibilityHint={t("mobile.sync.conflicts.badge", { count: conflicts.length })}
                />
              </View>
            ) : null}
            {next ? null : (
              <ToneGlow
                programme={d.today[0]?.event.sportKey ?? d.upcoming[0]?.event.sportKey}
                testID="today.glow"
              />
            )}
            <Rise index={0}>
              <AcademyHeader
                title={t("mobile.tab.today")}
                subtitle={[shortDay(now), branch].filter(Boolean).join(" · ")}
              />
            </Rise>
            <FirstRunChecklist />
            <CommunityStrip index={1} />

            {next ? (
              <>
                <NextUpPoster summary={next} now={now} index={2} />
                <Rise index={3}>
                  <NextUpCard
                    summary={next}
                    now={now}
                    onOpen={select(next.event.id)}
                    selected={isShown(next.event.id)}
                  />
                </Rise>
              </>
            ) : (
              <Rise index={2}>
                <Empty
                  illustration="empty-week"
                  title={t("mobile.coach.today.emptyTitle")}
                  description={t("mobile.coach.today.emptyBody")}
                />
              </Rise>
            )}

            <Rise index={4} className="flex-row gap-3">
              <Stat
                icon="session"
                value={d.today.length}
                label={t("mobile.coach.today.statSessions")}
              />
              <Stat
                icon="message"
                value={d.pendingRsvps}
                label={t("mobile.coach.today.statReplies")}
              />
              <Stat
                icon="attendance"
                value={d.attendanceDue.length}
                label={t("mobile.coach.today.statRegisters")}
              />
            </Rise>

            {/* Academorix AI — drafts the brief from the coach's own sessions. */}
            <Rise index={5}>
              <AiCard
                topic="coach.brief"
                title={t("mobile.coach.today.aiBriefTitle")}
                description={t("mobile.coach.today.aiBriefBody", {
                  sessions: d.today.length,
                  pending: d.pendingRsvps,
                })}
              />
            </Rise>

            {d.attendanceDue.length ? (
              <Section title={t("mobile.coach.today.attendanceToTake")} pictogram="attendance">
                <View className="gap-3">
                  {d.attendanceDue.map((s) => (
                    <AttendanceDueRow key={s.event.id} summary={s} />
                  ))}
                </View>
              </Section>
            ) : null}

            <Section
              title={
                next && d.today.some((s) => s.event.id === next.event.id)
                  ? t("mobile.coach.today.laterToday")
                  : t("mobile.tab.today")
              }
              pictogram="session"
            >
              {restToday.length ? (
                <View className="gap-3">
                  {restToday.map((s) => (
                    <CoachSessionRow
                      key={s.event.id}
                      summary={s}
                      onPress={select(s.event.id)}
                      selected={isShown(s.event.id)}
                    />
                  ))}
                </View>
              ) : (
                <Text className="px-1 font-body text-muted">
                  {d.today.length
                    ? t("mobile.coach.today.nothingElseToday")
                    : t("mobile.coach.today.nothingScheduledToday")}
                </Text>
              )}
            </Section>

            {/* Spec 057 V.43: who is drifting away, then this week's load. */}
            {d.atRisk ? <AtRiskList athletes={d.atRisk} /> : null}
            {d.workload ? <WorkloadCard workload={d.workload} /> : null}

            <TrialSessions now={now} />

            <CoachPrivateSessions now={now} />

            <WeekLink count={d.upcoming.length} />

            {/* Owner / branch-manager snapshot — only with reports.view. */}
            <SnapshotCards />

            {/* Gate check-in (M9) — only for staff holding reception.checkin. */}
            <FrontDeskEntry />

            {/* Fixtures & results (Competition) — enter scores once a match has started. */}
            <CoachFixturesLink />
            <CoachGradingsLink />

            <TestsLink />

            {/* Skills challenges (behind video.skillsChallenges). */}
            <SkillsLink />

            {d.upcoming.length ? (
              <Section
                title={t("mobile.coach.today.next7Days")}
                pictogram="schedule"
                action={t("mobile.tab.week")}
                onAction={() => router.push("/coach/schedule")}
              >
                <View className="gap-3">
                  {d.upcoming
                    .filter((s) => s.event.id !== next?.event.id)
                    .map((s) => (
                      <CoachSessionRow
                        key={s.event.id}
                        summary={s}
                        onPress={select(s.event.id)}
                        selected={isShown(s.event.id)}
                      />
                    ))}
                </View>
              </Section>
            ) : null}
          </Screen>
        );
        return (
          <MasterDetail
            master={master}
            detail={
              shownId ? (
                <EventDetailPane key={shownId} id={shownId} />
              ) : (
                <DetailPlaceholder>
                  <Empty
                    illustration="empty-week"
                    title={t("mobile.coach.today.selectTitle")}
                    description={t("mobile.coach.today.selectBody")}
                  />
                </DetailPlaceholder>
              )
            }
          />
        );
      }}
    </QueryState>
  );
}
