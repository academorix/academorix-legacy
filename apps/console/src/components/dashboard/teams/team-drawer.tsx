import type {
  AdminSeasonList,
  AdminStaffRow,
  AdminTeamRow,
  RosterEligibility,
} from "@academorix/api";
import {
  useAdminRosters,
  useAdminSeasons,
  useAdminStaff,
  useAdminTeams,
  useSaveTeam,
  useScheduleBoard,
  useTenantContext,
} from "@academorix/api/react";
import { sport, type Id, type SportKey, type TeamLevel } from "@academorix/domain";
import { Pencil } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams, useNavigate, Navigate } from "react-router";

import { ActivityPanel } from "@/components/platform/records/activity-panel";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import { HistoryTab } from "../audit";
import { coachesOf, teamDraft, withCoach } from "../bulk/coach-assignment";
import { DrawerFacts, DrawerSection, RouteDrawer } from "../drawer";
import { errorMessage } from "../crud";
import { eventKindLabel, formatShortDate, formatTimeRange, percent } from "../format";
import { LEVEL_KEY } from "../labels";
import { EnumCombobox } from "../pickers";
import { SportTag } from "../programme";
import { RosterMeter } from "../teams-view";
import { useAllowed } from "../athletes/use-allowed";

/**
 * Team drawer (spec 051 §40): overview, roster, coaches, schedule, activity.
 * `?mode=edit` swaps Overview for the edit form (width lg, same drawer).
 */
export function TeamDrawerRoute() {
  const t = useT();
  const { teamId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const { data: tenantData } = useTenantContext();
  const seasons = useAdminSeasons();
  const staff = useAdminStaff();
  const teams = useAdminTeams();

  const teamDetail = teams.data?.find((r) => r.team.id === teamId);
  const mode = searchParams.get("mode");
  const isEdit = mode === "edit";
  const canEdit = useAllowed("branches", "edit");

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      void navigate("/teams");
    }
  };

  const handleEdit = () => {
    setSearchParams({ mode: "edit" });
  };

  const handleCancelEdit = () => {
    setSearchParams({});
  };

  if (!teamDetail) {
    return <Navigate replace to="/teams" />;
  }

  const row = teamDetail;
  const seasonName = seasons.data?.seasons.find((s) => s.season.id === row.team.seasonId)?.season
    .name;
  const sports = tenantData?.tenant.sports.filter((s) => s.enabled).map((s) => s.sportKey) ?? [];
  const overlay = tenantData?.tenant.sports;

  return (
    <RouteDrawer ariaLabel={row.team.name} size="lg" prev="/teams">
      <TeamDrawerContent
        row={row}
        seasonName={seasonName}
        isEdit={isEdit}
        canEdit={canEdit}
        onEdit={handleEdit}
        onCancelEdit={handleCancelEdit}
        onOpenChange={handleOpenChange}
        staff={staff.data ?? []}
        sports={sports}
        seasons={seasons.data?.seasons ?? []}
        overlay={overlay}
      />
    </RouteDrawer>
  );
}

