import type {
  OversightSession,
  ReportDocument,
  ReportRow,
  ReportSection,
} from "@academorix/oversight-api";
import { Chip } from "@heroui/react";
import type { ReactNode } from "react";

import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { OrgTile, PersonAvatar } from "@/components/kit/kit";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { useReportCell, useReportLabel } from "@/components/report-cells/report-cells";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useReportWords } from "@/components/report-words/report-words";

/*
 * One report drawn from its data (design canvas, board CcReports, in the style of the minister's
 * two pages, CcMinisterReportP1 and P2): the authority's head, the headline figures, one table
 * per section, the notes the numbers need, who it was worked out for and the footer that says no
 * child is named. On screen in the theme and on paper in light (`print-only` copy in the screen).
 * Every figure about children is printed as the server sent it.
 */

type ReportLabel = ReturnType<typeof useReportLabel>;
type ReportCell = ReturnType<typeof useReportCell>;

/** The numbers a label's sentence holds, written with the authority's digits. */
const formatted = (
  values: Readonly<Record<string, number>> | undefined,
  n: (v: number) => string,
) => Object.fromEntries(Object.entries(values ?? {}).map(([k, v]) => [k, n(v)]));

/** One section's columns. Module-level: its cells are not components defined during render. */
function reportColumns(
  section: ReportSection,
  label: ReportLabel,
  cell: ReportCell,
): SummaryColumn<ReportRow>[] {
  return section.columns.map((c, i): SummaryColumn<ReportRow> => ({
    id: c.id,
    header: label(c.labelKey),
    align: i === 0 ? "start" : "end",
    cell: (r) => {
      const content = cell(r.cells[i]!);
      return r.total ? <span className="font-semibold">{content}</span> : content;
    },
  }));
}

function Section({ section }: { section: ReportSection }) {
  const { n } = useFmt();
  const label = useReportLabel();
  const cell = useReportCell();
  const columns = reportColumns(section, label, cell);
  const note = section.noteKey ? label(section.noteKey, formatted(section.noteParams, n)) : "";
  return (
    <section className="space-y-2.5">
      <h2 className="text-base font-semibold">{label(section.titleKey)}</h2>
      <SummaryTable
        caption={label(section.titleKey)}
        columns={columns}
        getRowId={(r) => `${section.id}-${r.id}`}
        minWidth={Math.max(420, columns.length * 104)}
        rows={section.rows}
      />
      {note ? <p className="text-xs text-muted">{note}</p> : null}
    </section>
  );
}

function Sheet({
  doc,
  session,
  children,
}: {
  doc: ReportDocument;
  session: OversightSession;
  children: ReactNode;
}) {
  const { t, text } = useI18n();
  const { n, date, time } = useFmt();
  const words = useReportWords();
  return (
    <article className="report-sheet mx-auto flex w-full max-w-[60rem] flex-col gap-6 rounded-surface bg-surface p-5 shadow-surface sm:p-10">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b-2 border-foreground pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <OrgTile initials={session.authority.brand.markInitials} tone="brand" />
          <div className="min-w-0">
            <p className="font-semibold">{text(session.authority.name)}</p>
            {doc.footer.sampleData ? (
              <p className="text-xs text-muted">{t("oversight.minister.sampleAuthority")}</p>
            ) : null}
            <h2 className="type-page-title mt-1 text-2xl">{words.title(doc.titleKey)}</h2>
          </div>
        </div>
        <div className="space-y-1 text-end text-xs text-muted">
          {doc.footer.sampleData ? (
            <Chip color="warning" size="sm" variant="soft">
              <Chip.Label>{t("oversight.minister.sample")}</Chip.Label>
            </Chip>
          ) : null}
          <p>
            {t("oversight.minister.period", {
              from: date(doc.period.from),
              to: date(doc.period.to),
            })}
          </p>
          <p>
            {t("oversight.minister.issued", {
              date: date(doc.issuedOn),
              time: time(doc.workedOutAt),
            })}
          </p>
        </div>
      </header>
      {children}
      <footer className="mt-auto flex flex-wrap justify-between gap-x-6 gap-y-1 border-t border-separator pt-3 text-xs text-muted">
        <span>{t("oversight.minister.foot", { floor: n(doc.footer.floor) })}</span>
        <span>{t("oversight.minister.page", { page: n(1), pages: n(1) })}</span>
      </footer>
    </article>
  );
}

export function ReportSheet({
  doc,
  session,
  aside,
}: {
  doc: ReportDocument;
  session: OversightSession;
  /** What sits between the figures and the tables on screen only (a notice); never printed. */
  aside?: ReactNode;
}) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const label = useReportLabel();
  const cell = useReportCell();
  return (
    <Sheet doc={doc} session={session}>
      <KpiTiles label={t("oversight.reportView.figures")}>
        {doc.figures.map((f) => (
          <KpiTile
            key={f.id}
            hint={f.hintKey ? label(f.hintKey, formatted(f.hintParams, n)) : undefined}
            label={label(f.labelKey)}
            value={cell(f.value)}
          />
        ))}
      </KpiTiles>
      {aside}
      {doc.sections.map((s) => (
        <Section key={s.id} section={s} />
      ))}
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <PersonAvatar person={doc.preparedBy} size="sm" />
        {t("oversight.reportView.workedOutFor", { name: text(doc.preparedBy.name) })}
      </p>
    </Sheet>
  );
}
