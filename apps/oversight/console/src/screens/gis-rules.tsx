import type {
  GisAssistantRule,
  GisExchangeFormat,
  GisLayerRule,
  GisNeverOnMap,
  GisRules,
  GisWorkedCell,
  OversightSession,
} from "@academorix/oversight-api";
import { useGisRules } from "@academorix/oversight-api/react";
import { Copy, CircleXmark } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useMemo, type ReactNode } from "react";

import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { IconButton } from "@/components/kit-console/icon-button";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { StandardsTabs } from "@/components/standards-kit/standards-kit";
import { Ltr } from "@/components/case-kit/case-kit";
import { AsOfLine, Panel, QueryState } from "@/components/kit/kit";
import { CodePanel } from "@/components/code-panel/code-panel";
import { ActionLink, Pressable } from "@/components/pressable/pressable";
import { useFmt } from "@/functions/format.function";
import { useI18n, useProfile, type OversightI18nValue } from "@/components/i18n/i18n";
import { MAP_ATTRIBUTION, MAP_TILE_HOST } from "@/functions/map-config.function";
import { notify } from "@/components/notify/notify";
import { settingsHref } from "@/functions/settings-window.function";

import { PrivacyLetter } from "./map-parts";

/*
 * The rules a map obeys (design canvas, board CcGisRules), as a reference page reached from the
 * map's layers and from Settings, Boundaries. Everything stated here is the server's answer
 * (`getGisRules`): the layers with their level, audience, refresh and what may leave, the
 * aggregation and suppression steps with the authority's own floor and base, the worked example,
 * what is never on a map, the exchange with the authority's own GIS and the Assistant's rules.
 * The page states no rule of its own and shows no child: every figure counts athletes or places.
 */

type Translate = OversightI18nValue["t"];
type Fmt = ReturnType<typeof useFmt>;

const STEP_ORDER = [
  "fixed_grid",
  "where_they_train",
  "floor",
  "rate_base",
  "secondary",
  "each_month",
  "drawn_areas",
  "safety_coarse",
] as const;

function useAreaWords() {
  const profile = useProfile();
  const { text } = useI18n();
  const top = profile?.levels?.find((l) => l.level === 1);
  return {
    /** The widest level's word, as the authority's profile gives it. */
    top: top ? text(top.label) : "",
    level: (n: number | undefined) => {
      const hit = profile?.levels?.find((l) => l.level === n);
      return hit ? text(hit.label) : "";
    },
  };
}

/*
 * A short contents list at the head of the page, the pattern of Settings' navigation: one row per
 * block, pressed to land on the block, which takes focus (so the keyboard and a screen reader
 * arrive with it) and shows its frame for a moment.
 */
const BLOCKS = [
  ["layers", "oversight.gisRules.layers.title"],
  ["steps", "oversight.gisRules.steps.title"],
  ["example", "oversight.gisRules.contents.example"],
  ["never", "oversight.gisRules.never.title"],
  ["tiles", "oversight.gisRules.tiles.title"],
  ["exchange", "oversight.gisRules.exchange.title"],
  ["assistant", "oversight.gisRules.assistant.title"],
] as const;

function Anchor({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div
      className="min-w-0 scroll-mt-24 rounded-surface outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      data-block={id}
      id={`gis-${id}`}
      tabIndex={-1}
    >
      {children}
    </div>
  );
}

function Contents({ authority }: { authority: string }) {
  const { t } = useI18n();
  const land = (id: string) => {
    const el = document.getElementById(`gis-${id}`);
    if (!el) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
    el.focus({ preventScroll: true });
  };
  return (
    <nav aria-label={t("oversight.gisRules.contents.title")}>
      <Panel title={t("oversight.gisRules.contents.title")}>
        <ol className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">
          {BLOCKS.map(([id, key], i) => (
            <li key={id}>
              <Pressable
                className="w-full rounded-control px-2.5 py-1.5 text-start text-sm transition-colors hover:bg-surface-secondary"
                look="bare"
                onPress={() => land(id)}
              >
                <span className="flex min-h-6 items-center gap-2.5">
                  <span
                    aria-hidden
                    className="inline-grid size-6 shrink-0 place-items-center rounded-full bg-surface-tertiary text-xs font-semibold tabular-nums"
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">{t(key, { authority })}</span>
                </span>
              </Pressable>
            </li>
          ))}
        </ol>
      </Panel>
    </nav>
  );
}

