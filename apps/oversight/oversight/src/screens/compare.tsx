import type { CompareColumn, CompareView, OversightSession } from "@academorix/oversight-api";
import { COMPARE_MAX } from "@academorix/oversight-api";
import { useCompare } from "@academorix/oversight-api/react";
import { CircleCheck, CircleDashed, CircleXmark, Xmark } from "@gravity-ui/icons";
import { useSearchParams } from "react-router";

import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { EntityLink } from "@/components/entity-link/entity-link";
import { ExportMenu } from "@/components/export-menu/export-menu";
import { EmptyState } from "@/components/kit-console/empty-state";
import { IconButton } from "@/components/kit-console/icon-button";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import {
  AsOfLine,
  BandChip,
  CountValue,
  DataBar,
  LicenceChip,
  OrgTile,
  Panel,
  QueryState,
  RateValue,
  useFindingsText,
  usePrivacyText,
} from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { AcademyPicker } from "@/components/academy-picker/academy-picker";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * Compare academies (design canvas, board CcCompare): up to four academies side by side, against
 * the pack in force. The academies are named in the address (`?ids=`), so a link opens the same
 * comparison. Every figure is the server's: a count of children is a `Count`, a rate may be "too
 * few", and an academy outside reach refuses the whole comparison.
 */

type Row = { id: string; label: string; cell: (c: CompareColumn) => React.ReactNode };

function useIds(): [string[], (ids: string[]) => void] {
  const [params, setParams] = useSearchParams();
  const ids = (params.get("ids") ?? "").split(",").filter(Boolean).slice(0, COMPARE_MAX);
  return [
    ids,
    (next) =>
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          if (next.length) out.set("ids", next.join(","));
          else out.delete("ids");
          return out;
        },
        { replace: true },
      ),
  ];
}

function ColumnHead({ c, onRemove }: { c: CompareColumn; onRemove: () => void }) {
  const { t, td, text } = useI18n();
  const { list } = useFmt();
  const names = useNames();
  return (
    <div className="flex min-w-40 items-start gap-2.5">
      <OrgTile initials={c.initials} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-semibold">
          <EntityLink entity={{ kind: "academy", id: c.academy.id }}>
            {text(c.academy.name)}
          </EntityLink>
        </p>
        <p className="text-xs font-normal text-muted">
          {list([
            list(c.areaIds.map((id) => names.area(id))),
            list(c.sports.map((s) => td(`oversight.sport.${s}`, s))),
          ])}
          {c.athletes ? (
            <>
              {" · "}
              <CountValue value={c.athletes} /> {t("oversight.map.athletes")}
            </>
          ) : null}
        </p>
      </div>
      <IconButton
        label={t("oversight.compare.remove", { name: text(c.academy.name) })}
        size="sm"
        onPress={onRemove}
      >
        <Xmark aria-hidden className="size-4" />
      </IconButton>
    </div>
  );
}

/* The measure cell is defined once here (a component defined inside a screen is a new component on every render). */
const measureOf = (r: Row) => <span className="text-sm font-medium">{r.label}</span>;

function Group({ title, view, rows }: { title: string; view: CompareView; rows: readonly Row[] }) {
  const { t, text } = useI18n();
  const columns: SummaryColumn<Row>[] = [
    {
      id: "measure",
      header: t("oversight.compare.col.measure"),
      cell: measureOf,
    },
    ...view.columns.map((c): SummaryColumn<Row> => ({
      id: c.academy.id,
      header: text(c.academy.name),
      cell: (r) => r.cell(c),
    })),
  ];
  return (
    <Panel title={title}>
      <SummaryTable
        caption={title}
        columns={columns}
        getRowId={(r) => r.id}
        minWidth={200 + view.columns.length * 190}
        phone="scroll"
        rows={rows}
      />
    </Panel>
  );
}

