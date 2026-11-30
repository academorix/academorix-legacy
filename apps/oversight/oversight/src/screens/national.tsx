import type {
  NationalDifference,
  NationalOffice,
  NationalView,
  OversightSession,
} from "@academorix/oversight-api";
import { useNational } from "@academorix/oversight-api/react";
import { CircleInfo, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { AuthorityMark } from "@/components/authority-mark/authority-mark";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { EntityLink } from "@/components/entity-link/entity-link";
import { ExportMenu } from "@/components/export-menu/export-menu";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { AsOfLine, BandsBar, Panel, QueryState } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { Widget } from "@/components/widget/widget";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";

/*
 * The national view (design canvas, boards CcNational and CcNationalAr): the authority above its
 * offices, for an official whose reach is the whole jurisdiction. Each office is a row of numbers
 * about academies; "Open" goes to that office's academy list, which is a separate step in that
 * office's own log. Nothing here is a figure about children.
 */

type Row =
  | NationalOffice
  | (NationalView["total"] & { officeId: "all"; areaIds: readonly string[] });

function useDifferenceText() {
  const { t, text } = useI18n();
  const { n, date } = useFmt();
  const names = useNames();
  return (d: NationalDifference) => {
    const office = names.office(d.officeId);
    switch (d.kind) {
      case "overdue_concentrated":
        return {
          title: t("oversight.national.diff.overdue_concentrated", {
            office,
            count: n(d.count),
            total: n(d.total),
          }),
          detail: d.oldest
            ? t("oversight.national.diff.overdue_concentrated.oldest", {
                date: date(d.oldest.due),
                academy: text(d.oldest.academy.name),
              })
            : "",
        };
      case "highest_median":
        return {
          title: t("oversight.national.diff.highest_median", { office, median: n(d.median) }),
          detail: t("oversight.national.diff.highest_median.detail", {
            scored: n(d.scored),
            academies: n(d.academies),
          }),
        };
      case "not_scored":
        return {
          title: t("oversight.national.diff.not_scored", { office, count: n(d.count) }),
          detail: t("oversight.national.diff.not_scored.detail"),
        };
    }
  };
}

function useColumns(authority: string): SummaryColumn<Row>[] {
  const { t, list } = { ...useI18n(), list: useFmt().list };
  const { n } = useFmt();
  const names = useNames();
  const navigate = useNavigate();
  return [
    {
      id: "unit",
      header: t("oversight.national.col.unit"),
      cell: (r) =>
        r.officeId === "all" ? (
          <span className="font-semibold">{t("oversight.national.all", { authority })}</span>
        ) : (
          <span className="block space-y-0.5">
            <EntityLink className="font-semibold" entity={{ kind: "office", id: r.officeId }}>
              {names.office(r.officeId)}
            </EntityLink>
            <span className="block text-xs font-normal text-muted">
              {list(r.areaIds.map((id) => names.area(id)))}
            </span>
          </span>
        ),
    },
    {
      id: "academies",
      header: t("oversight.national.col.academies"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{n(r.academies)}</span>,
    },
    {
      id: "median",
      header: t("oversight.national.col.median"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{n(r.median)}</span>,
    },
    {
      id: "bands",
      header: t("oversight.national.col.bands"),
      cell: (r) => (
        <div className="w-40" aria-label="">
          <BandsBar compact mix={r.bands} />
        </div>
      ),
    },
    {
      id: "late",
      header: t("oversight.national.col.late"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{n(r.lateReports)}</span>,
    },
    {
      id: "overdue",
      header: t("oversight.national.col.overdue"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{n(r.correctiveOverdue)}</span>,
    },
    {
      id: "cases",
      header: t("oversight.national.col.cases"),
      align: "end",
      cell: (r) => <span className="tabular-nums">{n(r.openCases)}</span>,
    },
    {
      id: "open",
      header: t("oversight.national.col.actions"),
      align: "end",
      cell: (r) =>
        r.officeId === "all" ? null : (
          <Button
            aria-label={t("oversight.national.openFor", { name: names.office(r.officeId) })}
            size="sm"
            variant="secondary"
            onPress={() => void navigate(`/academies?scope=${encodeURIComponent(r.officeId)}`)}
          >
            {t("oversight.national.open")}
          </Button>
        ),
    },
  ];
}

function Offices({ data, session }: { data: NationalView; session: OversightSession }) {
  const { t } = useI18n();
  const columns = useColumns(session.authority.shortName);
  const rows: Row[] = [...data.offices, { ...data.total, officeId: "all", areaIds: [] }];
  return (
    <Panel title={t("oversight.national.offices")}>
      <SummaryTable
        caption={t("oversight.national.offices")}
        columns={columns}
        getRowId={(r) => r.officeId}
        minWidth={880}
        rows={rows}
      />
    </Panel>
  );
}

function Organisation({ data, session }: { data: NationalView; session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { n, list } = useFmt();
  const names = useNames();
  const authority = session.authority.shortName;
  return (
    <Panel title={t("oversight.national.organised", { authority })}>
      <ul className="divide-y divide-separator">
        <li className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
          <span className="flex min-w-0 items-center gap-3">
            <AuthorityMark authority={session.authority} />
            <span className="min-w-0">
              <span className="block font-semibold">{text(session.authority.name)}</span>
              <span className="block text-xs text-muted">
                {t("oversight.national.authorityLine", {
                  names: list(data.organisation.leaders.map((o) => text(o.name))),
                })}
              </span>
            </span>
          </span>
          <StatusChip icon={CircleInfo} label={t("oversight.national.parent")} tone="default" />
        </li>
        {data.offices.map((o) => (
          <li key={o.officeId} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="min-w-0">
              <span className="block font-semibold">{names.office(o.officeId)}</span>
              <span className="block text-xs text-muted">
                {t("oversight.national.officeLine", { count: n(o.academies) })}
              </span>
            </span>
            <StatusChip icon={CircleInfo} label={t("oversight.national.unitTag")} tone="default" />
          </li>
        ))}
        {data.organisation.federations.map((f) => (
          <li
            key={f.name.en}
            className="flex flex-wrap items-center justify-between gap-3 py-3 last:pb-0"
          >
            <span className="min-w-0">
              <span className="block font-semibold">{text(f.name)}</span>
              <span className="block text-xs text-muted">
                {t("oversight.national.federationLine", {
                  sport: td(`oversight.sport.${f.sport}`, f.sport),
                })}
              </span>
            </span>
            <StatusChip
              icon={CircleInfo}
              label={t("oversight.national.federationTag")}
              tone="default"
            />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Differences({ data }: { data: NationalView }) {
  const { t } = useI18n();
  const words = useDifferenceText();
  return (
    <Panel title={t("oversight.national.differ")}>
      <ul className="divide-y divide-separator">
        {data.differences.map((d) => {
          const { title, detail } = words(d);
          return (
            <li
              key={`${d.kind}-${d.officeId}`}
              className="flex items-start gap-3 py-3 first:pt-0 last:pb-0"
            >
              <StatusChip
                icon={d.level === "warning" ? TriangleExclamation : CircleInfo}
                label={t(`oversight.level.${d.level}`)}
                tone={d.level === "warning" ? "warning" : "default"}
              />
              <span className="min-w-0 text-sm">
                <span className="block font-medium">{title}</span>
                {detail ? <span className="block text-xs text-muted">{detail}</span> : null}
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function NationalScreen({ session }: { session: OversightSession }) {
  const { t, band } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const navigate = useNavigate();
  const national = useNational();
  const exportNational = national.data
    ? () => {
        const d = national.data!;
        const line = (label: string, r: Omit<NationalOffice, "officeId" | "areaIds">) => [
          label,
          n(r.academies),
          n(r.scored),
          n(r.median),
          ...(["meets", "improving", "below", "provisional"] as const).map((b) => n(r.bands[b])),
          n(r.lateReports),
          n(r.correctiveOverdue),
          n(r.openCases),
        ];
        return {
          head: [
            t("oversight.national.col.unit"),
            t("oversight.national.col.academies"),
            t("oversight.export.col.scored"),
            t("oversight.national.col.median"),
            ...(["meets", "improving", "below", "provisional"] as const).map((b) => band(b)),
            t("oversight.national.col.late"),
            t("oversight.national.col.overdue"),
            t("oversight.national.col.cases"),
          ],
          rows: [
            ...d.offices.map((o) => line(names.office(o.officeId), o)),
            line(t("oversight.national.all", { authority: session.authority.shortName }), d.total),
          ],
        };
      }
    : null;
  const authority = session.authority.shortName;
  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <ExportMenu build={exportNational} session={session} surface="national" />
            {session.can.sections.includes("overview") ? (
              <Button size="sm" variant="secondary" onPress={() => void navigate("/overview")}>
                {t("oversight.national.compare")}
              </Button>
            ) : null}
          </div>
        }
        description={
          national.data ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                {t("oversight.national.subtitle", {
                  authority,
                  count: national.data.offices.length,
                  federations: national.data.organisation.federations.length,
                })}
              </span>
              <AsOfLine at={national.data.workedOutAt} />
            </span>
          ) : undefined
        }
        title={t("oversight.national.title")}
      />
      <QueryState query={national} rows={8}>
        {(data) => (
          <div className="space-y-4">
            <Notice kind="info" role="note" title={t("oversight.national.notice")} />
            <Widget>
              <Offices data={data} session={session} />
            </Widget>
            <div className="grid gap-4 xl:grid-cols-2">
              <Widget>
                <Organisation data={data} session={session} />
              </Widget>
              <Widget>
                <Differences data={data} />
              </Widget>
            </div>
          </div>
        )}
      </QueryState>
    </PageShell>
  );
}
