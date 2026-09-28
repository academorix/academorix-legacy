import type { StudioBoardSummary } from "@academorix/api";
import {
  useSaveStudioBoard,
  useSaveStudioLineup,
  useSaveStudioPlan,
  useStudioBoard,
  useStudioBoards,
  useStudioLineups,
  useStudioPlans,
  useStudioTeams,
} from "@academorix/api/react";
import {
  emptyBoardContent,
  formationsFor,
  formation as formationOf,
  slotsFor,
  sport,
  surface as surfaceOf,
  type Id,
  type SurfaceId,
} from "@academorix/domain";
import { Plus } from "@gravity-ui/icons";
import { Button, Card, Chip } from "@heroui/react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";

import { ALL, FilterSelect } from "@/components/dashboard/filters";
import { formatShortDate } from "@/components/dashboard/format";
import { EmptyNote, ErrorNote, PageHeader, Panel, RowsSkeleton } from "@/components/dashboard/ui";

import {
  minutesLabel,
  SelectInput,
  StudioNav,
  TextInput,
  toastError,
  useTeamSessions,
} from "./studio-kit";
import { SurfaceSvg } from "./surface-svg";

function BoardCard({ b }: { b: StudioBoardSummary }) {
  const full = useStudioBoard(b.id);
  return (
    <li>
      <Link
        className="flex h-full flex-col gap-2 rounded-xl border border-border bg-surface p-2 transition-colors hover:bg-surface-secondary"
        to={`/studio/boards/${b.id}`}
      >
        <div className="aspect-[16/10] overflow-hidden rounded-lg bg-surface-secondary">
          {full.data && full.data.content.mode === "field" ? (
            <SurfaceSvg
              className="h-full"
              content={full.data.content}
              label={`Preview of ${b.title}`}
            />
          ) : full.data ? (
            <div className="type-small flex h-full items-center justify-center p-3 text-center text-muted">
              {full.data.content.mode === "sets"
                ? `${full.data.content.swim?.blocks.reduce((n, x) => n + x.sets.length, 0) ?? 0} swim sets`
                : `${full.data.content.sequence?.steps.length ?? 0} technique steps`}
            </div>
          ) : null}
        </div>
        <span className="px-1 font-semibold">{b.title}</span>
        <span className="type-small flex flex-wrap items-center gap-1 px-1 text-muted">
          {b.team?.name ?? "Personal"} ·{" "}
          {b.surfaceId ? surfaceOf(b.surfaceId).label : sport(b.sportKey).name}
          {b.frames ? ` · ${b.frames} step${b.frames === 1 ? "" : "s"}` : ""}
          {b.sharedWithAthletes ? (
            <Chip color="success" size="sm" variant="soft">
              <Chip.Label>Shared</Chip.Label>
            </Chip>
          ) : null}
        </span>
      </Link>
    </li>
  );
}

type Creating = "board" | "plan" | "lineup" | null;