/** The layers table's columns. Module-level: its cells are not components defined during render. */
function layerColumns(
  t: Translate,
  authority: string,
  drawn: (l: GisLayerRule) => string,
): SummaryColumn<GisLayerRule>[] {
  return [
    {
      id: "layer",
      header: t("oversight.gisRules.col.layer"),
      cell: (l) => (
        <span className="block space-y-1">
          <span className="block">{t(`oversight.gisRules.layer.${l.id}`)}</span>
          {l.visibleToYou ? null : (
            <Chip size="sm" variant="secondary">
              <Chip.Label>{t("oversight.gisRules.notYours")}</Chip.Label>
            </Chip>
          )}
        </span>
      ),
    },
    { id: "drawn", header: t("oversight.gisRules.col.drawnAs"), cell: drawn },
    {
      id: "source",
      header: t("oversight.gisRules.col.source"),
      cell: (l) => (
        <span className="text-muted">
          {t(`oversight.gisRules.source.${l.source}`, { authority })}
        </span>
      ),
    },
    {
      id: "level",
      header: t("oversight.gisRules.col.level"),
      cell: (l) => <PrivacyLetter level={l.level} />,
    },
    {
      id: "audience",
      header: t("oversight.gisRules.col.audience"),
      cell: (l) => t(`oversight.gisRules.audience.${l.audience}`, { authority }),
    },
    {
      id: "refresh",
      header: t("oversight.gisRules.col.refresh"),
      cell: (l) => t(`oversight.gisRules.refresh.${l.refresh}`, { authority }),
    },
    {
      id: "exchange",
      header: t("oversight.gisRules.col.exchange"),
      cell: (l) => t(`oversight.gisRules.exchange.${l.exchange}`, { authority }),
    },
  ];
}

function Layers({ rules, authority }: { rules: GisRules; authority: string }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const areaWords = useAreaWords();
  const drawn = (l: GisLayerRule) =>
    l.drawnAs.kind === "areas" && l.drawnAs.level !== undefined
      ? areaWords.level(l.drawnAs.level)
      : t(`oversight.gisRules.drawnAs.${l.drawnAs.kind}`);
  const columns = layerColumns(t, authority, drawn);
  return (
    <Panel aside={<AsOfLine at={rules.workedAt} />} title={t("oversight.gisRules.layers.title")}>
      <p className="mb-3 text-sm text-muted">
        {t("oversight.gisRules.layers.count", { count: n(rules.layers.length) })}
      </p>
      <SummaryTable
        caption={t("oversight.gisRules.layers.title")}
        columns={columns}
        getRowId={(l) => l.id}
        minWidth={960}
        rows={rules.layers}
      />
      <div className="mt-3 space-y-1.5 text-xs text-muted">
        <p>{t("oversight.gisRules.layers.levels")}</p>
        <p>{t("oversight.gisRules.layers.oneAtATime")}</p>
      </div>
    </Panel>
  );
}

