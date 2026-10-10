import {
  ROSTER_ELIGIBILITY_LABEL,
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

import { useIsTeamScoped } from "@/lib/access";
import { notify } from "@/components/platform/notify";

import { KpiStripSkeleton } from "../analytics";
import {
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type ResourceColumn,
} from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { LEVEL_LABEL, plural } from "../labels";
import { EnumCombobox } from "../pickers";
import { ReasonDialog } from "../reason-dialog";
import { ToneChip, type ChipTone } from "../tone-chip";
import { ErrorNote } from "../ui";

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
const ROLE_LABEL: Record<SquadRole, string> = {
  player: "Player",
  captain: "Captain",
  trialist: "Trialist",
};
const ROLE_OPTIONS = (Object.keys(ROLE_LABEL) as SquadRole[]).map((id) => ({
  id,
  label: ROLE_LABEL[id],
}));
const END_REASONS: readonly { id: Exclude<EnrollmentEndReason, "transfer">; label: string }[] = [
  { id: "left", label: "Left the academy" },
  { id: "removed", label: "Removed from the team" },
  { id: "season_end", label: "End of season" },
  { id: "other", label: "Other" },
];

export function RostersView() {
  const navigate = useNavigate();
  const teamScoped = useIsTeamScoped();
  const [params, setParams] = useSearchParams();
  const [seasonId, setSeasonId] = useState<string | null>(null);
  const board = useAdminRosters(seasonId as Id<"season"> | null);
  const teamId = params.get("team");
  const [editing, setEditing] = useState<Row | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const [endReason, setEndReason] = useState<string>("left");
  const remove = useRemoveFromRoster();

  const teams = board.data?.teams ?? [];
  const selected = teams.find((t) => t.teamId === teamId) ?? null;
  const rows = useMemo<Row[]>(
    () =>
      (board.data?.teams ?? [])
        .filter((t) => !teamId || t.teamId === teamId)
        .flatMap((t) => t.players.map((p) => ({ ...p, team: t }))),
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
    noun: "player",
    plural: "players",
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
        header: "Athlete",
        isPrimary: true,
        sortable: true,
        value: (r) => r.name,
        cell: (r) => (
          <span className="block min-w-0">
            <Link
              className="block truncate font-semibold text-link"
              to={`/athletes/${r.athleteId}`}
            >
              {r.name}
            </Link>
            <span className="type-small block truncate text-muted">Age {r.age}</span>
          </span>
        ),
      },
      {
        id: "team",
        header: "Team",
        sortable: true,
        card: "subtitle",
        value: (r) => r.team.name,
      },
      {
        id: "position",
        header: "Position",
        sortable: true,
        card: "field",
        value: (r) => r.position ?? "",
        cell: (r) => r.position ?? <span className="text-muted">—</span>,
      },
      {
        id: "role",
        header: "Role",
        card: "field",
        value: (r) => ROLE_LABEL[r.squadRole],
      },
      {
        id: "eligibility",
        header: "Eligibility",
        card: "status",
        sortable: true,
        value: (r) => ROSTER_ELIGIBILITY_LABEL[r.eligibility],
        cell: (r) => (
          <ToneChip
            {...ELIGIBILITY[r.eligibility]}
            label={ROSTER_ELIGIBILITY_LABEL[r.eligibility]}
          />
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={board.data ? rows.length : null}
        description={
          teamScoped
            ? "Your teams' players and staff. Eligibility shows the medical clearance status only — details stay with the medical team."
            : "Every team's players and staff, per season. Eligibility shows the medical clearance status only — details stay with the medical team."
        }
        module="M3"
        primary={
          manage
            ? {
                label: "Add athlete",
                module: "M3",
                onPress: () => void navigate(`add${teamId ? `?team=${teamId}` : ""}`),
              }
            : undefined
        }
        status="live"
        title="Rosters"
      />
      {board.isError ? (
        <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
      ) : !board.data ? (
        <KpiStripSkeleton count={4} label="Loading teams" />
      ) : (
        <TeamStrip board={board.data} selected={teamId} onSelect={setTeam} />
      )}
      {selected ? <StaffLine team={selected} /> : null}
      <ResourceTable<Row>
        ariaLabel="Roster"
        columns={columns}
        csvFilename={
          selected ? `roster-${selected.name.toLowerCase().replace(/\s+/g, "-")}` : "rosters"
        }
        empty={{
          title: selected ? `${selected.name} has no players yet` : "No players on these rosters",
          description: manage
            ? "Add athletes to a team to build its roster."
            : "Players appear here once they're enrolled on your teams.",
          illustration: "onboarding",
        }}
        filters={[
          {
            id: "season",
            label: "Season",
            allLabel: "Active season",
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
            label: "Team",
            allLabel: "All teams",
            options: teams.map((t) => ({ id: t.teamId, label: t.name })),
            value: teamId ?? "all",
            onChange: setTeam,
          },
          {
            id: "eligibility",
            label: "Eligibility",
            allLabel: "Any eligibility",
            options: (Object.keys(ROSTER_ELIGIBILITY_LABEL) as RosterEligibility[]).map((id) => ({
              id,
              label: ROSTER_ELIGIBILITY_LABEL[id],
            })),
            match: (r, v) => r.eligibility === v,
          },
        ]}
        getRowId={(r) => r.enrollmentId}
        initialSort={{ column: "number", direction: "ascending" }}
        resource={resource}
        rowActions={
          manage
            ? [
                { id: "edit", label: "Number, position & role", onAction: (r) => setEditing(r) },
                {
                  id: "remove",
                  label: "Take off the roster",
                  tone: "danger",
                  onAction: (r) => {
                    setEndReason("left");
                    setRemoving(r);
                  },
                },
              ]
            : []
        }
        search={(r) => `${r.name} ${r.team.name} ${r.position ?? ""} ${r.jerseyNumber ?? ""}`}
        searchPlaceholder="Athlete, number or position"
        selectable={false}
        onView={(r) => void navigate(`/athletes/${r.athleteId}`)}
      />
      <OverlaySheet
        ariaLabel="Roster details"
        isOpen={editing !== null}
        size="sm"
        onOpenChange={(o) => !o && setEditing(null)}
      >
        {editing ? <EditEntry row={editing} /> : null}
      </OverlaySheet>
      <ReasonDialog
        body="Their enrollment on this team ends today. Their history, attendance and invoices stay."
        confirmLabel="Take off the roster"
        extra={
          <EnumCombobox
            label="Why"
            options={END_REASONS}
            value={endReason}
            onChange={(v) => setEndReason(v ?? "left")}
          />
        }
        isOpen={removing !== null}
        reasonHint="Recorded on the athlete's history."
        reasonLabel="Note"
        reasonRequired={false}
        title={removing ? `Take ${removing.name} off ${removing.team.name}?` : ""}
        onConfirm={async (note) => {
          if (!removing) return;
          await remove.mutateAsync({
            enrollmentId: removing.enrollmentId,
            reason: endReason as Exclude<EnrollmentEndReason, "transfer">,
            note: note || null,
          });
          notify.success("Taken off the roster", { description: removing.name });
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
  if (!board.teams.length) return null;
  return (
    <ul aria-label="Teams" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {board.teams.map((t) => {
        const fill = Math.min(100, Math.round((t.players.length / Math.max(1, t.capacity)) * 100));
        const on = selected === t.teamId;
        const head = t.staff.find((s) => s.role === "head_coach")?.name;
        return (
          <li key={t.teamId}>
            <button
              aria-pressed={on}
              className={clsx(
                "flex min-h-11 w-full flex-col gap-2 rounded-lg border bg-surface p-3 text-start transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus",
                on ? "border-accent" : "border-separator",
              )}
              type="button"
              onClick={() => onSelect(on ? null : t.teamId)}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{t.name}</span>
                  <span className="type-small block truncate text-muted">
                    {t.branchName} · {LEVEL_LABEL[t.level]}
                  </span>
                </span>
                <span className="type-data shrink-0 text-sm tabular-nums">
                  {t.players.length}/{t.capacity}
                </span>
              </span>
              <span
                aria-hidden
                className="block h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary"
              >
                <span
                  className={clsx(
                    "block h-full rounded-full",
                    t.players.length > t.capacity ? "bg-danger" : "bg-accent",
                  )}
                  style={{ width: `${fill}%` }}
                />
              </span>
              <span className="type-small flex flex-wrap items-center gap-1.5 text-muted">
                {head ? <span>Head coach {head}</span> : <span>No head coach</span>}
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
  return (
    <section
      aria-label={`${team.name} staff`}
      className="flex flex-wrap items-center gap-2 text-sm"
    >
      <span className="type-label text-muted">Staff</span>
      {team.staff.length ? (
        team.staff.map((s) => (
          <span key={s.staffId} className="rounded-sm bg-surface-secondary px-2 py-1">
            {s.name}
            <span className="text-muted">
              {" "}
              · {s.role === "head_coach" ? "Head coach" : "Assistant"}
            </span>
          </span>
        ))
      ) : (
        <span className="text-muted">No coaches assigned</span>
      )}
      <span className="text-muted">
        · {team.seasonName} · {plural(team.capacity - team.players.length, "place")} free
      </span>
    </section>
  );
}

function EditEntry({ row }: { row: Row }) {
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
      notify.success("Roster updated", { description: row.name });
      layer.forceClose();
    } catch (e) {
      notify.danger("Couldn't save", { description: errorMessage(e) });
    }
  };
  return (
    <ResourceDrawer
      primary={{
        label: "Save",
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
          <Label>Shirt number</Label>
          <Input inputMode="numeric" maxLength={2} placeholder="0–99" />
        </TextField>
        {row.team.positions.length ? (
          <EnumCombobox
            clearable
            label="Position"
            options={row.team.positions.map((p) => ({ id: p, label: p }))}
            value={position}
            onChange={setPosition}
          />
        ) : null}
        <EnumCombobox
          label="Role"
          options={ROLE_OPTIONS}
          value={role}
          onChange={(v) => setRole(v ?? "player")}
        />
        <p className="type-small text-muted">Numbers are unique within a team.</p>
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

const addFlow = defineCreateFlow<AddValues, AddData>({
  id: "rosters.add",
  resource: "athletes",
  tier: "drawer",
  module: "M3",
  title: "Add to roster",
  description: "Enrol an athlete on a team. Age rules and places are checked on save.",
  submitLabel: "Add to roster",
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
      title: "Player",
      fields: (d, v) => {
        const team = d.board.teams.find((t) => t.teamId === v.teamId);
        return [
          {
            name: "teamId",
            label: "Team",
            kind: "select",
            required: true,
            options: d.board.teams.map((t) => ({
              id: t.teamId,
              label: `${t.name} · ${t.players.length}/${t.capacity}`,
            })),
          },
          {
            name: "athleteId",
            label: "Athlete",
            kind: "select",
            required: true,
            options: d.athletes
              .filter((a) => !v.teamId || !a.teamIds.includes(v.teamId))
              .map((a) => ({ id: a.id, label: a.label, group: a.group })),
          },
          { name: "jerseyNumber", label: "Shirt number", kind: "text", placeholder: "0–99" },
          ...(team?.positions.length
            ? [
                {
                  name: "position" as const,
                  label: "Position",
                  kind: "select" as const,
                  options: team.positions.map((p) => ({ id: p, label: p })),
                },
              ]
            : []),
          {
            name: "squadRole",
            label: "Role",
            kind: "select",
            required: true,
            options: ROLE_OPTIONS,
          },
        ];
      },
      validate: (v): Record<string, string> => {
        const e: Record<string, string> = {};
        if (!v.teamId) e.teamId = "Choose the team.";
        if (!v.athleteId) e.athleteId = "Choose the athlete.";
        if (v.jerseyNumber.trim() && !/^\d{1,2}$/.test(v.jerseyNumber.trim()))
          e.jerseyNumber = "A number from 0 to 99.";
        return e;
      },
    },
  ],
});

export function RosterAddRoute() {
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
              group: a.teams.map((t) => t.name).join(", ") || "No team",
              teamIds: a.teams.map((t) => t.id),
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
        notify.success("Added to the roster", { description: team.name });
        return { to: `/teams/rosters?team=${team.teamId}` };
      }}
    />
  );
}
