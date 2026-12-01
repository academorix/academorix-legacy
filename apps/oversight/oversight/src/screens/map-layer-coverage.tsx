import type { CoverageGap, CoverageView as Coverage } from "@academorix/oversight-api";
import { useCoverageArea, useSaveLicencePlan } from "@academorix/oversight-api/react";
import { Button, Checkbox } from "@heroui/react";

import { EntityLink } from "@/components/entity-link/entity-link";
import { CountValue, PersonAvatar, QueryState } from "@/components/kit/kit";
import { KpiTile, KpiTiles, Stat } from "@/components/kpi/kpi";
import type { MapPin, MapShape } from "@/components/map";
import { Notice } from "@/components/notice/notice";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";

import { Block } from "./map-parts";

/*
 * The coverage layer of the map workspace (design canvas, board CcCoverage): where children live
 * with no licensed venue for a sport within a drive time. Venues are places an academy published; children are the statistics
 * office's estimates; the outlines and the gaps are worked out by the server. Choosing gaps adds
 * them up and, for a role that may, saves them as the authority's own licence plan.
 */

function Chosen({
  data,
  chosen,
  drawn,
  onClear,
}: {
  data: Coverage;
  chosen: readonly string[];
  /** The places are the ones inside a line drawn by hand: its size is the line's own. */
  drawn: { km2: number } | null;
  onClear: () => void;
}) {
  const { t, td, inSentence } = useI18n();
  const { n } = useFmt();
  const area = useCoverageArea({ sport: data.sport, minutes: data.minutes, gapIds: chosen });
  const save = useSaveLicencePlan();
  const sport = inSentence(td(`oversight.sport.${data.sport}`, data.sport));
  return (
    <Block
      aside={
        <Button size="sm" variant="ghost" onPress={onClear}>
          {t("oversight.coverage.clear")}
        </Button>
      }
      title={
        drawn
          ? t("oversight.coverage.drawn.title", { count: chosen.length })
          : t("oversight.coverage.chosen.title", { count: chosen.length })
      }
    >
      <QueryState query={area} rows={3}>
        {(a) => (
          <>
            <div className="grid grid-cols-2 gap-4">
              <Stat
                label={t("oversight.coverage.chosen.venues", { sport })}
                value={n(a.licensedVenues)}
              />
              <Stat
                label={t("oversight.coverage.chosen.academies")}
                value={n(a.academiesAnySport)}
              />
              <Stat
                hint={t("oversight.heat.cell.estimate")}
                label={t("oversight.heat.cell.children")}
                value={n(a.children)}
              />
              <Stat
                label={t("oversight.coverage.chosen.athletes", { sport })}
                value={<CountValue value={a.athletes} />}
              />
            </div>
            <p className="mt-4 text-sm">
              {t("oversight.coverage.chosen.gap", {
                children: n(a.children),
                minutes: data.minutes,
              })}
            </p>
            <p className="mt-1 text-xs text-muted">
              {drawn
                ? t("oversight.coverage.drawn.size", { km2: n(drawn.km2) })
                : t("oversight.coverage.chosen.size", { km2: n(a.km2) })}
            </p>
          </>
        )}
      </QueryState>
      {data.canPlan ? (
        <div className="mt-4 space-y-2 border-t border-separator pt-4">
          <Button
            isPending={save.isPending}
            size="sm"
            variant="primary"
            onPress={() =>
              save.mutate(
                { sport: data.sport, gapIds: chosen },
                {
                  onSuccess: () =>
                    notify.success(t("oversight.coverage.plan.saved", { count: chosen.length })),
                  onError: () => notify.error(t("oversight.state.error.title")),
                },
              )
            }
          >
            {t("oversight.coverage.plan.add", { count: chosen.length })}
          </Button>
          <p className="text-xs text-muted">{t("oversight.coverage.plan.note")}</p>
        </div>
      ) : null}
    </Block>
  );
}

