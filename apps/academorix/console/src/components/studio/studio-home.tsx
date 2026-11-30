import { EmptyState } from "@/components/platform/empty-state";
import type { StudioBoardSummary } from "@academorix/api";
import {
  useFlag,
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
import { Link, useNavigate, useOutlet } from "react-router";

import { ALL, FilterSelect } from "@/components/dashboard/filters";
import { formatShortDate } from "@/components/dashboard/format";
import { ErrorNote, Panel, RowsSkeleton } from "@/components/dashboard/ui";
import { useT } from "@/components/i18n/i18n";

import { SelectInput, TextInput, toastError, useTeamSessions } from "./studio-kit";
import { StudioPage } from "./studio-page";
import { SurfaceSvg } from "./surface-svg";
import { useAllOfLevel } from "@academorix/tenancy";
import { minutesWord } from "./studio-words";

function BoardCard({ b }: { b: StudioBoardSummary }) {
  const t = useT();
  const full = useStudioBoard(b.id);
  return (
    <li>
      <Link
        className="flex h-full flex-col gap-2 rounded-control border border-border bg-surface p-2 transition-colors hover:bg-surface-secondary"
        to={`/studio/boards/${b.id}`}
      >
        <div className="aspect-[16/10] overflow-hidden rounded-surface bg-surface-secondary">
          {full.data && full.data.content.mode === "field" ? (
            <SurfaceSvg
              className="h-full"
              content={full.data.content}
              label={t("console.studio.home.preview", { title: b.title })}
            />
          ) : full.data ? (
            <div className="type-small flex h-full items-center justify-center p-3 text-center text-muted">
              {full.data.content.mode === "sets"
                ? t("console.studio.home.swimSets", {
                    count:
                      full.data.content.swim?.blocks.reduce((n, x) => n + x.sets.length, 0) ?? 0,
                  })
                : t("console.studio.home.techniqueSteps", {
                    count: full.data.content.sequence?.steps.length ?? 0,
                  })}
            </div>
          ) : null}
        </div>
        <span className="px-1 font-semibold">{b.title}</span>
        <span className="type-small flex flex-wrap items-center gap-1 px-1 text-muted">
          {b.team?.name ?? t("console.studio.home.personal")} ·{" "}
          {b.surfaceId ? surfaceOf(b.surfaceId).label : sport(b.sportKey).name}
          {b.frames ? ` · ${t("console.studio.home.steps", { count: b.frames })}` : ""}
          {b.sharedWithAthletes ? (
            <Chip color="success" size="sm" variant="soft">
              <Chip.Label>{t("console.studio.home.shared")}</Chip.Label>
            </Chip>
          ) : null}
        </span>
      </Link>
    </li>
  );
}

type Creating = "board" | "plan" | "lineup" | null;

function CreateForm({ kind, onDone }: { kind: Exclude<Creating, null>; onDone: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const teams = useStudioTeams();
  const editable = (teams.data ?? []).filter((tm) => tm.canEdit);
  const [teamId, setTeamId] = useState<string>("");
  const team = editable.find((tm) => tm.id === teamId) ?? editable[0];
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
  if (teams.error) return <ErrorNote error={teams.error} onRetry={() => void teams.refetch()} />;
  if (!team || !cfg)
    return <p className="type-small text-muted">{t("console.studio.home.noRole")}</p>;

  const name =
    title.trim() ||
    (kind === "board"
      ? t("console.studio.home.defaultBoard", { team: team.name })
      : kind === "plan"
        ? t("console.studio.home.defaultPlan", { team: team.name })
        : t("console.studio.home.defaultLineup", { team: team.name }));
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
          onError: (e) => toastError(t("console.studio.home.createBoardFailed"), e),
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
              title: t("console.studio.home.warmUp"),
              drillId: null,
              durationMin: 12,
              intensity: 2,
              notes: null,
            },
            {
              id: "b2",
              phase: "cool_down",
              title: t("console.studio.home.coolDown"),
              drillId: null,
              durationMin: 8,
              intensity: 1,
              notes: null,
            },
          ],
        },
        {
          onSuccess: (p) => void navigate(`/studio/plans/${p.id}`),
          onError: (e) => toastError(t("console.studio.home.createPlanFailed"), e),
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
          onError: (e) => toastError(t("console.studio.home.createLineupFailed"), e),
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
        label={t("console.studio.plan.team")}
        options={editable.map((tm) => ({
          id: tm.id as string,
          label: `${tm.name} · ${sport(tm.sportKey).name}`,
        }))}
        value={team.id}
        onChange={(v) => {
          setTeamId(v);
          setSurfaceId("");
        }}
      />
      <TextInput
        className="w-64"
        label={t("console.studio.drills.title")}
        placeholder={name}
        value={title}
        onChange={setTitle}
      />
      {kind !== "plan" && cfg.mode === "field" ? (
        <SelectInput<SurfaceId>
          className="w-52"
          label={t("console.studio.home.surface")}
          options={cfg.surfaces.map((id) => ({ id, label: surfaceOf(id).label }))}
          value={surf}
          onChange={setSurfaceId}
        />
      ) : null}
      {kind === "lineup" ? (
        <SelectInput
          className="w-64"
          label={t("console.studio.kit.match")}
          options={[
            { id: "", label: t("console.studio.home.noMatchYet") },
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
        {t("console.studio.home.create")}
      </Button>
      <Button size="sm" variant="tertiary" onPress={onDone}>
        {t("console.studio.drills.cancel")}
      </Button>
    </form>
  );
}

/**
 * Route: /studio — boards, session plans and lineups for the teams you can see, in the Studio hub
 * frame. The editors are its child routes: with `studio.layout.v2` on they open over it as a focus
 * modal; off, the old full-page editor replaces it.
 */
export function StudioHome() {
  const v2 = useFlag("studio.layout.v2");
  const editorOpen = useOutlet() !== null;
  if (editorOpen && !v2) return null;
  return <StudioHomeHub />;
}

function StudioHomeHub() {
  const t = useT();
  const allOf = useAllOfLevel();
  const teams = useStudioTeams();
  const [team, setTeam] = useState(ALL);
  const teamId = team === ALL ? undefined : (team as Id<"team">);
  const boards = useStudioBoards(teamId);
  const plans = useStudioPlans(teamId);
  const lineups = useStudioLineups(teamId);
  const [creating, setCreating] = useState<Creating>(null);
  const canCreate = (teams.data ?? []).some((tm) => tm.canEdit);

  return (
    <StudioPage
      actions={
        canCreate ? (
          <>
            <Button size="sm" variant="secondary" onPress={() => setCreating("lineup")}>
              <Plus aria-hidden className="size-4" /> {t("console.studio.home.lineup")}
            </Button>
            <Button size="sm" variant="secondary" onPress={() => setCreating("plan")}>
              <Plus aria-hidden className="size-4" /> {t("console.studio.home.sessionPlan")}
            </Button>
            <Button size="sm" onPress={() => setCreating("board")}>
              <Plus aria-hidden className="size-4" /> {t("console.studio.home.board")}
            </Button>
          </>
        ) : null
      }
      description={t("console.studio.home.description")}
      documentTitle={t("console.studio.home.documentTitle")}
      title={t("console.studio.kit.coachStudio")}
    >
      {creating ? (
        <Card className="gap-3 p-4">
          <h2 className="type-h3">
            {creating === "plan"
              ? t("console.studio.home.newPlan")
              : creating === "lineup"
                ? t("console.studio.home.newLineup")
                : t("console.studio.home.newBoard")}
          </h2>
          <CreateForm kind={creating} onDone={() => setCreating(null)} />
        </Card>
      ) : null}
      <FilterSelect
        allLabel={allOf("team", t("console.studio.home.allTeams"))}
        label={t("console.studio.plan.team")}
        options={(teams.data ?? []).map((tm) => ({ id: tm.id, label: tm.name }))}
        value={team}
        onChange={setTeam}
      />

      <section aria-labelledby="studio-boards" className="space-y-2">
        <h2 className="type-h3" id="studio-boards">
          {t("console.studio.home.boards")}
        </h2>
        {boards.isLoading ? (
          <RowsSkeleton rows={3} />
        ) : boards.error ? (
          <ErrorNote error={boards.error} onRetry={() => void boards.refetch()} />
        ) : !boards.data?.length ? (
          <EmptyState
            title={t("console.studio.home.noBoards")}
            why={t("console.studio.home.noBoardsBody")}
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {boards.data.map((b) => (
              <BoardCard key={b.id} b={b} />
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0 scroll-mt-4" id="plans">
          <Panel title={t("console.studio.home.sessionPlans")}>
            {plans.isLoading ? (
              <RowsSkeleton rows={3} />
            ) : plans.error ? (
              <ErrorNote error={plans.error} onRetry={() => void plans.refetch()} />
            ) : !plans.data?.length ? (
              <EmptyState
                title={t("console.studio.home.noPlans")}
                why={t("console.studio.home.noPlansBody")}
              />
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
                          {p.team?.name ?? t("console.studio.plan.noTeam")} ·{" "}
                          {t("console.studio.home.blocks", { count: p.blocks })} ·{" "}
                          {minutesWord(t, p.minutes)}
                        </span>
                      </span>
                      {p.eventId ? (
                        <Chip color="success" size="sm" variant="soft">
                          <Chip.Label>{t("console.studio.home.attached")}</Chip.Label>
                        </Chip>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <div className="min-w-0 scroll-mt-4" id="lineups">
          <Panel title={t("console.studio.home.lineups")}>
            {lineups.isLoading ? (
              <RowsSkeleton rows={3} />
            ) : lineups.error ? (
              <ErrorNote error={lineups.error} onRetry={() => void lineups.refetch()} />
            ) : !lineups.data?.length ? (
              <EmptyState
                title={t("console.studio.home.noLineups")}
                why={t("console.studio.home.noLineupsBody")}
              />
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
                          {l.team.name} ·{" "}
                          {formationOf(l.formationId)?.name ?? t("console.studio.home.noFormation")}{" "}
                          ·{" "}
                          {t("console.studio.home.lineupCounts", {
                            starters: l.starters,
                            bench: l.bench,
                          })}
                        </span>
                      </span>
                      {l.eventId ? (
                        <Chip color="success" size="sm" variant="soft">
                          <Chip.Label>{t("console.studio.home.matchSet")}</Chip.Label>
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
    </StudioPage>
  );
}
