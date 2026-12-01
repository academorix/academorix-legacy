import type {
  OversightSession,
  PathwayNomination,
  PathwayStage,
  PathwayView,
} from "@academorix/oversight-api";
import { usePathway } from "@academorix/oversight-api/react";

import { EntityLink } from "@/components/entity-link/entity-link";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { CountValue, DataBar, Panel, QueryState, usePrivacyText } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { useFmt } from "@/functions/format.function";
import { useI18n, type OversightI18nValue } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { Code } from "@/components/public-layout/public-layout";

/*
 * The pathway of a sport for its federation (design canvas, board CcPathway): athletes at each
 * stage as counts, the squads by age band with the floor and the second hidden cell, the coaches,
 * the academies and the nominations. A nominated athlete is a reference: the name is in the
 * federation's own registration system, reached by a link that leaves the product.
 */

type Translate = OversightI18nValue["t"];
type Fmt = ReturnType<typeof useFmt>;
type SquadRow = PathwayView["squads"][number];

const STAGES: readonly PathwayStage[] = [
  "academy",
  "academy_squad",
  "regional_squad",
  "national_squad",
];

function Stages({ view }: { view: PathwayView }) {
  const { t } = useI18n();
  const text = usePrivacyText();
  const sport = t(`oversight.sport.${view.sport}`);
  const top = Math.max(
    1,
    ...view.stages.map((s) => (s.swimmers.kind === "value" ? s.swimmers.n : 0)),
  );
  return (
    <Panel title={t("oversight.pathway.stages.title")}>
      <ol className="space-y-4">
        {STAGES.map((stage) => {
          const row = view.stages.find((s) => s.stage === stage)!;
          const n = row.swimmers.kind === "value" ? row.swimmers.n : 0;
          return (
            <li key={stage} className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">{t(`oversight.pathway.stage.${stage}`)}</span>
                <span className="text-lg font-semibold tabular-nums">
                  <CountValue value={row.swimmers} />
                </span>
              </div>
              <DataBar
                label={`${t(`oversight.pathway.stage.${stage}`)}: ${text.count(row.swimmers)}`}
                share={(n / top) * 100}
              />
              <p className="text-xs text-muted">
                {stage === "academy"
                  ? t("oversight.pathway.stage.academy.hint", { academies: view.kpis.academies.n })
                  : t(`oversight.pathway.stage.${stage}.hint`)}
                {row.next
                  ? ` · ${t(`oversight.pathway.next.${stage as "academy" | "academy_squad" | "regional_squad"}`, { pct: text.rate(row.next) })}`
                  : ""}
              </p>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-xs text-muted">
        {t("oversight.pathway.stages.note")} <span className="sr-only">{sport}</span>
      </p>
    </Panel>
  );
}

/** The squads table's columns. Module-level: its cells are not components defined during render. */
function squadColumns(t: Translate, bands: PathwayView["squadBands"]): SummaryColumn<SquadRow>[] {
  return [
    {
      id: "stage",
      header: t("oversight.pathway.squads.stage"),
      cell: (r) => t(`oversight.pathway.stage.${r.stage}`),
    },
    ...bands.map((b, i) => ({
      id: b,
      header: t(`oversight.age.${b}`),
      align: "end" as const,
      cell: (r: SquadRow) => <CountValue value={r.cells[i]!} />,
    })),
    {
      id: "total",
      header: t("oversight.participation.table.total"),
      align: "end",
      cell: (r) => <CountValue value={r.total} />,
    },
  ];
}

function Squads({ view }: { view: PathwayView }) {
  const { t } = useI18n();
  const columns = squadColumns(t, view.squadBands);
  return (
    <Panel title={t("oversight.pathway.squads.title")}>
      <p className="mb-3 text-xs text-muted">{t("oversight.pathway.squads.sub")}</p>
      <SummaryTable
        caption={t("oversight.pathway.squads.title")}
        columns={columns}
        getRowId={(r) => r.stage}
        minWidth={480}
        rows={view.squads}
      />
      <p className="mt-3 text-xs text-muted">
        {t("oversight.participation.table.note", {
          underFloor: view.squadSuppression.underFloor,
          secondary: view.squadSuppression.secondary,
        })}
      </p>
    </Panel>
  );
}

function Coaches({ view }: { view: PathwayView }) {
  const { t } = useI18n();
  const { n, pct } = useFmt();
  const c = view.coachLevels;
  return (
    <Panel title={t("oversight.pathway.coaches.title")}>
      <p className="mb-3 text-xs text-muted">
        {t("oversight.pathway.coaches.total", { count: n(c.total) })}
      </p>
      <ul className="space-y-2.5">
        {c.levels.map((l) => (
          <li
            key={l.level}
            className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_4.5rem] items-center gap-3 text-sm"
          >
            <span className="wrap-break-word">{t(`oversight.pathway.coaches.${l.level}`)}</span>
            <DataBar
              label={`${t(`oversight.pathway.coaches.${l.level}`)}: ${n(l.n)}`}
              share={l.pct}
            />
            <span className="text-end tabular-nums">
              {n(l.n)} · {pct(l.pct)}
            </span>
          </li>
        ))}
      </ul>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted">
            {t("oversight.pathway.coaches.standards", { count: c.standards.count })}
          </dt>
          <dd className="font-semibold">
            {t("oversight.pathway.coaches.standardsValue", {
              meeting: n(c.standards.meeting),
              of: n(c.standards.of),
            })}
          </dd>
        </div>
        <div>
          <dt className="text-muted">{t("oversight.pathway.coaches.per100")}</dt>
          <dd className="font-semibold">{n(c.per100)}</dd>
        </div>
      </dl>
    </Panel>
  );
}

function Academies({ view }: { view: PathwayView }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const a = view.academies;
  return (
    <Panel title={t("oversight.pathway.academies.title")}>
      <ul className="divide-y divide-separator text-sm">
        {a.items.map((x) => (
          <li
            key={x.academy.id}
            className="flex flex-wrap items-center justify-between gap-2 py-2.5"
          >
            <span className="min-w-0">
              <EntityLink className="font-medium" entity={{ kind: "academy", id: x.academy.id }}>
                {text(x.academy.name)}
              </EntityLink>
              <span className="block text-xs text-muted">
                {x.place ? `${text(x.place)} · ` : ""}
                {names.area(x.areaId)}
                {x.athletes && x.athletes.kind === "value"
                  ? ` · ${t("oversight.pathway.academies.athletes", { count: n(x.athletes.n) })}`
                  : ""}
              </span>
            </span>
            <span className="text-xs text-muted">
              {x.nominations === "held"
                ? t("oversight.pathway.academies.held", { held: n(x.held ?? 0) })
                : x.nominations === "sent"
                  ? t("oversight.pathway.academies.sent")
                  : t("oversight.pathway.academies.none")}
            </span>
          </li>
        ))}
      </ul>
      {a.more ? (
        <p className="mt-3 text-sm">
          <span className="font-medium">
            {t("oversight.pathway.academies.more", { total: n(a.more.total) })}
          </span>
          <span className="block text-xs text-muted">
            {t("oversight.pathway.academies.moreHint", {
              sent: n(a.more.sent),
              none: n(a.more.none),
            })}
          </span>
        </p>
      ) : null}
      <p className="mt-3 text-xs text-muted">{t("oversight.pathway.academies.note")}</p>
    </Panel>
  );
}

/** The nominations table's columns. Module-level: its cells are not components defined during render. */
function nominationColumns(
  t: Translate,
  text: OversightI18nValue["text"],
  date: Fmt["date"],
  registrationUrl: string,
): SummaryColumn<PathwayNomination>[] {
  return [
    {
      id: "nomination",
      header: t("oversight.pathway.nominations.col.nomination"),
      cell: (r) => (
        <span className="block space-y-0.5">
          <Code>{r.id}</Code>
          <span className="block text-xs font-normal text-muted">
            {t("oversight.pathway.nominations.athlete", { ref: r.athleteRef })}
          </span>
        </span>
      ),
    },
    {
      id: "academy",
      header: t("oversight.pathway.nominations.col.academy"),
      cell: (r) => text(r.academy.name),
    },
    {
      id: "age",
      header: t("oversight.pathway.nominations.col.age"),
      cell: (r) => t(`oversight.age.${r.ageBand}`),
    },
    {
      id: "consent",
      header: t("oversight.pathway.nominations.col.consent"),
      cell: (r) => t("oversight.pathway.nominations.consent", { date: date(r.consent.on) }),
    },
    {
      id: "registration",
      header: t("oversight.pathway.nominations.col.registration"),
      cell: (r) =>
        r.registration.status === "registered"
          ? t("oversight.pathway.nominations.registered", { date: date(r.registration.on) })
          : t("oversight.pathway.nominations.waiting"),
    },
    {
      id: "action",
      header: t("oversight.pathway.nominations.col.action"),
      cell: (r) =>
        r.registration.status === "registered" ? (
          <ActionLink newTab href={registrationUrl}>
            {t("oversight.pathway.nominations.open")}
          </ActionLink>
        ) : null,
    },
  ];
}

function Nominations({ view }: { view: PathwayView }) {
  const { t, text } = useI18n();
  const { date, n } = useFmt();
  const columns = nominationColumns(t, text, date, view.registrationUrl);
  const nom = view.nominations;
  return (
    <Panel
      aside={
        <span className="text-xs text-muted">
          {t("oversight.pathway.nominations.shown", {
            shown: n(nom.items.length),
            total: n(nom.total),
          })}
        </span>
      }
      title={`${t("oversight.pathway.nominations.title")} · ${n(nom.total)}`}
    >
      <p className="mb-3 text-xs text-muted">
        {t("oversight.pathway.nominations.sub", { term: t("oversight.pathway.nominations.term") })}
      </p>
      <SummaryTable
        caption={t("oversight.pathway.nominations.title")}
        columns={columns}
        getRowId={(r) => r.id}
        minWidth={860}
        rows={nom.items}
      />
      {nom.heldAtAcademy > 0 ? (
        <div className="mt-3 space-y-1 text-sm">
          <p className="font-medium">
            {t("oversight.pathway.nominations.held", { count: n(nom.heldAtAcademy) })}
          </p>
          <p className="text-xs text-muted">{t("oversight.pathway.nominations.heldBody")}</p>
        </div>
      ) : null}
    </Panel>
  );
}

export function PathwayPanel({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { date, pct } = useFmt();
  const query = usePathway();
  void session;
  return (
    <QueryState query={query} rows={10}>
      {(view) => {
        const sport = t(`oversight.sport.${view.sport}`);
        const k = view.kpis;
        return (
          <>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              {t("oversight.pathway.head", {
                federation: text(view.federation),
                sport: sport.toLowerCase(),
                from: date(view.period.from),
                to: date(view.period.to),
              })}
              <ActionLink newTab href={view.registrationUrl}>
                {t("oversight.pathway.registration")}
              </ActionLink>
            </p>
            <Notice
              kind="info"
              title={t("oversight.pathway.notice", { sport: sport.toLowerCase() })}
            />
            <KpiTiles label={t("oversight.pathway.title", { sport })}>
              <KpiTile
                hint={t("oversight.pathway.kpi.academiesHint", { of: k.academies.of })}
                label={t("oversight.pathway.kpi.academies", { sport })}
                value={k.academies.n}
              />
              <KpiTile
                hint={
                  k.swimmersChange
                    ? t("oversight.pathway.kpi.athletesHint", { pct: pct(k.swimmersChange.pct) })
                    : undefined
                }
                label={t("oversight.pathway.kpi.athletes")}
                value={<CountValue value={k.swimmers} />}
              />
              <KpiTile
                hint={t("oversight.pathway.kpi.coachesHint", { academies: k.coaches.academies })}
                label={t("oversight.pathway.kpi.coaches", { sport })}
                value={k.coaches.n}
              />
              <KpiTile
                hint={t("oversight.pathway.kpi.licensedHint", {
                  pct: pct(k.licensedCoaches.pct),
                  without: k.coaches.n - k.licensedCoaches.n,
                })}
                label={t("oversight.pathway.kpi.licensed")}
                value={k.licensedCoaches.n}
              />
              <KpiTile
                hint={
                  k.nominated.allWithConsent ? t("oversight.pathway.kpi.nominatedHint") : undefined
                }
                label={t("oversight.pathway.kpi.nominated")}
                value={k.nominated.n}
              />
            </KpiTiles>
            <div className="grid gap-4 xl:grid-cols-2">
              <Stages view={view} />
              <Squads view={view} />
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <Coaches view={view} />
              <Academies view={view} />
            </div>
            <Nominations view={view} />
          </>
        );
      }}
    </QueryState>
  );
}