function TeamDrawerContent({
  row,
  seasonName,
  isEdit,
  canEdit,
  onEdit,
  onCancelEdit,
  staff,
  sports,
  seasons,
  overlay,
}: {
  row: import("@academorix/api").AdminTeamRow;
  seasonName?: string;
  isEdit: boolean;
  canEdit: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onOpenChange: (open: boolean) => void;
  staff: readonly import("@academorix/api").AdminStaffRow[];
  sports: readonly SportKey[];
  seasons: AdminSeasonList["seasons"];
  overlay:
    | readonly { sportKey: SportKey; enabled: boolean; terminology?: { [key: string]: string } }[]
    | undefined;
}) {
  const t = useT();
  const [selectedTab, setSelectedTab] = useState<string>("overview");
  const save = useSaveTeam();

  const handleSave = async (values: Record<string, unknown>) => {
    try {
      const sportKey = sports.find((k) => k === values.sportKey) ?? row.team.sportKey;
      const current = coachesOf(row.team.id, staff);
      const head = current.find((c) => c.role === "head_coach");
      const coaches = values.headCoachStaffId
        ? withCoach(current, values.headCoachStaffId as Id<"staff">, "head_coach")
        : current.filter((c) => c.staffId !== head?.staffId);

      await save.mutateAsync({
        ...teamDraft(row, coaches, {
          seasonId: values.seasonId ? (values.seasonId as Id<"season">) : null,
          name: String(values.name).trim(),
          sportKey,
          ageGroup: String(values.ageGroup).trim(),
          level: values.level as import("@academorix/domain").TeamLevel,
          capacity: Number(values.capacity),
        }),
        idempotencyKey: crypto.randomUUID(),
      });

      notify.success(t("console.teams.edit.done"), { description: row.team.name });
      onCancelEdit();
    } catch (e) {
      notify.danger(errorMessage(e));
    }
  };

  const headerActions =
    canEdit && !isEdit ? (
      <Button size="sm" variant="secondary" onPress={onEdit}>
        <Pencil aria-hidden className="size-4" />
        {t("console.teams.action.edit")}
      </Button>
    ) : undefined;

  return (
    <>
      <div className="flex items-start justify-between gap-3 border-b border-separator pb-3 pt-[max(1rem,env(safe-area-inset-top))] px-5">
        <div className="min-w-0 flex-1">
          <h2 className="type-h3 truncate">{row.team.name}</h2>
          <div className="type-small mt-0.5 text-muted">
            {row.team.ageGroup} · {row.branchName}
            {row.team.status === "archived" ? ` · ${t("console.labels.archivedSuffix")}` : ""}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">{headerActions}</div>
      </div>

      <div className="shrink-0 border-b border-separator px-5 py-3">
        <div className="flex gap-4" role="tablist" aria-label={t("console.teams.detail.tabs")}>
          <button
            role="tab"
            aria-selected={selectedTab === "overview"}
            type="button"
            className={`${selectedTab === "overview" ? "border-(--mark) text-(--mark)" : "border-transparent text-muted"} border-b-2 px-1 pb-2 pt-1 text-sm font-medium transition-colors hover:text-foreground`}
            onClick={() => setSelectedTab("overview")}
          >
            {t("console.teams.detail.tab.overview")}
          </button>
          <button
            role="tab"
            aria-selected={selectedTab === "roster"}
            type="button"
            className={`${selectedTab === "roster" ? "border-(--mark) text-(--mark)" : "border-transparent text-muted"} border-b-2 px-1 pb-2 pt-1 text-sm font-medium transition-colors hover:text-foreground`}
            onClick={() => setSelectedTab("roster")}
          >
            {t("console.teams.detail.tab.roster")}
          </button>
          <button
            role="tab"
            aria-selected={selectedTab === "coaches"}
            type="button"
            className={`${selectedTab === "coaches" ? "border-(--mark) text-(--mark)" : "border-transparent text-muted"} border-b-2 px-1 pb-2 pt-1 text-sm font-medium transition-colors hover:text-foreground`}
            onClick={() => setSelectedTab("coaches")}
          >
            {t("console.teams.detail.tab.coaches")}
          </button>
          <button
            role="tab"
            aria-selected={selectedTab === "schedule"}
            type="button"
            className={`${selectedTab === "schedule" ? "border-(--mark) text-(--mark)" : "border-transparent text-muted"} border-b-2 px-1 pb-2 pt-1 text-sm font-medium transition-colors hover:text-foreground`}
            onClick={() => setSelectedTab("schedule")}
          >
            {t("console.teams.detail.tab.schedule")}
          </button>
          <button
            role="tab"
            aria-selected={selectedTab === "activity"}
            type="button"
            className={`${selectedTab === "activity" ? "border-(--mark) text-(--mark)" : "border-transparent text-muted"} border-b-2 px-1 pb-2 pt-1 text-sm font-medium transition-colors hover:text-foreground`}
            onClick={() => setSelectedTab("activity")}
          >
            {t("console.teams.detail.tab.activity")}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-4 px-5">
        {selectedTab === "overview" && !isEdit && (
          <div className="space-y-6">
            <DrawerSection title={t("console.teams.detail.squad")}>
              <DrawerFacts
                items={[
                  {
                    label: t("console.athletes.list.sport"),
                    value: <SportTag sportKey={row.team.sportKey} />,
                  },
                  {
                    label: t("console.care.safety.settings.level"),
                    value: t(LEVEL_KEY[row.team.level]),
                  },
                  { label: t("console.analytics.branches.branch"), value: row.branchName },
                  {
                    label: t("console.athletes.rosters.season"),
                    value: seasonName ?? t("console.teams.form.noSeason"),
                  },
                  {
                    label: t("console.onb.staff.role.head_coach"),
                    value: row.headCoach ?? t("console.labels.unassigned"),
                  },
                  {
                    label: t("console.athletes.rosters.roster"),
                    value: (
                      <RosterMeter
                        capacity={row.team.capacity}
                        count={row.athleteCount}
                        label={row.team.name}
                      />
                    ),
                  },
                  {
                    label: t("console.matches.col.attendance"),
                    value: percent(row.attendanceRate),
                  },
                ]}
              />
            </DrawerSection>

            <DrawerSection title={t("console.teams.nextSession")}>
              {row.nextEvent ? (
                <div className="rounded-md bg-surface-secondary p-3">
                  <p className="font-semibold">
                    {eventKindLabel(
                      row.nextEvent.event.kind,
                      row.nextEvent.event.sportKey,
                      overlay,
                      t,
                    )}
                  </p>
                  <p className="type-small text-muted">
                    {formatShortDate(row.nextEvent.event.startsAt)} ·{" "}
                    {formatTimeRange(row.nextEvent.event.startsAt, row.nextEvent.event.endsAt)} ·{" "}
                    {row.nextEvent.event.venue}
                  </p>
                </div>
              ) : (
                <p className="type-small text-muted">{t("console.teams.nothingScheduled")}</p>
              )}
            </DrawerSection>
          </div>
        )}

        {selectedTab === "overview" && isEdit && (
          <TeamForm
            row={row}
            staff={staff}
            sports={sports}
            seasons={seasons}
            onSave={handleSave}
            onCancel={onCancelEdit}
            isPending={save.isPending}
          />
        )}

        {selectedTab === "roster" && <TeamRosterTab row={row} />}

        {selectedTab === "coaches" && <TeamCoachesTab row={row} staff={staff} />}

        {selectedTab === "schedule" && <TeamScheduleTab row={row} overlay={overlay} />}

        {selectedTab === "activity" && <ActivityPanel id={row.team.id} type="team" />}
      </div>
    </>
  );
}