/** One place outside: a tick that puts it in or out of the choice, and its figures in words. */
function GapRow({
  gap,
  chosen,
  onToggle,
}: {
  gap: CoverageGap;
  chosen: boolean;
  onToggle: (id: string) => void;
}) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  return (
    <li className="flex items-start gap-2 py-2">
      <Checkbox
        className="min-w-0 flex-1 flex-row items-start gap-2"
        isSelected={chosen}
        onChange={() => onToggle(gap.id)}
      >
        <Checkbox.Content className="items-start">
          <Checkbox.Control className="mt-1">
            <Checkbox.Indicator />
          </Checkbox.Control>
          <span className="flex min-w-0 flex-col items-start gap-0.5">
            <span className="block text-sm font-medium">
              {n(gap.rank)} · {text(gap.name)}
            </span>
            <span className="block text-xs text-muted">
              {t("oversight.coverage.gapLine", {
                children: n(gap.children),
                minutes: gap.nearestMinutes,
              })}
            </span>
            <span className="block text-xs text-muted">
              {t("oversight.coverage.gapKnown", {
                known: gap.knownFacilities,
                applications: gap.applications,
              })}
              {gap.inPlan ? ` · ${t("oversight.coverage.inPlan")}` : ""}
            </span>
          </span>
        </Checkbox.Content>
      </Checkbox>
      <EntityLink className="shrink-0 text-xs text-muted" entity={{ kind: "area", id: gap.areaId }}>
        {names.area(gap.areaId)}
      </EntityLink>
    </li>
  );
}

/** A place outside, chosen on the map or in the list: its figures, and the tick that puts it in the choice. */
export function GapDetails({
  gap,
  chosen,
  onToggle,
}: {
  gap: CoverageGap;
  chosen: boolean;
  onToggle: (id: string) => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <Stat
          hint={t("oversight.heat.cell.estimate")}
          label={t("oversight.heat.cell.children")}
          value={n(gap.children)}
        />
        <Stat
          label={t("oversight.surface.gap.drive")}
          value={t("oversight.coverage.minutes.value", { minutes: gap.nearestMinutes })}
        />
        <Stat label={t("oversight.surface.gap.known")} value={n(gap.knownFacilities)} />
        <Stat label={t("oversight.surface.gap.applications")} value={n(gap.applications)} />
      </div>
      <p className="text-sm">
        {t("oversight.coverage.gapLine", {
          children: n(gap.children),
          minutes: gap.nearestMinutes,
        })}
        {gap.inPlan ? ` · ${t("oversight.coverage.inPlan")}` : ""}
      </p>
      <p className="text-xs text-muted">
        <EntityLink entity={{ kind: "area", id: gap.areaId }}>{names.area(gap.areaId)}</EntityLink>
      </p>
      <Checkbox isSelected={chosen} onChange={() => onToggle(gap.id)}>
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
          <span className="text-sm font-medium">{t("oversight.surface.gap.choose")}</span>
        </Checkbox.Content>
      </Checkbox>
    </div>
  );
}

/** The marks of the coverage layer: venues, the area within the drive time, the ranked gaps. */
export function useCoverageMarks() {
  const { t, td, text, inSentence } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  return (
    data: Coverage,
    chosen: readonly string[],
    withGaps: boolean,
  ): { pins: MapPin[]; shapes: MapShape[] } => {
    // A sport inside a sentence is lower case in English.
    const sportName = inSentence(td(`oversight.sport.${data.sport}`, data.sport));
    return {
      pins: [
        ...data.venues.map((v) => ({
          id: `venue:${v.id}`,
          at: v.at,
          kind: "venue" as const,
          pressable: true,
          label: t("oversight.coverage.venue", { sport: sportName, area: names.area(v.areaId) }),
        })),
        ...(withGaps
          ? data.gaps.map((g) => ({
              id: `gap:${g.id}`,
              at: g.at,
              kind: "gap" as const,
              rank: g.rank,
              selected: chosen.includes(g.id),
              label: t("oversight.coverage.gapLabel", {
                rank: g.rank,
                name: text(g.name),
                children: n(g.children),
                minutes: g.nearestMinutes,
              }),
            }))
          : []),
      ],
      shapes: withGaps
        ? data.reach.map((r) => ({
            id: `reach:${r.venueId}`,
            polygon: r.polygon,
            level: "reach" as const,
          }))
        : [],
    };
  };
}

