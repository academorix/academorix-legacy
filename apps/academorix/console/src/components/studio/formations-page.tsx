import type { StudioFormation } from "@academorix/api";
import {
  useArchiveStudioItem,
  useSaveStudioBoard,
  useStudioFormations,
  useStudioTeams,
} from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  emptyBoardContent,
  formationsFor,
  sidePlayers,
  sport,
  surface as surfaceOf,
  type Formation,
  type FormatKey,
  type SportKey,
  type SurfaceId,
} from "@academorix/domain";
import { Ellipsis, Plus } from "@gravity-ui/icons";
import { Button, Card, Dropdown } from "@heroui/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { ConfirmDialog } from "@/components/dashboard/crud";
import { ALL, FilterSelect, SearchFilter } from "@/components/dashboard/filters";
import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { FormationThumb } from "./formation-picker";
import { SelectInput, toastError } from "./studio-kit";
import { StudioPage } from "./studio-page";

/**
 * The canvas's phase words (StudioFormations): the domain's shape / attack / defence / rotation
 * said as Any phase / In possession / Out of possession / Rotations.
 */
const PHASE_LABEL = {
  shape: "console.studio.formations.phase.any",
  attack: "console.studio.formations.phase.inPossession",
  defence: "console.studio.formations.phase.outOfPossession",
  rotation: "console.studio.formations.phase.rotations",
} as const satisfies Record<Formation["phase"], AcademorixMessageKey>;

type Source = "all" | "academy" | "builtIn";

interface Row {
  formation: Formation;
  surfaceId: SurfaceId;
  academy: StudioFormation | null;
}

/** One surface per format of a sport, so each format's formations draw on a real outline. */
function formatsOf(sportKey: SportKey): { format: FormatKey; surfaceId: SurfaceId }[] {
  const cfg = sport(sportKey).studio;
  if (cfg.mode !== "field") return [];
  const seen = new Map<FormatKey, SurfaceId>();
  for (const id of cfg.surfaces) {
    const f = surfaceOf(id).format;
    if (!seen.has(f)) seen.set(f, id);
  }
  return [...seen].map(([format, surfaceId]) => ({ format, surfaceId }));
}

/**
 * Route: /studio/formations (StudioFormations) — the shapes coaches drop on a board or a lineup:
 * Academorix's come with the sport, the academy's own are saved from a board ("Save as
 * formation" in the editor's Inspector). Views (All / Your academy / Academorix), a search (`/`),
 * a format filter (7 v 7, 9 v 9, 11 v 11 …), cards with the drawn shape and how many lineups use
 * an academy formation, and Archive (its lineups keep their version). Sports without positions
 * say so.
 */
export function FormationsRoute() {
  const t = useT();
  return (
    <StudioPage
      description={t("console.studio.formations.description")}
      documentTitle={t("console.studio.kit.formations")}
      title={t("console.studio.kit.formations")}
    >
      <FormationsBody />
    </StudioPage>
  );
}