function CreateForm({ kind, onDone }: { kind: Exclude<Creating, null>; onDone: () => void }) {
  const navigate = useNavigate();
  const teams = useStudioTeams();
  const editable = (teams.data ?? []).filter((t) => t.canEdit);
  const [teamId, setTeamId] = useState<string>("");
  const team = editable.find((t) => t.id === teamId) ?? editable[0];
  const cfg = team ? sport(team.sportKey).studio : null;
  const [title, setTitle] = useState("");
  const [surfaceId, setSurfaceId] = useState<SurfaceId | "">("");
  const [eventId, setEventId] = useState("");
  const surf = (surfaceId || cfg?.surfaces[0] || "generic-field") as SurfaceId;
  const { sessions } = useTeamSessions(team?.id ?? null, "match");
  const saveBoard = useSaveStudioBoard();
  const savePlan = useSaveStudioPlan();
  const saveLineup = useSaveStudioLineup();
  const busy = saveBoard.isPending || savePlan.isPending || saveLineup.isPending;

  if (teams.isLoading) return <RowsSkeleton rows={2} />;
  if (!team || !cfg)
    return (
      <p className="type-small text-muted">Your role can't create Studio content for any team.</p>
    );

  const name =
    title.trim() ||
    (kind === "board"
      ? `${team.name} board`
      : kind === "plan"
        ? `${team.name} session`
        : `${team.name} lineup`);
  const create = () => {
    if (kind === "board")
      saveBoard.mutate(
        {
          title: name,
          sportKey: team.sportKey,
          teamId: team.id,
          content: emptyBoardContent(cfg.mode, cfg.mode === "field" ? surf : null, { title: name }),
          sharedWithAthletes: false,
        },
        {
          onSuccess: (b) => void navigate(`/studio/boards/${b.id}`),
          onError: (e) => toastError("Couldn't create the board", e),
        },
      );
    else if (kind === "plan")
      savePlan.mutate(
        {
          title: name,
          sportKey: team.sportKey,
          teamId: team.id,
          objectives: "",
          blocks: [
            {
              id: "b1",
              phase: "warm_up",
              title: "Warm-up",
              drillId: null,
              durationMin: 12,
              intensity: 2,
              notes: null,
            },
            {
              id: "b2",
              phase: "cool_down",
              title: "Cool-down",
              drillId: null,
              durationMin: 8,
              intensity: 1,
              notes: null,
            },
          ],
        },
        {
          onSuccess: (p) => void navigate(`/studio/plans/${p.id}`),
          onError: (e) => toastError("Couldn't create the plan", e),
        },
      );
    else {
      const fm = formationsFor(surfaceOf(surf).format)[0] ?? null;
      saveLineup.mutate(
        {
          title: name,
          teamId: team.id,
          eventId: eventId ? (eventId as Id<"event">) : null,
          surfaceId: surf,
          sharedWithAthletes: false,
          formationId: fm?.id ?? null,
          slots: slotsFor(formationOf(fm?.id)),
          bench: [],
          captainId: null,
          setPieces: [],
          notes: null,
        },
        {
          onSuccess: (l) => void navigate(`/studio/lineups/${l.id}`),
          onError: (e) => toastError("Couldn't create the lineup", e),
        },
      );
    }
  };

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        create();
      }}
    >
      <SelectInput
        className="w-56"
        label="Team"
        options={editable.map((t) => ({
          id: t.id as string,
          label: `${t.name} · ${sport(t.sportKey).name}`,
        }))}
        value={team.id}
        onChange={(v) => {
          setTeamId(v);
          setSurfaceId("");
        }}
      />
      <TextInput
        className="w-64"
        label="Title"
        placeholder={name}
        value={title}
        onChange={setTitle}
      />
      {kind !== "plan" && cfg.mode === "field" ? (
        <SelectInput<SurfaceId>
          className="w-52"
          label="Surface"
          options={cfg.surfaces.map((id) => ({ id, label: surfaceOf(id).label }))}
          value={surf}
          onChange={setSurfaceId}
        />
      ) : null}
      {kind === "lineup" ? (
        <SelectInput
          className="w-64"
          label="Match"
          options={[
            { id: "", label: "No match yet" },
            ...sessions.map((s) => ({
              id: s.id as string,
              label: `${formatShortDate(s.startsAt)} · ${s.title}`,
            })),
          ]}
          value={eventId}
          onChange={setEventId}
        />
      ) : null}
      <Button isDisabled={busy} size="sm" type="submit">
        Create
      </Button>
      <Button size="sm" variant="tertiary" onPress={onDone}>
        Cancel
      </Button>
    </form>
  );
}

