import { notify } from "@/components/platform/notify";
import {
  type RosterBoard,
  type RosterEligibility,
  type RosterPlayer,
  type RosterTeam,
} from "@academorix/api";
import {
  useAddToRoster,
  useAdminAthletes,
  useAdminRosters,
  useRemoveFromRoster,
  useUpdateRosterEntry,
} from "@academorix/api/react";
import type { EnrollmentEndReason, Id, SquadRole } from "@academorix/domain";
import { CircleCheck, CircleExclamation, CircleInfo } from "@gravity-ui/icons";
import { Input, Label, TextField } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import { FocusModeButton, FocusModeShell, rosterFocus } from "@/components/platform/focus-mode";
import { useIsTeamScoped } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import {
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  runBulk,
  useResource,
  type ResourceColumn,
} from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { LEVEL_KEY } from "../labels";
import { EnumCombobox, teamDescription } from "../pickers";
import { ReasonDialog } from "../reason-dialog";
import { ToneChip, type ChipTone } from "../tone-chip";
import { ErrorNote } from "../ui";
import { useAllOfLevel } from "@academorix/tenancy";
import { FillMeter } from "@/components/platform/fill-meter";
import { SelectedMark } from "@/components/platform/selected-mark";

/*
 * /teams/rosters — the roster of every team the caller can see, per season: players with shirt
 * number, position, squad role and eligibility (from the medical clearance *status* only —
 * never a detail), and each team's staff. Add a player (/teams/rosters/add), edit number /
 * position / role, take a player off (ends the enrollment; history stays), export CSV.
 * Coaches see their own teams read-only; owners, admins and front desk change rosters.
 */

type Row = RosterPlayer & { team: RosterTeam };

const ELIGIBILITY: Record<RosterEligibility, { tone: ChipTone; icon: typeof CircleInfo }> = {
  cleared: { tone: "success", icon: CircleCheck },
  clearance_expired: { tone: "danger", icon: CircleExclamation },
  clearance_unknown: { tone: "warning", icon: CircleInfo },
};
type T = Translate<AcademorixMessageKey>;

const ELIGIBILITY_LABEL: Record<RosterEligibility, AcademorixMessageKey> = {
  cleared: "console.athletes.rosters.eligibility.cleared",
  clearance_expired: "console.athletes.rosters.eligibility.expired",
  clearance_unknown: "console.athletes.rosters.eligibility.unknown",
};
const ROLE_LABEL: Record<SquadRole, AcademorixMessageKey> = {
  player: "console.athletes.squad.player",
  captain: "console.athletes.squad.captain",
  trialist: "console.athletes.squad.trialist",
};
const ROLE_OPTIONS = (t: T) =>
  (Object.keys(ROLE_LABEL) as SquadRole[]).map((id) => ({
    id,
    label: t(ROLE_LABEL[id]),
  }));
const END_REASONS = (
  t: T,
): readonly { id: Exclude<EnrollmentEndReason, "transfer">; label: string }[] => [
  { id: "left", label: t("console.athletes.rosters.end.left") },
  { id: "removed", label: t("console.athletes.rosters.end.removed") },
  { id: "season_end", label: t("console.athletes.rosters.end.seasonEnd") },
  { id: "other", label: t("console.athletes.relationship.other") },
];