function Steps({ rules, authority }: { rules: GisRules; authority: string }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const areaWords = useAreaWords();
  const ordered = STEP_ORDER.map((id) => rules.aggregation.find((s) => s.id === id)).filter(
    (s): s is GisRules["aggregation"][number] => s !== undefined,
  );
  return (
    <Panel title={t("oversight.gisRules.steps.title")}>
      <ol className="space-y-3">
        {ordered.map((step, i) => {
          const values: Record<string, string | number> = { authority, topArea: areaWords.top };
          if (step.id === "fixed_grid") {
            values.city = n(step.km2City);
            values.country = n(step.km2Country);
          }
          if (step.id === "floor") values.minCount = step.minCount;
          if (step.id === "rate_base") values.rateBase = n(step.rateBase);
          if (step.id === "safety_coarse") {
            values.days = step.incidentLagDays;
            values.months = step.safeguardingLagMonths;
          }
          return (
            <li key={step.id} className="flex items-start gap-3 text-sm">
              <span
                aria-hidden
                className="inline-grid size-6 shrink-0 place-items-center rounded-full bg-surface-tertiary text-xs font-semibold tabular-nums"
              >
                {n(i + 1)}
              </span>
              <span className="min-w-0">
                <span className="font-semibold">
                  {t(`oversight.gisRules.step.${step.id}.title`, values)}
                </span>{" "}
                <span className="text-muted">
                  {t(`oversight.gisRules.step.${step.id}.body`, values)}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

/** The worked example's columns. Module-level: its cells are not components defined during render. */
function exampleColumns(
  t: Translate,
  n: Fmt["n"],
  shows: (c: GisWorkedCell) => ReactNode,
): SummaryColumn<GisWorkedCell>[] {
  return [
    {
      id: "cell",
      header: t("oversight.gisRules.example.col.cell"),
      cell: (c) => <Ltr>{c.cell}</Ltr>,
    },
    {
      id: "athletes",
      header: t("oversight.gisRules.example.col.athletes"),
      align: "end",
      cell: (c) => <span className="tabular-nums">{n(c.athletes)}</span>,
    },
    {
      id: "living",
      header: t("oversight.gisRules.example.col.living"),
      align: "end",
      cell: (c) => <span className="tabular-nums">{n(c.childrenLiving)}</span>,
    },
    { id: "shows", header: t("oversight.gisRules.example.col.shows"), cell: shows },
  ];
}

function Example({ rules, authority }: { rules: GisRules; authority: string }) {
  const { t, text } = useI18n();
  const { n, per } = useFmt();
  const ex = rules.example;
  const area = text(ex.area);
  const cell = (id: string) => ex.cells.find((c) => c.cell === id);
  const shows = (c: GisWorkedCell): ReactNode => {
    switch (c.shows.kind) {
      case "rate":
        return per(c.shows.per1000);
      case "under_floor":
        return t("oversight.privacy.fewerThan");
      case "hidden_secondary":
        return t("oversight.privacy.hidden");
      case "no_hexagon":
        return t("oversight.gisRules.example.noHexagon");
    }
  };
  const columns = exampleColumns(t, n, shows);
  const under = cell(ex.hiddenBecause.underFloor);
  const hidden = cell(ex.hiddenBecause.hidden);
  const empty = ex.cells.find((c) => c.shows.kind === "no_hexagon");
  return (
    <Panel title={t("oversight.gisRules.example.title", { count: n(ex.cells.length), name: area })}>
      <p className="mb-3 text-xs text-muted">{t("oversight.gisRules.example.sample")}</p>
      <SummaryTable
        caption={t("oversight.gisRules.example.title", { count: n(ex.cells.length), name: area })}
        columns={columns}
        getRowId={(c) => c.cell}
        minWidth={420}
        rows={ex.cells}
      />
      <p className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-t border-separator pt-3 text-sm">
        <span className="font-semibold">{area}</span>
        <span className="tabular-nums">
          {t("oversight.gisRules.example.total", {
            athletes: n(ex.total.athletes),
            living: n(ex.total.childrenLiving),
            rate: per(ex.total.per1000),
          })}
        </span>
      </p>
      <ul className="mt-3 space-y-1.5 text-sm text-muted">
        {under ? (
          <li>
            {t("oversight.gisRules.example.underNote", {
              cell: under.cell,
              athletes: n(under.athletes),
            })}
          </li>
        ) : null}
        {hidden && under ? (
          <li>
            {t("oversight.gisRules.example.hiddenNote", {
              cell: hidden.cell,
              athletes: n(hidden.athletes),
              under: under.cell,
              name: area,
            })}
          </li>
        ) : null}
        {empty ? <li>{t("oversight.gisRules.example.emptyNote", { cell: empty.cell })}</li> : null}
        <li>{t("oversight.gisRules.example.truth", { authority })}</li>
      </ul>
    </Panel>
  );
}

function Never({ ids }: { ids: readonly GisNeverOnMap[] }) {
  const { t } = useI18n();
  return (
    <Panel title={t("oversight.gisRules.never.title")}>
      <ul className="space-y-2.5 text-sm">
        {ids.map((id) => (
          <li key={id} className="flex items-start gap-2.5">
            <CircleXmark aria-hidden className="mt-1 size-4 shrink-0 text-danger" />
            <span>{t(`oversight.gisRules.never.${id}`)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-1.5 text-xs text-muted">
        <p>{t("oversight.gisRules.never.places")}</p>
        <p>{t("oversight.gisRules.never.photos")}</p>
      </div>
    </Panel>
  );
}

function Tiles({ authority }: { authority: string }) {
  const { t } = useI18n();
  return (
    <Panel title={t("oversight.gisRules.tiles.title")}>
      <ul className="space-y-2.5 text-sm">
        <li>{t("oversight.gisRules.tiles.today", { host: MAP_TILE_HOST })}</li>
        <li>{t("oversight.gisRules.tiles.target", { authority })}</li>
        <li className="text-muted">
          {t("oversight.gisRules.tiles.attribution", { text: MAP_ATTRIBUTION })}
        </li>
      </ul>
    </Panel>
  );
}

/** An address to read out and copy: never mirrored. */
function CopyLink({ url, what }: { url: string; what: string }) {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 flex-1 truncate font-mono text-xs" dir="ltr" title={url}>
        {url}
      </code>
      <IconButton
        label={t("oversight.gisRules.links.copy", { what })}
        onPress={() => {
          try {
            void navigator.clipboard.writeText(url).then(
              () => notify.success(t("oversight.gisRules.links.copied", { what })),
              () => undefined,
            );
          } catch {
            /* the clipboard is blocked: nothing was copied and nothing is claimed */
          }
        }}
      >
        <Copy aria-hidden className="size-4" />
      </IconButton>
    </span>
  );
}

/** The exchange table's columns. Module-level: its cells are not components defined during render. */
function exchangeColumns(t: Translate): SummaryColumn<{ id: GisExchangeFormat }>[] {
  return [
    {
      id: "format",
      header: t("oversight.gisRules.out.col.format"),
      cell: (f) => (
        <span className="whitespace-nowrap">{t(`oversight.gisRules.format.${f.id}`)}</span>
      ),
    },
    {
      id: "carries",
      header: t("oversight.gisRules.out.col.carries"),
      cell: (f) => <span className="font-normal">{t(`oversight.gisRules.carries.${f.id}`)}</span>,
    },
  ];
}

function Exchange({ rules, authority }: { rules: GisRules; authority: string }) {
  const { t, text } = useI18n();
  const { date, list } = useFmt();
  const ex = rules.exchange;
  const out = useMemo(() => ex.out.map((f) => ({ id: f })), [ex.out]);
  const columns = exchangeColumns(t);
  const sample = ex.geojsonSample;
  const json = JSON.stringify(
    {
      type: "Feature",
      geometry: { type: "Polygon", coordinates: ["…"] },
      properties: {
        cell: sample.cell,
        area: text(sample.area),
        month: sample.month,
        athletes: sample.athletes,
        rate: sample.rate,
        label: t("oversight.privacy.fewerThan"),
        suppressed: sample.suppressed,
        children_estimate: sample.childrenEstimate,
        level: sample.level,
      },
    },
    null,
    2,
  );
  return (
    <div className="space-y-4">
      <h2 className="type-section-title">
        {t("oversight.gisRules.exchange.title", { authority })}
      </h2>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title={t("oversight.gisRules.out.title", { authority })}>
          <div className="space-y-3">
            <SummaryTable
              caption={t("oversight.gisRules.out.title", { authority })}
              columns={columns}
              getRowId={(f) => f.id}
              minWidth={420}
              rows={out}
            />
            <CodePanel
              code={json}
              copiedLabel={t("oversight.gisRules.geojson.copied")}
              copyLabel={t("oversight.gisRules.geojson.copy")}
              label={t("oversight.gisRules.geojson.label")}
            />
          </div>
        </Panel>
        <div className="min-w-0 space-y-4">
          <Panel title={t("oversight.gisRules.links.title")}>
            <div className="space-y-3">
              <ul className="divide-y divide-separator rounded-control bg-surface-secondary">
                {ex.links.map((l) => (
                  <li key={l.id} className="space-y-1.5 px-3 py-2.5 text-sm">
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        {t(`oversight.gisRules.format.${l.format}`)}
                        <span className="ms-2 text-xs font-normal text-muted">
                          {t("oversight.gisRules.links.sample", { date: date(l.createdOn) })}
                        </span>
                      </span>
                    </span>
                    <CopyLink url={l.url} what={t(`oversight.gisRules.format.${l.format}`)} />
                    <span className="block text-xs text-muted">
                      {t("oversight.gisRules.links.carries", {
                        layers: list(l.layers.map((id) => t(`oversight.gisRules.layer.${id}`))),
                      })}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted">
                {t("oversight.gisRules.links.note", { authority })}
              </p>
            </div>
          </Panel>
          <Panel title={t("oversight.gisRules.in.title", { authority })}>
            <div className="space-y-2">
              <p className="text-sm">
                {t("oversight.gisRules.in.formats", { projection: ex.in.projection })}
              </p>
              <p className="text-sm text-muted">{t("oversight.gisRules.in.people")}</p>
              <p className="text-sm">
                <ActionLink href={settingsHref("boundaries")}>
                  {t("oversight.gisRules.in.import")}
                </ActionLink>
              </p>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function AssistantRules({
  ids,
  authority,
}: {
  ids: readonly GisAssistantRule[];
  authority: string;
}) {
  const { t } = useI18n();
  return (
    <Panel title={t("oversight.gisRules.assistant.title")}>
      <ul className="space-y-3 text-sm">
        {ids.map((id) => (
          <li key={id}>
            <span className="font-semibold">{t(`oversight.gisRules.assistant.${id}.title`)}</span>{" "}
            <span className="text-muted">
              {t(`oversight.gisRules.assistant.${id}.body`, { authority })}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function GisRulesScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const rules = useGisRules();
  const authority = session.authority.shortName;
  return (
    <PageShell variant="list">
      <PageHeader
        description={t("oversight.gisRules.heading", { authority })}
        title={t("oversight.gisRules.nav")}
      />
      <StandardsTabs current="maps">
        <QueryState query={rules} rows={10}>
          {(data) => (
            <div className="space-y-4">
              <h2 className="type-section-title">{t("oversight.gisRules.title")}</h2>
              <Contents authority={authority} />
              <Anchor id="layers">
                <Layers authority={authority} rules={data} />
              </Anchor>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <Anchor id="steps">
                  <Steps authority={authority} rules={data} />
                </Anchor>
                <Anchor id="example">
                  <Example authority={authority} rules={data} />
                </Anchor>
              </div>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <Anchor id="never">
                  <Never ids={data.never} />
                </Anchor>
                <Anchor id="tiles">
                  <Tiles authority={authority} />
                </Anchor>
              </div>
              <Anchor id="exchange">
                <Exchange authority={authority} rules={data} />
              </Anchor>
              <Anchor id="assistant">
                <AssistantRules authority={authority} ids={data.assistant} />
              </Anchor>
            </div>
          )}
        </QueryState>
      </StandardsTabs>
    </PageShell>
  );
}