const ELIGIBILITY_LABEL: Record<RosterEligibility, AcademorixMessageKey> = {
  cleared: "console.athletes.rosters.eligibility.cleared",
  clearance_expired: "console.athletes.rosters.eligibility.expired",
  clearance_unknown: "console.athletes.rosters.eligibility.unknown",
};

/** The team's enrolled players for its season (`GET /rosters`); eligibility is the clearance status only. */
function TeamRosterTab({ row }: { row: AdminTeamRow }) {
  const t = useT();
  const board = useAdminRosters(row.team.seasonId ?? null);
  if (board.isError)
    return <p className="type-small text-muted">{t("console.teams.detail.loadError")}</p>;
  if (board.isPending)
    return <p className="type-small text-muted">{t("console.teams.detail.loading")}</p>;
  const team = board.data.teams.find((x) => x.teamId === row.team.id);
  const players = team?.players ?? [];
  return (
    <div className="space-y-3">
      {players.length === 0 ? (
        <p className="type-small text-muted">{t("console.teams.detail.roster.empty")}</p>
      ) : (
        <ul className="divide-y divide-separator rounded-md bg-surface-secondary">
          {players.map((p) => (
            <li key={p.enrollmentId} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {p.jerseyNumber !== null ? `#${p.jerseyNumber} · ` : ""}
                  {p.name}
                </p>
                {p.position ? <p className="type-small text-muted">{p.position}</p> : null}
              </div>
              <span className="type-small shrink-0 text-muted">
                {t(ELIGIBILITY_LABEL[p.eligibility])}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Link className="type-small text-accent underline" to="/teams/rosters">
        {t("console.teams.detail.roster.manage")}
      </Link>
    </div>
  );
}

/** The team's coaches, from the staff directory the drawer already loaded. */
function TeamCoachesTab({ row, staff }: { row: AdminTeamRow; staff: readonly AdminStaffRow[] }) {
  const t = useT();
  const coaches = coachesOf(row.team.id, staff).flatMap((c) => {
    const s = staff.find((z) => z.staff.id === c.staffId);
    return s ? [{ ...c, name: s.staff.displayName }] : [];
  });
  if (coaches.length === 0)
    return <p className="type-small text-muted">{t("console.teams.detail.coaches.empty")}</p>;
  return (
    <ul className="divide-y divide-separator rounded-md bg-surface-secondary">
      {coaches.map((c) => (
        <li key={c.staffId} className="flex items-center justify-between gap-3 px-3 py-2">
          <span className="truncate font-medium">{c.name}</span>
          <span className="type-small shrink-0 text-muted">
            {c.role === "head_coach"
              ? t("console.onb.staff.role.head_coach")
              : t("console.staff.role.assistant")}
          </span>
        </li>
      ))}
    </ul>
  );
}

const SCHEDULE_WINDOW_DAYS = 28;

/** The team's sessions over the next four weeks (`GET /schedule/board` filtered to the team). */
function TeamScheduleTab({
  row,
  overlay,
}: {
  row: AdminTeamRow;
  overlay:
    | readonly { sportKey: SportKey; enabled: boolean; terminology?: { [key: string]: string } }[]
    | undefined;
}) {
  const t = useT();
  const query = useMemo(() => {
    const from = new Date();
    from.setMinutes(0, 0, 0);
    const to = new Date(from.getTime() + SCHEDULE_WINDOW_DAYS * 86_400_000);
    return { from: from.toISOString(), to: to.toISOString(), teamId: row.team.id };
  }, [row.team.id]);
  const board = useScheduleBoard(query);
  if (board.isError)
    return <p className="type-small text-muted">{t("console.teams.detail.loadError")}</p>;
  if (board.isPending)
    return <p className="type-small text-muted">{t("console.teams.detail.loading")}</p>;
  const sessions = board.data.sessions.filter((s) => s.status !== "cancelled");
  if (sessions.length === 0)
    return <p className="type-small text-muted">{t("console.teams.detail.schedule.empty")}</p>;
  return (
    <ul className="space-y-2">
      {sessions.map((s) => (
        <li key={s.eventId} className="rounded-md bg-surface-secondary p-3">
          <p className="font-semibold">{eventKindLabel(s.kind, s.sportKey, overlay, t)}</p>
          <p className="type-small text-muted">
            {formatShortDate(s.start)} · {formatTimeRange(s.start, s.end)} · {s.venue}
          </p>
        </li>
      ))}
    </ul>
  );
}

const LEVELS = Object.keys(LEVEL_KEY) as TeamLevel[];

interface TeamFormProps {
  row?: AdminTeamRow;
  staff: readonly AdminStaffRow[];
  sports: readonly SportKey[];
  seasons: AdminSeasonList["seasons"];
  onSave: (values: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
  isPending: boolean;
}

export function TeamForm({
  row,
  staff,
  sports,
  seasons,
  onSave,
  onCancel,
  isPending,
}: TeamFormProps) {
  const t = useT();
  const [values, setValues] = useState<Record<string, unknown>>(() => ({
    name: row?.team.name ?? "",
    sportKey: row?.team.sportKey ?? (sports.length === 1 ? sports[0]! : ""),
    ageGroup: row?.team.ageGroup ?? "",
    level: row?.team.level ?? "development",
    capacity: row?.team.capacity ?? 18,
    seasonId: row
      ? row.team.seasonId || ""
      : (seasons.find((s) => s.season.status === "active")?.season.id ?? ""),
    headCoachStaffId: row
      ? (coachesOf(row.team.id, staff).find((c) => c.role === "head_coach")?.staffId ?? "")
      : "",
  }));

  return (
    <div className="space-y-4">
      <div>
        <label className="type-label mb-1.5 block text-muted">
          {t("marketing.field.team_name")}
        </label>
        <input
          type="text"
          className="w-full rounded-md border border-separator bg-surface px-3 py-2 text-sm"
          value={String(values.name)}
          onChange={(e) => setValues({ ...values, name: e.target.value })}
          placeholder={t("console.teams.form.namePlaceholder")}
        />
      </div>

      <div>
        <EnumCombobox
          label={t("console.athletes.list.sport")}
          options={sports.map((k) => ({ id: k, label: sport(k).name }))}
          value={String(values.sportKey)}
          onChange={(v) => setValues({ ...values, sportKey: v })}
          isRequired
        />
      </div>

      <div>
        <label className="type-label mb-1.5 block text-muted">
          {t("console.athletes.register.ageGroup")}
        </label>
        <input
          type="text"
          className="w-full rounded-md border border-separator bg-surface px-3 py-2 text-sm"
          value={String(values.ageGroup)}
          onChange={(e) => setValues({ ...values, ageGroup: e.target.value })}
          placeholder={t("console.teams.form.ageGroupPlaceholder")}
        />
      </div>

      <div>
        <EnumCombobox
          label={t("console.care.safety.settings.level")}
          options={LEVELS.map((l) => ({ id: l, label: t(LEVEL_KEY[l]) }))}
          value={String(values.level)}
          onChange={(v) => setValues({ ...values, level: v })}
          isRequired
        />
      </div>

      <div>
        <label className="type-label mb-1.5 block text-muted">
          {t("console.rest.facilities.col.capacity")}
        </label>
        <input
          type="number"
          min={1}
          max={200}
          className="w-full rounded-md border border-separator bg-surface px-3 py-2 text-sm"
          value={String(values.capacity)}
          onChange={(e) => setValues({ ...values, capacity: parseInt(e.target.value) || 0 })}
        />
      </div>

      <div>
        <EnumCombobox
          label={t("console.athletes.rosters.season")}
          options={[
            { id: "", label: t("console.teams.teamCreateFlow.noSeason") },
            ...seasons
              .filter(
                (s) =>
                  s.season.status === "active" ||
                  s.season.status === "upcoming" ||
                  s.season.id === row?.team.seasonId,
              )
              .map((s) => ({ id: s.season.id, label: s.season.name })),
          ]}
          value={String(values.seasonId)}
          onChange={(v) => setValues({ ...values, seasonId: v })}
        />
      </div>

      <div>
        <EnumCombobox
          label={t("console.onb.staff.role.head_coach")}
          options={[
            { id: "", label: t("console.teams.teamCreateFlow.assignLater") },
            ...staff.map((r) => ({ id: r.staff.id, label: r.staff.displayName })),
          ]}
          value={String(values.headCoachStaffId)}
          onChange={(v) => setValues({ ...values, headCoachStaffId: v })}
        />
      </div>

      <div className="flex gap-2 pt-4">
        <Button variant="primary" isPending={isPending} onPress={() => void onSave(values)}>
          {t("console.teams.edit.submit")}
        </Button>
        <Button variant="secondary" onPress={onCancel}>
          {t("console.drawer.cancel")}
        </Button>
      </div>
    </div>
  );
}