export function RostersView() {
  const t = useT();
  const allOf = useAllOfLevel();
  const navigate = useNavigate();
  const teamScoped = useIsTeamScoped();
  const [params, setParams] = useSearchParams();
  const [seasonId, setSeasonId] = useState<string | null>(null);
  const board = useAdminRosters(seasonId ? { seasonId: seasonId as Id<"season"> } : undefined);
  const teamId = params.get("team");
  const [editing, setEditing] = useState<Row | null>(null);
  /** The entries being taken off: one from the row menu, several from the bulk bar. */
  const [removing, setRemoving] = useState<readonly Row[] | null>(null);
  const [endReason, setEndReason] = useState<string>("left");
  const remove = useRemoveFromRoster();
  const [focus, setFocus] = useState(false);

  const teams = board.data?.teams ?? [];
  const selected = teams.find((x) => x.teamId === teamId) ?? null;
  const rows = useMemo<Row[]>(
    () =>
      (board.data?.teams ?? [])
        .filter((x) => !teamId || x.teamId === teamId)
        .flatMap((x) => x.players.map((p) => ({ ...p, team: x }))),
    [board.data, teamId],
  );
  const setTeam = (id: string | null) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (id && id !== "all") n.set("team", id);
        else n.delete("team");
        return n;
      },
      { replace: true },
    );

  const resource = useResource<Row>({
    noun: t("console.athletes.rosters.noun"),
    plural: t("console.athletes.rosters.nounPlural"),
    module: "M3",
    list: {
      data: board.data ? rows : undefined,
      isPending: board.isPending,
      isError: board.isError,
      error: board.error,
      isFetching: board.isFetching,
      refetch: () => void board.refetch(),
    },
  });
  const manage = !!board.data?.can.manage;

  const columns = useMemo<ResourceColumn<Row>[]>(
    () => [
      {
        id: "number",
        header: "#",
        width: 64,
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.jerseyNumber ?? "",
        cell: (r) => <span className="type-data tabular-nums">{r.jerseyNumber ?? "—"}</span>,
      },
      {
        id: "athlete",
        header: t("console.athletes.profile.athlete"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.name,
        cell: (r) => (
          <span className="block min-w-0">
            <Link
              className="block truncate font-semibold text-link"
              to={`/people/athletes/${r.athleteId}`}
            >
              {r.name}
            </Link>
            <span className="type-small block truncate text-muted">
              {t("console.athletes.list.ageN", { age: r.age })}
            </span>
          </span>
        ),
      },
      {
        id: "team",
        header: t("console.athletes.register.team"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.team.name,
      },
      {
        id: "position",
        header: t("console.athletes.rosters.position"),
        sortable: true,
        card: "field",
        value: (r) => r.position ?? "",
        cell: (r) => r.position ?? <span className="text-muted">—</span>,
      },
      {
        id: "role",
        header: t("console.athletes.rosters.role"),
        card: "field",
        value: (r) => t(ROLE_LABEL[r.squadRole]),
      },
      {
        id: "eligibility",
        header: t("console.athletes.field.eligibility"),
        card: "status",
        sortable: true,
        value: (r) => t(ELIGIBILITY_LABEL[r.eligibility]),
        cell: (r) => (
          <ToneChip {...ELIGIBILITY[r.eligibility]} label={t(ELIGIBILITY_LABEL[r.eligibility])} />
        ),
      },
    ],
    [t],
  );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={board.data ? rows.length : null}
        description={
          teamScoped
            ? t("console.athletes.rosters.descriptionCoach")
            : t("console.athletes.rosters.description")
        }
        module="M3"
        primary={
          manage
            ? {
                label: t("console.athletes.rosters.addAthlete"),
                module: "M3",
                onPress: () => void navigate(`add${teamId ? `?team=${teamId}` : ""}`),
              }
            : undefined
        }
        secondary={<FocusModeButton onPress={() => setFocus(true)} />}
        status="live"
        title={t("console.athletes.rosters.title")}
      />
      <RostersFocus
        isOpen={focus}
        teams={selected ? [selected] : teams}
        updatedAt={board.dataUpdatedAt}
        onClose={() => setFocus(false)}
      />
      {board.isError ? (
        <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
      ) : !board.data ? (
        <KpiStripSkeleton count={4} label={t("console.athletes.rosters.loadingTeams")} />
      ) : (
        <TeamStrip board={board.data} selected={teamId} onSelect={setTeam} />
      )}
      {selected ? <StaffLine team={selected} /> : null}
      <ResourceTable<Row>
        ariaLabel={t("console.athletes.rosters.roster")}
        columns={columns}
        csvFilename={
          selected ? `roster-${selected.name.toLowerCase().replace(/\s+/g, "-")}` : "rosters"
        }
        empty={{
          title: selected
            ? t("console.athletes.rosters.teamEmpty", { team: selected.name })
            : t("console.athletes.rosters.empty"),
          description: manage
            ? t("console.athletes.rosters.emptyManage")
            : t("console.athletes.rosters.emptyCoach"),
          illustration: "onboarding",
        }}
        filters={[
          {
            id: "season",
            label: t("console.athletes.rosters.season"),
            allLabel: t("console.athletes.rosters.activeSeason"),
            options: (board.data?.seasons ?? [])
              .filter((s) => s.status !== "active")
              .map((s) => ({ id: s.id, label: `${s.name} · ${s.status}` })),
            value: seasonId ?? "all",
            onChange: (v) => {
              setSeasonId(v === "all" ? null : v);
              setTeam(null);
            },
          },
          {
            id: "team",
            label: t("console.athletes.register.team"),
            allLabel: allOf("team", t("console.athletes.list.allTeams")),
            options: teams.map((x) => ({ id: x.teamId, label: x.name })),
            value: teamId ?? "all",
            onChange: setTeam,
          },
          {
            id: "eligibility",
            label: t("console.athletes.field.eligibility"),
            allLabel: t("console.athletes.list.anyEligibility"),
            options: (Object.keys(ELIGIBILITY_LABEL) as RosterEligibility[]).map((id) => ({
              id,
              label: t(ELIGIBILITY_LABEL[id]),
            })),
            match: (r, v) => r.eligibility === v,
          },
        ]}
        getRowId={(r) => r.enrollmentId}
        initialSort={{ column: "number", direction: "ascending" }}
        bulkActions={
          manage
            ? [
                {
                  id: "remove",
                  label: t("console.athletes.rosters.takeOff"),
                  tone: "danger",
                  onAction: (picked) => {
                    setEndReason("left");
                    setRemoving(picked);
                  },
                },
              ]
            : []
        }
        resource={resource}
        rowActions={
          manage
            ? [
                {
                  id: "edit",
                  label: t("console.athletes.rosters.editEntry"),
                  onAction: (r) => setEditing(r),
                },
                {
                  id: "remove",
                  label: t("console.athletes.rosters.takeOff"),
                  tone: "danger",
                  onAction: (r) => {
                    setEndReason("left");
                    setRemoving([r]);
                  },
                },
              ]
            : []
        }
        search={(r) => `${r.name} ${r.team.name} ${r.position ?? ""} ${r.jerseyNumber ?? ""}`}
        searchPlaceholder={t("console.athletes.rosters.searchPlaceholder")}
        onView={(r) => void navigate(`/people/athletes/${r.athleteId}`)}
      />
      <OverlaySheet
        ariaLabel={t("console.athletes.rosters.details")}
        isOpen={editing !== null}
        size="sm"
        onOpenChange={(o) => !o && setEditing(null)}
      >
        {editing ? <EditEntry row={editing} /> : null}
      </OverlaySheet>
      <ReasonDialog
        body={t("console.athletes.rosters.takeOffBody")}
        confirmLabel={t("console.athletes.rosters.takeOff")}
        extra={
          <EnumCombobox
            label={t("console.athletes.rosters.why")}
            options={END_REASONS(t)}
            value={endReason}
            onChange={(v) => setEndReason(v ?? "left")}
          />
        }
        isOpen={removing !== null}
        reasonHint={t("console.athletes.statusAction.reasonHint")}
        reasonLabel={t("console.athletes.rosters.note")}
        reasonRequired={false}
        title={
          removing?.length === 1
            ? t("console.athletes.rosters.takeOffTitle", {
                name: removing[0]!.name,
                team: removing[0]!.team.name,
              })
            : removing
              ? t("console.athletes.rosters.takeOffBulkTitle", { count: removing.length })
              : ""
        }
        onConfirm={async (note) => {
          if (!removing?.length) return;
          const takeOff = (r: Row) =>
            remove.mutateAsync({
              enrollmentId: r.enrollmentId,
              reason: endReason as Exclude<EnrollmentEndReason, "transfer">,
              note: note || null,
            });
          if (removing.length === 1) {
            await takeOff(removing[0]!);
            notify.success(t("console.athletes.rosters.takenOff"), {
              description: removing[0]!.name,
            });
            return;
          }
          await runBulk(t, removing, takeOff, {
            done: (count) => t("console.athletes.rosters.takenOffBulk", { count }),
          });
        }}
        onOpenChange={(o) => !o && setRemoving(null)}
      />
    </div>
  );
}