function useCompareGroups(view: CompareView, remove: (id: string) => void) {
  const { t, td } = useI18n();
  const { n, date, list } = useFmt();
  const findings = useFindingsText();
  const sentence = useTextRef();
  const kind = (k: string) => td(`oversight.visit.kind.${k}`, k);
  const heads: Row = {
    id: "head",
    label: "",
    cell: (c) => <ColumnHead c={c} onRemove={() => remove(c.academy.id)} />,
  };
  const pillarKeys = view.columns.find((c) => c.pillars)?.pillars?.map((p) => p.key) ?? [];
  const spread = view.columns.find((c) => c.spread);
  const rowsScore: Row[] = [
    heads,
    {
      id: "score",
      label: t("oversight.compare.score"),
      cell: (c) =>
        c.score !== null ? (
          <span className="flex flex-wrap items-center gap-2">
            <span className="type-figure text-3xl leading-none">{n(c.score)}</span>
            <BandChip band={c.band} />
          </span>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            <BandChip band={c.band} />
            <span className="text-xs text-muted">{t("oversight.compare.noScore")}</span>
          </span>
        ),
    },
  ];
  const rowsPillars: Row[] = pillarKeys.map((key, i) => ({
    id: key,
    label: t(`oversight.pillar.${key}`),
    cell: (c) => {
      const p = c.pillars?.[i];
      if (!p) return <span className="text-muted">{t("oversight.compare.noData")}</span>;
      if (c.spread && p.key === c.spread.pillar)
        return <span className="text-muted">{t("oversight.compare.notScored")}</span>;
      return (
        <span className="block space-y-1">
          <span className="block text-sm">
            <span className="font-semibold">{n(p.points)}</span>{" "}
            <span className="text-muted">
              {t("oversight.compare.ofWeight", { weight: n(p.weight) })}
            </span>
          </span>
          <DataBar
            label={t("oversight.compare.pillarOf", {
              points: n(p.points),
              weight: n(p.weight),
            })}
            share={(p.points / p.weight) * 100}
          />
        </span>
      );
    },
  }));
  const rowsLicence: Row[] = [
    {
      id: "licence",
      label: t("oversight.compare.licence"),
      cell: (c) => (
        <span className="block space-y-1">
          <LicenceChip status={c.licence.status} />
          {c.licence.validTo ? (
            <span className="block text-xs text-muted">
              {t("oversight.compare.licenceTo", { date: date(c.licence.validTo) })}
              {c.licence.conditions.length
                ? ` · ${list(
                    c.licence.conditions.map((x) => sentence("oversight.licenceCondition.", x)),
                  )}`
                : ""}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "staff",
      label: t("oversight.compare.staff"),
      cell: (c) =>
        c.staff ? (
          <span className="block space-y-0.5 text-sm">
            <span className="block font-medium">
              {t("oversight.compare.staffOf", {
                verified: n(c.staff.verified),
                of: n(c.staff.of),
              })}
              {" · "}
              {c.staff.rate.kind === "value" ? (
                <RateValue value={c.staff.rate} />
              ) : (
                <span className="font-normal text-muted">{t("oversight.compare.rateTooFew")}</span>
              )}
            </span>
            {c.staff.inReview ? (
              <span className="block text-xs text-muted">
                {t("oversight.compare.staffInReview", { count: c.staff.inReview })}
              </span>
            ) : null}
          </span>
        ) : (
          <span className="text-muted">{t("oversight.compare.noData")}</span>
        ),
    },
  ];
  const rowsSafety: Row[] = [
    {
      id: "ratio",
      label: t("oversight.compare.ratio"),
      cell: (c) =>
        c.safety.ratio ? (
          <span className="block space-y-0.5 text-sm">
            <span className="block font-medium">
              {c.safety.ratio.rate.kind === "value" ? (
                <RateValue value={c.safety.ratio.rate} />
              ) : (
                <span className="font-normal text-muted">{t("oversight.compare.rateTooFew")}</span>
              )}
            </span>
            <span className="block text-xs text-muted">
              {t("oversight.compare.ratioOf", { sessions: c.safety.ratio.sessions })}
              {c.safety.ratio.alertOpen ? (
                <>
                  {" · "}
                  <StatusChip
                    icon={CircleXmark}
                    label={t("oversight.compare.ratioAlert")}
                    tone="warning"
                  />
                </>
              ) : null}
            </span>
          </span>
        ) : (
          <span className="text-muted">{t("oversight.compare.notReported")}</span>
        ),
    },
    {
      id: "signedOff",
      label: t("oversight.compare.signedOff"),
      cell: (c) =>
        c.safety.signedOff.kind === "value" ? (
          <RateValue value={c.safety.signedOff} />
        ) : (
          <span className="text-sm text-muted">{t("oversight.compare.rateTooFew")}</span>
        ),
    },
    {
      id: "findings",
      label: t("oversight.compare.findings"),
      cell: (c) => (
        <span className="block space-y-0.5 text-sm">
          <span className="block">{findings(c.findings.open)}</span>
          {c.findings.correctiveOverdue ? (
            <span className="block text-xs text-muted">
              {t("oversight.compare.overdue", { count: c.findings.correctiveOverdue })}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "last",
      label: t("oversight.compare.last"),
      cell: (c) =>
        c.lastInspection ? (
          <span className="block space-y-0.5 text-sm">
            <span className="block">
              {t("oversight.compare.lastLine", {
                date: date(c.lastInspection.date),
                kind: kind(c.lastInspection.kind),
              })}
            </span>
            <span className="block text-xs text-muted">
              {t("oversight.compare.lastFindings", { count: c.lastInspection.findings })}
            </span>
          </span>
        ) : (
          <span className="text-muted">{t("oversight.compare.never")}</span>
        ),
    },
    {
      id: "next",
      label: t("oversight.compare.next"),
      cell: (c) =>
        c.nextInspection ? (
          <span className="text-sm">
            {t("oversight.compare.nextLine", {
              date: date(c.nextInspection.date),
              time: c.nextInspection.time,
              kind: kind(c.nextInspection.kind),
            })}
          </span>
        ) : (
          <span className="text-muted">{t("oversight.compare.nextNone")}</span>
        ),
    },
  ];
  const rowsFamily: Row[] = [
    {
      id: "family",
      label: t("oversight.compare.family"),
      cell: (c) =>
        c.family ? (
          <span className="block space-y-0.5 text-sm">
            <span className="block">
              {c.family.answers >= c.family.needed
                ? t("oversight.compare.familyAnswers", {
                    answers: n(c.family.answers),
                    families: n(c.family.families),
                  })
                : t("oversight.compare.familyFew", {
                    answers: n(c.family.answers),
                    needed: n(c.family.needed),
                  })}
            </span>
          </span>
        ) : (
          <span className="text-muted">{t("oversight.compare.noData")}</span>
        ),
    },
  ];
  const rowsSport: Row[] = view.sportStandards.map((s) => ({
    id: s.key,
    label: t(`oversight.compare.sport.${s.key}`, {
      sport: td(`oversight.sport.${s.sport}`, s.sport),
    }),
    cell: (c) => {
      const v = s.status[c.academy.id];
      if (!v || v.status === "not_applicable")
        return (
          <span className="inline-flex items-center gap-1.5 text-sm text-muted">
            <CircleDashed aria-hidden className="size-3.5" />
            {t("oversight.compare.sport.not_applicable")}
          </span>
        );
      return (
        <StatusChip
          icon={v.status === "met" ? CircleCheck : CircleXmark}
          label={t(`oversight.compare.sport.${v.status}`)}
          tone={v.status === "met" ? "success" : "danger"}
        />
      );
    },
  }));
  return {
    spread,
    groups: [
      { id: "score", title: t("oversight.compare.group.score"), rows: rowsScore },
      { id: "pillars", title: t("oversight.compare.group.pillars"), rows: rowsPillars },
      { id: "licence", title: t("oversight.compare.group.licence"), rows: rowsLicence },
      { id: "safety", title: t("oversight.compare.group.safety"), rows: rowsSafety },
      { id: "family", title: t("oversight.compare.group.family"), rows: rowsFamily },
      { id: "sport", title: t("oversight.compare.group.sport"), rows: rowsSport },
    ].filter((g) => g.rows.length > 0),
  };
}

function Comparison({ view, remove }: { view: CompareView; remove: (id: string) => void }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const { groups, spread } = useCompareGroups(view, remove);
  return (
    <div className="space-y-4">
      {spread?.spread ? (
        <Notice
          kind="info"
          title={t("oversight.compare.spread", {
            academy: text(spread.academy.name),
            points: n(spread.spread.points),
            of: n(spread.spread.of),
            score: n(spread.spread.score),
          })}
        />
      ) : null}
      {groups.map((g) => (
        <Group key={g.id} rows={g.rows} title={g.title} view={view} />
      ))}
    </div>
  );
}

export function CompareScreen({ session }: { session: OversightSession }) {
  const { t, td, text, band } = useI18n();
  const { n, date } = useFmt();
  const privacy = usePrivacyText();
  const [ids, setIds] = useIds();
  const compare = useCompare(ids);
  // The measures of the table as a file: one row each, one column per academy, a figure about
  // children as the screen words it.
  const exportCompare = compare.data
    ? () => {
        const cols = compare.data!.columns;
        const row = (label: string, cell: (c: CompareColumn) => string) => [
          label,
          ...cols.map(cell),
        ];
        const dash = t("oversight.compare.noData");
        return {
          head: [t("oversight.compare.col.measure"), ...cols.map((c) => text(c.academy.name))],
          rows: [
            row(t("oversight.drawer.sports"), (c) =>
              c.sports.map((s) => td(`oversight.sport.${s}`, s)).join("; "),
            ),
            row(t("oversight.overview.kpi.athletes"), (c) =>
              c.athletes ? privacy.count(c.athletes) : dash,
            ),
            row(t("oversight.register.col.band"), (c) => band(c.band)),
            row(t("oversight.compare.score"), (c) => (c.score === null ? dash : n(c.score))),
            row(t("oversight.compare.licence"), (c) =>
              [
                td(`oversight.licence.status.${c.licence.status}`, c.licence.status),
                c.licence.validTo ? date(c.licence.validTo) : "",
              ]
                .filter(Boolean)
                .join(" "),
            ),
            row(t("oversight.compare.staff"), (c) =>
              c.staff
                ? `${n(c.staff.verified)} / ${n(c.staff.of)} (${privacy.rate(c.staff.rate)})`
                : dash,
            ),
            row(t("oversight.compare.ratio"), (c) =>
              c.safety.ratio
                ? privacy.rate(c.safety.ratio.rate)
                : t("oversight.compare.notReported"),
            ),
            row(t("oversight.compare.signedOff"), (c) => privacy.rate(c.safety.signedOff)),
            row(t("oversight.export.col.openFindings"), (c) => n(c.findings.openTotal)),
            row(t("oversight.export.col.overdue"), (c) => n(c.findings.correctiveOverdue)),
            row(t("oversight.compare.last"), (c) =>
              c.lastInspection ? date(c.lastInspection.date) : t("oversight.compare.never"),
            ),
          ],
        };
      }
    : null;
  const picker = (
    <div className="max-w-sm min-w-60">
      <AcademyPicker
        description={
          ids.length >= COMPARE_MAX
            ? t("oversight.compare.full", { max: COMPARE_MAX })
            : t("oversight.compare.addUpTo", { max: COMPARE_MAX })
        }
        exclude={ids}
        isDisabled={ids.length >= COMPARE_MAX}
        label={t("oversight.compare.add")}
        value={null}
        onChange={(id) => id && setIds([...ids, id])}
      />
    </div>
  );

  return (
    <PageShell variant="list">
      <SubPageHeader fallback="/academies" title={t("oversight.compare.title")} />
      <PageHeader
        actions={
          ids.length ? (
            <ExportMenu
              build={exportCompare}
              filters={{ academyIds: ids }}
              session={session}
              surface="compare"
            />
          ) : null
        }
        description={
          compare.data ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                {t("oversight.compare.subtitle", {
                  count: n(compare.data.columns.length),
                  max: n(COMPARE_MAX),
                  version: compare.data.pack.version,
                })}
              </span>
              <AsOfLine at={compare.data.workedOutAt} />
            </span>
          ) : undefined
        }
        title={t("oversight.compare.title")}
      />
      {picker}
      {ids.length === 0 ? (
        <EmptyState
          title={t("oversight.compare.empty.title")}
          why={t("oversight.compare.empty.body", { more: COMPARE_MAX - 1 })}
        />
      ) : (
        <QueryState query={compare} rows={8}>
          {(view) => (
            <Comparison remove={(id) => setIds(ids.filter((x) => x !== id))} view={view} />
          )}
        </QueryState>
      )}
    </PageShell>
  );
}
