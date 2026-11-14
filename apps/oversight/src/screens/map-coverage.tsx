import type {
  CoverageGap,
  CoverageMinutes,
  CoverageView as Coverage,
  OversightSession,
  SportKey,
} from "@academorix/oversight-api";
import { useCoverage, useCoverageArea, useSaveLicencePlan } from "@academorix/oversight-api/react";
import { Segment } from "@heroui-pro/react/segment";
import { Button, Checkbox } from "@heroui/react";
import { useState } from "react";

import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { AsOfLine, CountValue, InitialsTile, Panel, QueryState, Stat } from "@/components/kit";
import { KpiTile, KpiTiles } from "@/components/kpi";
import { LazyOversightMap, type MapPin, type MapShape } from "@/components/map";
import { ALL, ScopePicker, SportPicker } from "@/components/map-filters";
import { Notice } from "@/components/notice";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";

/*
 * Coverage (design canvas, board CcCoverage): where children live with no licensed venue for a
 * sport within a drive time. Venues are places an academy published; children are the statistics
 * office's estimates; the outlines and the gaps are worked out by the server. Choosing gaps adds
 * them up and, for a role that may, saves them as the authority's own licence plan.
 */

const MINUTES: readonly CoverageMinutes[] = [10, 20, 30];

function Chosen({
  data,
  chosen,
  onClear,
}: {
  data: Coverage;
  chosen: readonly string[];
  onClear: () => void;
}) {
  const { t, td, inSentence } = useI18n();
  const { n } = useFmt();
  const area = useCoverageArea({ sport: data.sport, minutes: data.minutes, gapIds: chosen });
  const save = useSaveLicencePlan();
  const sport = inSentence(td(`oversight.sport.${data.sport}`, data.sport));
  return (
    <Panel
      aside={
        <Button size="sm" variant="ghost" onPress={onClear}>
          {t("oversight.coverage.clear")}
        </Button>
      }
      title={t("oversight.coverage.chosen.title", { count: chosen.length })}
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
              {t("oversight.coverage.chosen.size", { km2: n(a.km2) })}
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
    </Panel>
  );
}

