import { PageState } from "@/components/platform/page-states";
import type { AdminTeamRow } from "@academorix/api";
import { useTeam } from "@academorix/api/react";
import { fullName } from "@academorix/domain";
import { Tabs } from "@heroui/react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { LifecycleChip } from "@/components/platform";
import { EmptyState } from "@/components/platform/empty-state";
import { DisplayId } from "@/components/platform/records/display-id";
import { ActivityPanel } from "@/components/platform/records/activity-panel";
import { RecordBrief } from "@/components/platform/records/record-brief";
import { recordHref } from "@/components/platform/records/record-links";
import { useIsTeamScoped } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";
import { ShownOnWebsite } from "@/components/website/shown-on-website";

import { KpiStrip, MetricKpi } from "../analytics";
import { DrawerFacts, DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { formatDate, formatShortDate, formatTimeRange } from "../format";
import { LEVEL_KEY } from "../labels";
import { useUrlView } from "../layout";
import { SportTag } from "../programme";
import { RoleAvatar } from "../role-avatar";
import { StaffAvatar } from "../staff-avatar";
import { teamBrief } from "../athletes/record-model";
import { TeamCards } from "../player-card";

/*
 * The team record (RecordTeam): a drawer on the record language of the athlete and the guardian.
 * Header: name, status in words, sport, display id, the actions menu from the action system.
 * Tabs: Overview (the Assistant's brief card, figures, facts, next session) · Roster (a card per
 * athlete) · Coaches · Schedule · Activity (the record timeline, staff only). The row the list
 * already holds fills the header and Overview at once; the roster, coaches and schedule come from
 * the team's own read and fall back to a quiet error with Retry. Nothing here writes: edits,
 * archive, coach and message actions come in through `menu`, declared by the Teams page.
 */

const TAB_IDS = ["overview", "roster", "cards", "coaches", "schedule", "activity"] as const;
type TabId = (typeof TAB_IDS)[number];

export interface TeamRecordProps {
  row: AdminTeamRow;
  /** The `•••` menu from the action system (`recordMenu`), or null. */
  menu: ReactNode;
  /** Previous / next through the list (`RecordPagerControl`). */
  pager?: ReactNode;
  onClose: () => void;
}

export function TeamRecord({ row, menu, pager, onClose }: TeamRecordProps) {
  const t = useT();
  const coach = useIsTeamScoped();
  const [tab, setTab] = useUrlView<TabId>("tab", TAB_IDS, "overview");
  const team = row.team;
  const detail = useTeam(team.id);
  const tabs: readonly { id: TabId; label: string; badge?: number }[] = [
    { id: "overview", label: t("console.athletes.profile.tab.overview") },
    {
      id: "roster",
      label: t("console.athletes.rosters.roster"),
      badge: detail.data?.roster.length ?? row.athleteCount,
    },
    { id: "cards", label: t("console.record.team.tab.cards") },
    {
      id: "coaches",
      label: t("console.record.team.tab.coaches"),
      badge: detail.data?.coaches.length,
    },
    { id: "schedule", label: t("console.record.team.tab.schedule") },
    ...(coach ? [] : [{ id: "activity" as const, label: t("console.activity.title") }]),
  ];
  return (
    <OverlaySheet isOpen ariaLabel={team.name} size="xl" onOpenChange={(o) => !o && onClose()}>
      <Tabs className="contents" selectedKey={tab} onSelectionChange={(k) => setTab(k as TabId)}>
        <ResourceDrawer
          cancelLabel={t("console.athletes.common.close")}
          headerActions={
            pager || menu ? (
              <>
                {pager}
                {menu}
              </>
            ) : null
          }
          meta={
            <span className="flex flex-wrap items-center gap-1.5">
              <DisplayId publicId={team.id} />
              <LifecycleChip status={team.status} />
              <SportTag sportKey={team.sportKey} />
              <ShownOnWebsite id={team.id} kind="team" />
            </span>
          }
          subtitle={`${team.ageGroup} · ${row.branchName}`}
          title={team.name}
          toolbar={
            <div className="-mx-1 overflow-x-auto px-1">
              <Tabs.ListContainer>
                <Tabs.List aria-label={t("console.record.team.tabsLabel")} className="w-max">
                  {tabs.map((x) => (
                    <Tabs.Tab key={x.id} className="whitespace-nowrap" id={x.id}>
                      {x.label}
                      {x.badge ? (
                        <span className="ms-1 tabular-nums text-muted">{x.badge}</span>
                      ) : null}
                      <Tabs.Indicator />
                    </Tabs.Tab>
                  ))}
                </Tabs.List>
              </Tabs.ListContainer>
            </div>
          }
        >
          <Tabs.Panel id="overview">
            <Overview row={row} />
          </Tabs.Panel>
          <Tabs.Panel id="roster">
            <Roster detail={detail} row={row} />
          </Tabs.Panel>
          <Tabs.Panel id="cards">
            <TeamCards teamId={team.id} />
          </Tabs.Panel>
          <Tabs.Panel id="coaches">
            <Coaches detail={detail} />
          </Tabs.Panel>
          <Tabs.Panel id="schedule">
            <Schedule detail={detail} />
          </Tabs.Panel>
          {coach ? null : (
            <Tabs.Panel id="activity">
              <ActivityPanel history="team" id={team.id} type="team" />
            </Tabs.Panel>
          )}
        </ResourceDrawer>
      </Tabs>
    </OverlaySheet>
  );
}

type TeamQuery = ReturnType<typeof useTeam>;

function Overview({ row }: { row: AdminTeamRow }) {
  const t = useT();
  const { team } = row;
  const brief = teamBrief({
    name: team.name,
    status: team.status,
    athleteCount: row.athleteCount,
    capacity: team.capacity,
    hasHeadCoach: Boolean(row.headCoach),
    hasNextSession: row.nextEvent !== null,
    attendanceRate: row.attendanceRate,
  });
  return (
    <div className="space-y-6">
      <RecordBrief brief={brief} label={t("console.record.brief.about", { name: team.name })} />
      <KpiStrip label={t("console.record.team.summary")}>
        <MetricKpi
          detail={
            team.capacity
              ? t("console.record.team.ofCapacity", { capacity: team.capacity })
              : undefined
          }
          label={t("console.athletes.rosters.roster")}
          value={row.athleteCount}
        />
        <MetricKpi
          kind="percent"
          label={t("console.matches.col.attendance")}
          value={row.attendanceRate}
        />
      </KpiStrip>
      <DrawerFacts
        items={[
          { label: t("console.athletes.list.sport"), value: <SportTag sportKey={team.sportKey} /> },
          { label: t("console.care.safety.settings.level"), value: t(LEVEL_KEY[team.level]) },
          { label: t("console.analytics.branches.branch"), value: row.branchName },
          {
            label: t("console.onb.staff.role.head_coach"),
            value: row.headCoach ?? t("console.labels.unassigned"),
          },
        ]}
      />
      <DrawerSection title={t("console.teams.nextSession")}>
        {row.nextEvent ? (
          <p className="type-small">
            <span className="font-semibold">{row.nextEvent.event.title}</span>
            <span className="block text-muted">
              {formatShortDate(row.nextEvent.event.startsAt)} ·{" "}
              {formatTimeRange(row.nextEvent.event.startsAt, row.nextEvent.event.endsAt)} ·{" "}
              {row.nextEvent.event.venue}
            </span>
          </p>
        ) : (
          <p className="type-small text-muted">{t("console.studio.dashboard.nothingScheduled")}</p>
        )}
      </DrawerSection>
    </div>
  );
}

function Pending({
  q,
  children,
}: {
  q: TeamQuery;
  children: (d: NonNullable<TeamQuery["data"]>) => ReactNode;
}) {
  const t = useT();
  return (
    <PageState
      error={q.error}
      isPending={!q.data}
      label={t("console.record.team.loading")}
      onRetry={() => void q.refetch()}
    >
      {q.data ? children(q.data) : null}
    </PageState>
  );
}

/** A card per athlete: their drawn character, name, age and attendance, opening their record. */
function Roster({ detail, row }: { detail: TeamQuery; row: AdminTeamRow }) {
  const t = useT();
  return (
    <Pending q={detail}>
      {(d) =>
        d.roster.length === 0 ? (
          <EmptyState
            className="py-6"
            pictogram="athlete"
            title={t("console.record.team.rosterEmpty")}
            why={t("console.record.team.rosterEmptyWhy")}
          />
        ) : (
          <ul
            aria-label={t("console.athletes.rosters.roster")}
            className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3"
          >
            {d.roster.map((e) => {
              const name = fullName(e.athlete);
              return (
                <li key={e.athlete.id}>
                  <Link
                    className="flex items-center gap-3 rounded-surface border border-separator bg-surface p-3 outline-none hover:bg-surface-row-hover focus-visible:ring-2 focus-visible:ring-focus"
                    to={recordHref("athlete", e.athlete.id)}
                  >
                    <RoleAvatar
                      decorative
                      className="size-11 shrink-0"
                      name={name}
                      role="athlete"
                      seed={e.athlete.id}
                      sportKey={row.team.sportKey}
                    />
                    <span className="min-w-0">
                      <span className="block truncate type-small font-semibold">
                        <bdi dir="auto">{name}</bdi>
                      </span>
                      <span className="block type-small text-muted">
                        {e.attendanceRate === null
                          ? t("console.record.team.rosterAge", { age: e.age })
                          : t("console.record.team.rosterLine", {
                              age: e.age,
                              rate: e.attendanceRate,
                            })}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )
      }
    </Pending>
  );
}

function Coaches({ detail }: { detail: TeamQuery }) {
  const t = useT();
  return (
    <Pending q={detail}>
      {(d) =>
        d.coaches.length === 0 ? (
          <EmptyState
            className="py-6"
            pictogram="athlete"
            title={t("console.record.team.coachesEmpty")}
            why={t("console.record.team.coachesEmptyWhy")}
          />
        ) : (
          <ul className="divide-y divide-separator rounded-surface border border-separator">
            {d.coaches.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                <StaffAvatar
                  decorative
                  className="size-10"
                  name={c.displayName}
                  role="coach"
                  seed={c.userId}
                  userId={c.userId}
                />
                <span className="min-w-0 flex-1">
                  <Link
                    className="block truncate type-small font-semibold underline-offset-4 hover:underline"
                    to={recordHref("staff", c.id)}
                  >
                    <bdi dir="auto">{c.displayName}</bdi>
                  </Link>
                  <span className="type-small text-muted">
                    {c.role === "head_coach"
                      ? t("console.onb.staff.role.head_coach")
                      : t("console.record.team.assistantCoach")}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )
      }
    </Pending>
  );
}

function Schedule({ detail }: { detail: TeamQuery }) {
  const t = useT();
  return (
    <Pending q={detail}>
      {(d) =>
        d.upcoming.length === 0 ? (
          <EmptyState
            className="py-6"
            illustration="empty-schedule"
            title={t("console.studio.dashboard.nothingScheduled")}
          />
        ) : (
          <ul className="divide-y divide-separator rounded-surface border border-separator">
            {d.upcoming.map((e) => (
              <li key={e.event.id} className="px-4 py-3">
                <Link
                  className="block type-small font-semibold underline-offset-4 hover:underline"
                  to={recordHref("session", e.event.id)}
                >
                  {e.event.title}
                </Link>
                <span className="type-small text-muted">
                  <time dateTime={e.event.startsAt}>
                    {formatDate(e.event.startsAt.slice(0, 10))}
                  </time>{" "}
                  · {formatTimeRange(e.event.startsAt, e.event.endsAt)} · {e.event.venue}
                </span>
              </li>
            ))}
          </ul>
        )
      }
    </Pending>
  );
}