/** One card per team: fill against capacity, alerts, head coach. Pressing one filters to it. */
function TeamStrip({
  board,
  selected,
  onSelect,
}: {
  board: RosterBoard;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const tr = useT();
  if (!board.teams.length) return null;
  return (
    <ul
      aria-label={tr("console.athletes.rosters.teams")}
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {board.teams.map((t) => {
        const on = selected === t.teamId;
        const head = t.staff.find((s) => s.role === "head_coach")?.name;
        return (
          <li key={t.teamId}>
            <button
              aria-pressed={on}
              className={clsx(
                "flex min-h-11 w-full flex-col gap-2 rounded-control border bg-surface p-3 text-start transition-colors hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus",
                on ? "border-(--lit-edge) aria-pressed:bg-accent-soft" : "border-separator",
              )}
              type="button"
              onClick={() => onSelect(on ? null : t.teamId)}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{t.name}</span>
                  <span className="type-small block truncate text-muted">
                    {t.branchName} · {tr(LEVEL_KEY[t.level])}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <span className="type-data tabular-nums">
                    {t.players.length}/{t.capacity}
                  </span>
                  <SelectedMark shown={on} />
                </span>
              </span>
              <FillMeter
                label={tr("console.athletes.rosters.fillLabel", { team: t.name })}
                max={t.capacity}
                tone={t.players.length > t.capacity ? "danger" : "accent"}
                value={t.players.length}
                valueText={tr("console.athletes.rosters.fillValue", {
                  count: t.players.length,
                  capacity: t.capacity,
                })}
              />
              <span className="type-small flex flex-wrap items-center gap-1.5 text-muted">
                {head ? (
                  <span>{tr("console.athletes.rosters.headCoachName", { name: head })}</span>
                ) : (
                  <span>{tr("console.athletes.rosters.noHeadCoach")}</span>
                )}
                {t.alert ? <ToneChip label={t.alert} tone="warning" /> : null}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function StaffLine({ team }: { team: RosterTeam }) {
  const t = useT();
  return (
    <section
      aria-label={t("console.athletes.rosters.teamStaff", { team: team.name })}
      className="flex flex-wrap items-center gap-2 type-small"
    >
      <span className="type-label text-muted">{t("console.athletes.rosters.staff")}</span>
      {team.staff.length ? (
        team.staff.map((s) => (
          <span key={s.staffId} className="rounded-control bg-surface-secondary px-2 py-1">
            {s.name}
            <span className="text-muted">
              {" "}
              ·{" "}
              {s.role === "head_coach"
                ? t("console.athletes.rosters.headCoach")
                : t("console.athletes.rosters.assistant")}
            </span>
          </span>
        ))
      ) : (
        <span className="text-muted">{t("console.athletes.rosters.noCoaches")}</span>
      )}
      <span className="text-muted">
        · {team.seasonName} ·{" "}
        {t("console.athletes.rosters.placesFree", { count: team.capacity - team.players.length })}
      </span>
    </section>
  );
}

function EditEntry({ row }: { row: Row }) {
  const t = useT();
  const layer = useOverlayLayer();
  const update = useUpdateRosterEntry();
  const initialNum = row.jerseyNumber === null ? "" : String(row.jerseyNumber);
  const [num, setNum] = useState(initialNum);
  const [position, setPosition] = useState<string | null>(row.position);
  const [role, setRole] = useState<string>(row.squadRole);
  const bad = num.trim() !== "" && !/^\d{1,2}$/.test(num.trim());
  /** Unsaved edits: closing (×, Cancel, Esc, backdrop) asks first. */
  const isDirty = num.trim() !== initialNum || position !== row.position || role !== row.squadRole;
  const save = async () => {
    if (bad) return;
    try {
      await update.mutateAsync({
        enrollmentId: row.enrollmentId,
        jerseyNumber: num.trim() === "" ? null : Number(num.trim()),
        position,
        squadRole: role as SquadRole,
      });
      notify.success(t("console.athletes.rosters.updated"), { description: row.name });
      layer.forceClose();
    } catch (e) {
      notify.danger(t("console.athletes.rosters.saveFailed"), { description: errorMessage(e) });
    }
  };
  return (
    <ResourceDrawer
      primary={{
        label: t("console.athletes.rosters.save"),
        isDisabled: bad,
        isPending: update.isPending,
        onPress: () => void save(),
      }}
      subtitle={row.team.name}
      title={row.name}
    >
      <OverlayForm
        className="space-y-4"
        id="roster-entry-form"
        isDirty={isDirty}
        onSubmit={() => void save()}
      >
        <TextField isInvalid={bad} value={num} onChange={setNum}>
          <Label>{t("console.athletes.rosters.shirtNumber")}</Label>
          <Input inputMode="numeric" maxLength={2} placeholder="0–99" />
        </TextField>
        {row.team.positions.length ? (
          <EnumCombobox
            clearable
            label={t("console.athletes.rosters.position")}
            options={row.team.positions.map((p) => ({ id: p, label: p }))}
            value={position}
            onChange={setPosition}
          />
        ) : null}
        <EnumCombobox
          label={t("console.athletes.rosters.role")}
          options={ROLE_OPTIONS(t)}
          value={role}
          onChange={(v) => setRole(v ?? "player")}
        />
        <p className="type-small text-muted">{t("console.athletes.rosters.uniqueNumbers")}</p>
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- add ------------------------------------------------------------------------------------------

interface AddValues extends Record<string, unknown> {
  teamId: string | null;
  athleteId: string | null;
  jerseyNumber: string;
  position: string | null;
  squadRole: SquadRole;
  idempotencyKey: string;
}
interface AddData {
  board: RosterBoard;
  athletes: readonly { id: string; label: string; group: string; teamIds: readonly string[] }[];
  teamId: string | null;
}

const makeAddFlow = (t: T) =>
  defineCreateFlow<AddValues, AddData>({
    id: "rosters.add",
    resource: "athletes",
    tier: "drawer",
    module: "M3",
    title: t("console.athletes.rosters.add"),
    description: t("console.athletes.rosters.addHint"),
    submitLabel: t("console.athletes.rosters.add"),
    review: false,
    draft: false,
    initialValues: (d) => ({
      teamId: d.teamId,
      athleteId: null,
      jerseyNumber: "",
      position: null,
      squadRole: "player",
      idempotencyKey: crypto.randomUUID(),
    }),
    steps: [
      {
        id: "player",
        title: t("console.athletes.squad.player"),
        fields: (d, v) => {
          const team = d.board.teams.find((x) => x.teamId === v.teamId);
          return [
            {
              name: "teamId",
              label: t("console.athletes.register.team"),
              kind: "select",
              required: true,
              options: d.board.teams.map((x) => ({
                id: x.teamId,
                label: `${x.name} · ${x.players.length}/${x.capacity}`,
              })),
              teams: d.board.teams.map((x) => ({
                id: x.teamId,
                name: x.name,
                sportKey: x.sportKey,
                ageGroup: x.ageGroup,
                description: `${teamDescription(x)} · ${x.players.length}/${x.capacity}`,
              })),
            },
            {
              name: "athleteId",
              label: t("console.athletes.profile.athlete"),
              kind: "select",
              required: true,
              options: d.athletes
                .filter((a) => !v.teamId || !a.teamIds.includes(v.teamId))
                .map((a) => ({ id: a.id, label: a.label, group: a.group })),
            },
            {
              name: "jerseyNumber",
              label: t("console.athletes.rosters.shirtNumber"),
              kind: "text",
              placeholder: "0–99",
            },
            ...(team?.positions.length
              ? [
                  {
                    name: "position" as const,
                    label: t("console.athletes.rosters.position"),
                    kind: "select" as const,
                    options: team.positions.map((p) => ({ id: p, label: p })),
                  },
                ]
              : []),
            {
              name: "squadRole",
              label: t("console.athletes.rosters.role"),
              kind: "select",
              required: true,
              options: ROLE_OPTIONS(t),
            },
          ];
        },
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.teamId) e.teamId = t("console.athletes.rosters.err.team");
          if (!v.athleteId) e.athleteId = t("console.athletes.rosters.err.athlete");
          if (v.jerseyNumber.trim() && !/^\d{1,2}$/.test(v.jerseyNumber.trim()))
            e.jerseyNumber = t("console.athletes.rosters.err.number");
          return e;
        },
      },
    ],
  });

export function RosterAddRoute() {
  const t = useT();
  const addFlow = useMemo(() => makeAddFlow(t), [t]);
  const [params] = useSearchParams();
  const board = useAdminRosters();
  const athletes = useAdminAthletes();
  const add = useAddToRoster();
  const data: AddData | undefined =
    board.data && athletes.data
      ? {
          board: board.data,
          teamId: params.get("team"),
          athletes: athletes.data
            .filter((a) => a.athlete.status === "active")
            .map((a) => ({
              id: a.athlete.id,
              label: `${a.athlete.firstName} ${a.athlete.lastName} · ${a.age}`,
              group: a.teams.map((x) => x.name).join(", ") || t("console.athletes.families.noTeam"),
              teamIds: a.teams.map((x) => x.id),
            })),
        }
      : undefined;
  return (
    <CreateFlow
      data={data}
      flow={addFlow}
      onSubmit={async (v) => {
        const team = await add.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          teamId: v.teamId as Id<"team">,
          athleteId: v.athleteId as Id<"athlete">,
          jerseyNumber: v.jerseyNumber.trim() ? Number(v.jerseyNumber.trim()) : null,
          position: v.position,
          squadRole: v.squadRole,
        });
        notify.success(t("console.athletes.rosters.added"), { description: team.name });
        return { to: `/teams/rosters?team=${team.teamId}` };
      }}
    />
  );
}

/** Teams → rosters in Focus Mode: eligibility counts, one fill bar per team. */
function RostersFocus({
  isOpen,
  teams,
  updatedAt,
  onClose,
}: {
  isOpen: boolean;
  teams: readonly RosterTeam[];
  updatedAt: number;
  onClose: () => void;
}) {
  const t = useT();
  const f = useMemo(() => rosterFocus(teams), [teams]);
  return (
    <FocusModeShell
      isOpen={isOpen}
      kpis={
        <KpiStrip label={t("console.athletes.rosters.title")}>
          <MetricKpi label={t("console.focus.rosters.players")} size="lg" value={f.players} />
          <MetricKpi
            label={t(ELIGIBILITY_LABEL.cleared)}
            progress={f.players ? f.cleared / f.players : null}
            size="lg"
            tone="success"
            value={f.cleared}
          />
          <MetricKpi
            label={t(ELIGIBILITY_LABEL.clearance_expired)}
            size="lg"
            tone={f.expired ? "danger" : undefined}
            value={f.expired}
          />
          <MetricKpi
            label={t(ELIGIBILITY_LABEL.clearance_unknown)}
            size="lg"
            tone={f.unknown ? "warning" : undefined}
            value={f.unknown}
          />
        </KpiStrip>
      }
      progress={f.progress}
      progressLabel={t("console.athletes.rosters.teams")}
      title={t("console.athletes.rosters.title")}
      updatedAt={updatedAt}
      onClose={onClose}
    />
  );
}