export function CoverageView({ session }: { session: OversightSession }) {
  const { t, td, text, inSentence } = useI18n();
  const { n, pct, date } = useFmt();
  const names = useNames();
  const [sport, setSport] = useState<SportKey>("swimming");
  const [minutes, setMinutes] = useState<CoverageMinutes>(20);
  const [scope, setScope] = useState(ALL);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const coverage = useCoverage({ sport, minutes, ...(scope === ALL ? {} : { scope }) });
  const toggle = (id: string) =>
    setChosen((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  // A sport inside a sentence is lower case in English.
  const sportName = inSentence(td(`oversight.sport.${sport}`, sport));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <SportPicker
          allowAll={false}
          value={sport}
          onChange={(s) => {
            if (s) setSport(s);
            setChosen([]);
          }}
        />
        <Segment
          aria-label={t("oversight.coverage.minutes.label")}
          selectedKey={String(minutes)}
          size="sm"
          onSelectionChange={(key) => {
            setMinutes(Number(key) as CoverageMinutes);
            setChosen([]);
          }}
        >
          {MINUTES.map((m) => (
            <Segment.Item key={m} id={String(m)}>
              {t("oversight.coverage.minutes.value", { minutes: m })}
            </Segment.Item>
          ))}
        </Segment>
        <ScopePicker
          session={session}
          value={scope}
          onChange={(s) => {
            setScope(s);
            setChosen([]);
          }}
        />
      </div>

      <QueryState query={coverage} rows={8}>
        {(data) => {
          // A gap that left the view (a longer drive time, another office) is no longer chosen.
          const live = chosen.filter((id) => data.gaps.some((g) => g.id === id));
          const pins: MapPin[] = [
            ...data.venues.map((v) => ({
              id: `venue:${v.id}`,
              at: v.at,
              kind: "venue" as const,
              label: t("oversight.coverage.venue", {
                sport: sportName,
                area: names.area(v.areaId),
              }),
            })),
            ...data.gaps.map((g) => ({
              id: `gap:${g.id}`,
              at: g.at,
              kind: "gap" as const,
              rank: g.rank,
              selected: live.includes(g.id),
              label: t("oversight.coverage.gapLabel", {
                rank: g.rank,
                name: text(g.name),
                children: n(g.children),
                minutes: g.nearestMinutes,
              }),
            })),
          ];
          const shapes: MapShape[] = data.reach.map((r) => ({
            id: r.venueId,
            polygon: r.polygon,
            level: "reach",
          }));
          return (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                <span>
                  {t("oversight.coverage.headline", { sport: sportName, minutes: data.minutes })} ·{" "}
                  {t("oversight.coverage.licensed", {
                    count: data.licensedAcademies,
                    sport: sportName,
                  })}
                </span>
                <AsOfLine at={data.asOf.at} />
              </div>
              <KpiTiles label={t("oversight.coverage.kpis")}>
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
              <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <div className="space-y-3">
                  <div className="h-[32rem]">
                    <LazyOversightMap
                      ariaLabel={t("oversight.coverage.headline", {
                        sport: sportName,
                        minutes: data.minutes,
                      })}
                      pins={pins}
                      shapes={shapes}
                      view={session.profile.map}
                      onSelect={(kind, id) => {
                        if (kind === "pin" && id.startsWith("gap:"))
                          toggle(id.slice("gap:".length));
                      }}
                    />
                  </div>
                  <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted">
                    <li className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="inline-block size-3 rounded-sm bg-(--brand-mark) opacity-30 ring-1 ring-border"
                      />
                      {t("oversight.coverage.legend.reach", { minutes: data.minutes })}
                    </li>
                    <li className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="inline-block size-2.5 rounded-full bg-foreground"
                      />
                      {t("oversight.coverage.legend.venue", { sport: sportName })}
                    </li>
                    <li className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="inline-block size-3 rounded-sm border-2 border-dashed border-foreground"
                      />
                      {t("oversight.coverage.legend.gap")}
                    </li>
                  </ul>
                  <p className="text-xs text-muted">{t("oversight.coverage.estimates")}</p>
                </div>
                <div className="space-y-4">
                  {live.length ? (
                    <Chosen chosen={live} data={data} onClear={() => setChosen([])} />
                  ) : (
                    <Panel title={t("oversight.coverage.pick.title")}>
                      <p className="text-sm text-muted">{t("oversight.coverage.pick.body")}</p>
                    </Panel>
                  )}
                  {data.plan ? (
                    <Panel title={t("oversight.coverage.plan.title")}>
                      <p className="text-sm">
                        {t("oversight.coverage.plan.line", {
                          count: data.plan.gapIds.length,
                          children: n(data.plan.children),
                        })}
                      </p>
                      <p className="mt-2 flex items-center gap-2 text-xs text-muted">
                        <InitialsTile initials={data.plan.savedBy.initials} size="sm" />
                        {t("oversight.coverage.plan.savedBy", {
                          name: text(data.plan.savedBy.name),
                          date: date(data.plan.savedAt),
                        })}
                      </p>
                    </Panel>
                  ) : null}
                </div>
              </div>
              <Panel title={t("oversight.coverage.gaps.title")}>
                {data.gaps.length ? (
                  <DataTable<CoverageGap>
                    caption={t("oversight.coverage.gaps.title")}
                    columns={[
                      {
                        id: "place",
                        header: t("oversight.coverage.col.place"),
                        cell: (g) => (
                          <Checkbox
                            className="flex-row items-center gap-2"
                            isSelected={live.includes(g.id)}
                            onChange={() => toggle(g.id)}
                          >
                            <Checkbox.Control>
                              <Checkbox.Indicator />
                            </Checkbox.Control>
                            <Checkbox.Content>
                              {n(g.rank)} · {text(g.name)}
                            </Checkbox.Content>
                          </Checkbox>
                        ),
                      },
                      {
                        id: "area",
                        header: t("oversight.heat.col.area"),
                        cell: (g) => (
                          <EntityLink entity={{ kind: "area", id: g.areaId }}>
                            {names.area(g.areaId)}
                          </EntityLink>
                        ),
                      },
                      {
                        id: "children",
                        header: t("oversight.heat.cell.children"),
                        align: "end",
                        cell: (g) => n(g.children),
                      },
                      {
                        id: "nearest",
                        header: t("oversight.coverage.col.nearest"),
                        align: "end",
                        cell: (g) =>
                          t("oversight.coverage.minutes.value", { minutes: g.nearestMinutes }),
                      },
                      {
                        id: "known",
                        header: t("oversight.coverage.col.known"),
                        align: "end",
                        cell: (g) => n(g.knownFacilities),
                      },
                      {
                        id: "applications",
                        header: t("oversight.coverage.col.applications"),
                        align: "end",
                        cell: (g) => n(g.applications),
                      },
                      {
                        id: "plan",
                        header: t("oversight.coverage.col.plan"),
                        cell: (g) => (g.inPlan ? t("oversight.coverage.inPlan") : ""),
                      },
                    ]}
                    getRowId={(g) => g.id}
                    minWidth={720}
                    rows={data.gaps}
                  />
                ) : (
                  <Notice
                    kind="success"
                    title={t("oversight.coverage.gaps.none", { minutes: data.minutes })}
                  />
                )}
                {data.more.places > 0 ? (
                  <p className="mt-3 text-xs text-muted">
                    {t("oversight.coverage.more", {
                      count: data.more.places,
                      children: n(data.more.children),
                    })}
                  </p>
                ) : null}
              </Panel>
            </>
          );
        }}
      </QueryState>
    </div>
  );
}