/** Route: /studio — boards, session plans and lineups for the teams you can see. */
export function StudioHome() {
  const teams = useStudioTeams();
  const [team, setTeam] = useState(ALL);
  const teamId = team === ALL ? undefined : (team as Id<"team">);
  const boards = useStudioBoards(teamId);
  const plans = useStudioPlans(teamId);
  const lineups = useStudioLineups(teamId);
  const [creating, setCreating] = useState<Creating>(null);
  const canCreate = (teams.data ?? []).some((t) => t.canEdit);

  return (
    <div className="space-y-5">
      <title>Coach Studio · Academorix Console</title>
      <PageHeader
        actions={
          canCreate ? (
            <>
              <Button size="sm" variant="secondary" onPress={() => setCreating("lineup")}>
                <Plus aria-hidden className="size-4" /> Lineup
              </Button>
              <Button size="sm" variant="secondary" onPress={() => setCreating("plan")}>
                <Plus aria-hidden className="size-4" /> Session plan
              </Button>
              <Button size="sm" onPress={() => setCreating("board")}>
                <Plus aria-hidden className="size-4" /> Board
              </Button>
            </>
          ) : null
        }
        description="What happens inside a session or match: tactics boards, session plans, lineups. The Agenda decides when; Studio decides what."
        title="Coach Studio"
      />
      <StudioNav />
      {creating ? (
        <Card className="gap-3 p-4">
          <h2 className="type-h3">New {creating === "plan" ? "session plan" : creating}</h2>
          <CreateForm kind={creating} onDone={() => setCreating(null)} />
        </Card>
      ) : null}
      <FilterSelect
        allLabel="All teams"
        label="Team"
        options={(teams.data ?? []).map((t) => ({ id: t.id, label: t.name }))}
        value={team}
        onChange={setTeam}
      />

      <section aria-labelledby="studio-boards" className="space-y-2">
        <h2 className="type-h3" id="studio-boards">
          Boards
        </h2>
        {boards.isLoading ? (
          <RowsSkeleton rows={3} />
        ) : boards.error ? (
          <ErrorNote error={boards.error} onRetry={() => void boards.refetch()} />
        ) : !boards.data?.length ? (
          <EmptyNote title="No boards yet">
            Draw a formation, a set piece or a drill diagram.
          </EmptyNote>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {boards.data.map((b) => (
              <BoardCard key={b.id} b={b} />
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Session plans">
          {plans.isLoading ? (
            <RowsSkeleton rows={3} />
          ) : !plans.data?.length ? (
            <EmptyNote title="No session plans">
              Warm-up → drills → game → cool-down, attached to a session.
            </EmptyNote>
          ) : (
            <ul className="divide-y divide-border">
              {plans.data.map((p) => (
                <li key={p.id}>
                  <Link
                    className="flex items-center gap-3 py-2 hover:underline"
                    to={`/studio/plans/${p.id}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{p.title}</span>
                      <span className="type-small text-muted">
                        {p.team?.name ?? "No team"} · {p.blocks} blocks · {minutesLabel(p.minutes)}
                      </span>
                    </span>
                    {p.eventId ? (
                      <Chip color="success" size="sm" variant="soft">
                        <Chip.Label>Attached</Chip.Label>
                      </Chip>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Lineups">
          {lineups.isLoading ? (
            <RowsSkeleton rows={3} />
          ) : !lineups.data?.length ? (
            <EmptyNote title="No lineups">Pick a starting lineup and bench for a match.</EmptyNote>
          ) : (
            <ul className="divide-y divide-border">
              {lineups.data.map((l) => (
                <li key={l.id}>
                  <Link
                    className="flex items-center gap-3 py-2 hover:underline"
                    to={`/studio/lineups/${l.id}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{l.title}</span>
                      <span className="type-small text-muted">
                        {l.team.name} · {formationOf(l.formationId)?.name ?? "No formation"} ·{" "}
                        {l.starters} starting, {l.bench} on the bench
                      </span>
                    </span>
                    {l.eventId ? (
                      <Chip color="success" size="sm" variant="soft">
                        <Chip.Label>Match set</Chip.Label>
                      </Chip>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