/** The legend's lines for the coverage layer: each mark with its shape and its words. */
export function CoverageLegend({ data }: { data: Coverage }) {
  const { t, td, inSentence } = useI18n();
  const sportName = inSentence(td(`oversight.sport.${data.sport}`, data.sport));
  return (
    <div className="space-y-2 text-xs">
      <p className="font-semibold">
        {t("oversight.coverage.headline", { sport: sportName, minutes: data.minutes })}
      </p>
      <ul className="space-y-1.5">
        <li className="flex items-center gap-2">
          <span
            aria-hidden
            className="inline-block size-3 rounded-mark bg-(--brand-mark) opacity-30 ring-1 ring-border"
          />
          {t("oversight.coverage.legend.reach", { minutes: data.minutes })}
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block size-2.5 rounded-full bg-foreground" />
          {t("oversight.coverage.legend.venue", { sport: sportName })}
        </li>
        <li className="flex items-center gap-2">
          <span
            aria-hidden
            className="inline-block size-3 rounded-mark border-2 border-dashed border-foreground"
          />
          {t("oversight.coverage.legend.gap")}
        </li>
      </ul>
      <p className="text-muted">{t("oversight.coverage.estimates")}</p>
    </div>
  );
}

/**
 * The coverage layer without the map: the two headline figures, the places outside (each one a
 * tick), what the chosen places hold together, and the authority's saved plan.
 */
export function CoverageFigures({
  data,
  chosen,
  drawn,
  onToggle,
  onClear,
}: {
  data: Coverage;
  chosen: readonly string[];
  /** A line was drawn by hand: its size, whether or not it held a place. */
  drawn: { km2: number } | null;
  onToggle: (id: string) => void;
  onClear: () => void;
}) {
  const { t, td, text, inSentence } = useI18n();
  const { n, pct, date } = useFmt();
  const sportName = inSentence(td(`oversight.sport.${data.sport}`, data.sport));
  return (
    <div className="space-y-5">
      <p className="text-xs text-muted">
        {t("oversight.coverage.licensed", { count: data.licensedAcademies, sport: sportName })}
      </p>
      <KpiTiles className="grid-cols-2" label={t("oversight.coverage.kpis")} layout="grid">
        <KpiTile
          hint={t("oversight.coverage.withinHint", {
            children: n(data.within.children),
            total: n(data.within.of),
          })}
          label={t("oversight.coverage.within", { minutes: data.minutes })}
          value={pct(data.within.pct)}
        />
        <KpiTile
          hint={t("oversight.coverage.outsideHint", { count: data.outside.places })}
          label={t("oversight.coverage.outside")}
          value={n(data.outside.children)}
        />
      </KpiTiles>
      {chosen.length ? (
        <Chosen chosen={chosen} data={data} drawn={drawn} onClear={onClear} />
      ) : drawn ? (
        <Block
          aside={
            <Button size="sm" variant="ghost" onPress={onClear}>
              {t("oversight.coverage.clear")}
            </Button>
          }
          title={t("oversight.coverage.drawn.title", { count: 0 })}
        >
          <Notice
            kind="info"
            title={t("oversight.coverage.draw.none", { minutes: data.minutes })}
          />
        </Block>
      ) : null}
      <Block title={t("oversight.coverage.gaps.title")}>
        {data.gaps.length ? (
          <>
            {chosen.length ? null : (
              <p className="mb-1 text-xs text-muted">{t("oversight.coverage.pick.body")}</p>
            )}
            <ul className="divide-y divide-separator">
              {data.gaps.map((g) => (
                <GapRow key={g.id} chosen={chosen.includes(g.id)} gap={g} onToggle={onToggle} />
              ))}
            </ul>
          </>
        ) : (
          <Notice
            kind="success"
            title={t("oversight.coverage.gaps.none", { minutes: data.minutes })}
          />
        )}
        {data.more.places > 0 ? (
          <p className="mt-2 text-xs text-muted">
            {t("oversight.coverage.more", {
              count: data.more.places,
              children: n(data.more.children),
            })}
          </p>
        ) : null}
      </Block>
      {data.plan ? (
        <Block title={t("oversight.coverage.plan.title")}>
          <p className="text-sm">
            {t("oversight.coverage.plan.line", {
              count: data.plan.gapIds.length,
              children: n(data.plan.children),
            })}
          </p>
          <p className="mt-2 flex items-center gap-2 text-xs text-muted">
            <PersonAvatar person={data.plan.savedBy} size="sm" />
            {t("oversight.coverage.plan.savedBy", {
              name: text(data.plan.savedBy.name),
              date: date(data.plan.savedAt),
            })}
          </p>
        </Block>
      ) : null}
    </div>
  );
}
