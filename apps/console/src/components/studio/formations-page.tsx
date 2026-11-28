import { useStudioFormations, useStudioTeams } from "@academorix/api/react";
import {
  formationsFor,
  sidePlayers,
  sport,
  surface as surfaceOf,
  type Formation,
  type FormatKey,
  type SportKey,
  type SurfaceId,
} from "@academorix/domain";
import { Card, Chip } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";
import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/lib/i18n";

import { FormationThumb } from "./formation-picker";
import { SelectInput } from "./studio-kit";
import { StudioPage } from "./studio-page";

/** Catalog key per formation phase (the picker's words). */
const PHASE_LABEL = {
  shape: "console.studio.formation.phase.shape",
  attack: "console.studio.formation.phase.attack",
  defence: "console.studio.formation.phase.defence",
  rotation: "console.studio.formation.phase.rotation",
} as const satisfies Record<Formation["phase"], string>;

type Source = "all" | "academy" | "builtIn";

interface Row {
  formation: Formation;
  surfaceId: SurfaceId;
  academy: boolean;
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
 * formation" in the editor's Inspector). Sports without positions say so.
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
  const teams = useStudioTeams();
  const sports = useMemo(
    () => [...new Set((teams.data ?? []).map((tm) => tm.sportKey))],
    [teams.data],
  );
  const [pick, setPick] = useState<string>("");
  const sportKey = (pick || sports.find((k) => formatsOf(k).length) || sports[0] || "") as
    | SportKey
    | "";
  const formats = useMemo(() => (sportKey ? formatsOf(sportKey) : []), [sportKey]);
  const custom = useStudioFormations(sportKey || undefined, !!sportKey && formats.length > 0);
  const [source, setSource] = useState<Source>("all");

  const rows = useMemo<Row[]>(() => {
    const mine = new Set((custom.data ?? []).map((f) => f.id));
    return formats.flatMap(({ format, surfaceId }) =>
      formationsFor(format, custom.data ?? []).map((formation) => ({
        formation,
        surfaceId,
        academy: mine.has(formation.id),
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
  const counts = {
    all: rows.length,
    academy: rows.filter((r) => r.academy).length,
    builtIn: rows.filter((r) => !r.academy).length,
  };
  const shown = rows.filter((r) =>
    source === "all" ? true : source === "academy" ? r.academy : !r.academy,
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        {sports.length > 1 ? (
          <SelectInput
            className="w-52"
            label={t("console.studio.drills.sport")}
            options={sports.map((k) => ({ id: k, label: sport(k).name }))}
            value={sportKey}
            onChange={(v) => {
              setPick(v);
              setSource("all");
            }}
          />
        ) : null}
        {formats.length ? (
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
        ) : null}
      </div>

      {formats.length && !custom.isLoading && !custom.error ? (
        <p aria-live="polite" className="type-small text-muted tabular-nums" data-slot="count-line">
          {t("console.studio.formations.countLine", { count: shown.length, total: counts.all })}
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
      ) : source === "academy" && !counts.academy ? (
        <EmptyState
          action={
            <Link className="type-small font-semibold text-link" to="/studio">
              {t("console.studio.formations.openBoard")}
            </Link>
          }
          pictogram="session"
          title={t("console.studio.formations.noneYet")}
          why={t("console.studio.formations.noneYetWhy", { sport: sportName })}
        />
      ) : (
        <ul
          aria-label={t("console.studio.kit.formations")}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
        >
          {shown.map((r) => (
            <li key={`${r.surfaceId}:${r.formation.id}`}>
              <FormationCard row={r} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FormationCard({ row }: { row: Row }) {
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
        <Chip color={academy ? "accent" : "default"} size="sm" variant="soft">
          <Chip.Label>
            {academy
              ? t("console.studio.formations.academy")
              : t("console.studio.formations.builtIn")}
          </Chip.Label>
        </Chip>
      </div>
      <p className="type-small text-muted">
        {[
          side !== null ? t("console.studio.formations.format", { count: side }) : null,
          t(PHASE_LABEL[formation.phase]),
          academy && formation.version
            ? t("console.studio.formations.version", { version: formation.version })
            : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </Card>
  );
}