function FormationsBody() {
  const t = useT();
  const navigate = useNavigate();
  const teams = useStudioTeams();
  const sports = useMemo(
    () => [...new Set((teams.data ?? []).map((tm) => tm.sportKey))],
    [teams.data],
  );
  const [pick, setPick] = useState<SportKey | null>(null);
  const sportKey = pick ?? sports.find((k) => formatsOf(k).length > 0) ?? sports[0] ?? null;
  const formats = useMemo(() => (sportKey ? formatsOf(sportKey) : []), [sportKey]);
  const custom = useStudioFormations(sportKey ?? undefined, !!sportKey && formats.length > 0);
  const saveBoard = useSaveStudioBoard();
  const archive = useArchiveStudioItem();
  const [source, setSource] = useState<Source>("all");
  const [format, setFormat] = useState<string>(ALL);
  const [q, setQ] = useState("");
  const [archiving, setArchiving] = useState<StudioFormation | null>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  // "/" jumps to the search, as on every list.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const input = searchRef.current?.querySelector("input");
      if (!input) return;
      e.preventDefault();
      input.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const rows = useMemo<Row[]>(() => {
    const mine = new Map((custom.data ?? []).map((f) => [f.id as string, f]));
    return formats.flatMap(({ format: fk, surfaceId }) =>
      formationsFor(fk, custom.data ?? []).map((formation) => ({
        formation,
        surfaceId,
        academy: mine.get(formation.id) ?? null,
      })),
    );
  }, [formats, custom.data]);

  if (!sportKey)
    return (
      <EmptyState
        pictogram="session"
        title={t("console.studio.formations.noTeams")}
        why={t("console.studio.formations.noTeamsWhy")}
      />
    );

  const sportName = sport(sportKey).name;
  const academyCount = rows.filter((r) => r.academy).length;
  const needle = q.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (source === "all" ? true : source === "academy" ? !!r.academy : !r.academy) &&
      (format === ALL || r.formation.format === format) &&
      (!needle || r.formation.name.toLowerCase().includes(needle)),
  );
  const formatLabel = (fk: FormatKey) => {
    const side = sidePlayers(fk);
    return side !== null ? t("console.studio.formations.format", { count: side }) : fk;
  };
  const newFormation = () => {
    const first = formats.find((f) => format === ALL || f.format === format) ?? formats[0];
    if (!first) return;
    const title = t("console.studio.formations.newBoardTitle", {
      format: formatLabel(first.format),
    });
    saveBoard.mutate(
      {
        title,
        sportKey,
        teamId: null,
        content: emptyBoardContent("field", first.surfaceId, { title }),
        sharedWithAthletes: false,
      },
      {
        onSuccess: (b) => {
          notify.info(t("console.studio.formations.newBoardHint"));
          void navigate(`/studio/boards/${b.id}`);
        },
        onError: (e) => toastError(t("console.studio.formations.newFailed"), e),
      },
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        {sports.length > 1 ? (
          <SelectInput<SportKey>
            className="w-52"
            label={t("console.studio.drills.sport")}
            options={sports.map((k) => ({ id: k, label: sport(k).name }))}
            value={sportKey}
            onChange={(v) => {
              setPick(v);
              setSource("all");
              setFormat(ALL);
            }}
          />
        ) : null}
        {formats.length ? (
          <>
            <ViewSegment<Source>
              ariaLabel={t("console.studio.formations.views")}
              options={[
                { id: "all", label: t("console.studio.formations.allNamed", { sport: sportName }) },
                { id: "academy", label: t("console.studio.formations.academy") },
                { id: "builtIn", label: t("console.studio.formations.academorix") },
              ]}
              value={source}
              onChange={setSource}
            />
            <div ref={searchRef}>
              <SearchFilter
                label={t("console.studio.formations.search")}
                placeholder={t("console.studio.formations.searchPlaceholder")}
                value={q}
                onChange={setQ}
              />
            </div>
            {formats.length > 1 ? (
              <FilterSelect
                allLabel={t("console.studio.formations.allFormats")}
                label={t("console.studio.formations.formatFilter")}
                options={formats.map((f) => ({ id: f.format, label: formatLabel(f.format) }))}
                value={format}
                onChange={setFormat}
              />
            ) : null}
            <Button
              className="ms-auto"
              isDisabled={saveBoard.isPending}
              size="sm"
              onPress={newFormation}
            >
              <Plus aria-hidden className="size-4" /> {t("console.studio.formations.new")}
            </Button>
          </>
        ) : null}
      </div>

      {formats.length && !custom.isLoading && !custom.error ? (
        <p aria-live="polite" className="type-small text-muted tabular-nums" data-slot="count-line">
          {t("console.studio.formations.countLine", { count: shown.length, total: rows.length })}
        </p>
      ) : null}
      {!formats.length ? (
        <EmptyState
          pictogram="session"
          title={t("console.studio.formations.noneForSport", { sport: sportName })}
          why={t("console.studio.formations.noneForSportWhy", { sport: sportName })}
        />
      ) : custom.isLoading ? (
        <RowsSkeleton label={t("console.studio.kit.formations")} rows={4} />
      ) : custom.error ? (
        <ErrorNote error={custom.error} onRetry={() => void custom.refetch()} />
      ) : source === "academy" && !academyCount ? (
        <EmptyState
          action={
            <Button size="sm" variant="secondary" onPress={newFormation}>
              {t("console.studio.formations.new")}
            </Button>
          }
          pictogram="session"
          title={t("console.studio.formations.noneYet")}
          why={t("console.studio.formations.noneYetWhy", { sport: sportName })}
        />
      ) : !shown.length ? (
        <EmptyState
          action={
            <Button
              size="sm"
              variant="secondary"
              onPress={() => {
                setQ("");
                setFormat(ALL);
                setSource("all");
              }}
            >
              {t("console.studio.drillsV2.clearFilters")}
            </Button>
          }
          pictogram="session"
          title={t("console.studio.formations.noMatch")}
          why={t("console.studio.formations.noMatchWhy")}
        />
      ) : (
        <ul
          aria-label={t("console.studio.kit.formations")}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
        >
          {shown.map((r) => (
            <li key={`${r.surfaceId}:${r.formation.id}`}>
              <FormationCard row={r} onArchive={setArchiving} />
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        isOpen={archiving !== null}
        spec={
          archiving
            ? {
                title: t("console.studio.formations.archiveTitle", { name: archiving.name }),
                body: archiving.usedInLineups
                  ? t("console.studio.formations.archiveInUse", {
                      count: archiving.usedInLineups,
                      version: archiving.version,
                    })
                  : t("console.studio.formations.archiveBody"),
                confirmLabel: t("console.studio.formations.archive"),
                tone: "danger",
              }
            : null
        }
        onConfirm={async () => {
          if (!archiving) return;
          try {
            await archive.mutateAsync({ kind: "formation", id: archiving.id });
            notify.success(t("console.studio.formations.archived", { name: archiving.name }));
            void custom.refetch();
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
      />
    </div>
  );
}

function FormationCard({ row, onArchive }: { row: Row; onArchive: (f: StudioFormation) => void }) {
  const t = useT();
  const { formation, surfaceId, academy } = row;
  const side = sidePlayers(formation.format);
  return (
    <Card className="h-full gap-2 p-3">
      <div className="rounded-surface bg-surface-secondary p-2 text-foreground">
        <FormationThumb formation={formation} surfaceId={surfaceId} />
      </div>
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 truncate font-semibold" title={formation.name}>
          {formation.name}
        </h3>
        {academy?.canEdit ? (
          <Dropdown>
            <Button
              isIconOnly
              aria-label={t("console.studio.formations.moreNamed", { name: formation.name })}
              size="sm"
              variant="ghost"
            >
              <Ellipsis aria-hidden className="size-4" />
            </Button>
            <Dropdown.Popover placement="bottom end">
              <Dropdown.Menu
                aria-label={t("console.studio.formations.moreNamed", { name: formation.name })}
                onAction={(key) => {
                  if (key === "archive") onArchive(academy);
                }}
              >
                <Dropdown.Item
                  id="archive"
                  textValue={t("console.studio.formations.archive")}
                  variant="danger"
                >
                  {t("console.studio.formations.archive")}
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
        ) : null}
      </div>
      <p className="type-small text-muted">
        {[
          academy ? t("console.studio.formations.academy") : t("console.studio.formations.builtIn"),
          side !== null ? t("console.studio.formations.format", { count: side }) : null,
          t(PHASE_LABEL[formation.phase]),
          academy ? t("console.studio.formations.version", { version: academy.version }) : null,
          academy ? t("console.studio.formations.usedIn", { count: academy.usedInLineups }) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </Card>
  );
}
