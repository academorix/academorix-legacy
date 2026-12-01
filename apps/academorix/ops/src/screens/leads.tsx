import type { OperatorLead } from "@academorix/api";
import { useOperatorLeads } from "@academorix/api/react";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Card } from "@heroui/react";
import { useId, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { matchesAcademy } from "@/functions/filter.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  LEADS_VIEWS,
  PIPELINE_STAGES as STAGES,
  parseLeadsView,
  pipelineColumns,
  type LeadsView,
} from "@/functions/pipeline.function";
import { LEADS_SECTIONS, parseLeadsSection, type LeadsSection } from "@/functions/sales-leads";
import { Choice, LoadError, Loading } from "@/components/ui";

import { SalesLeads } from "./sales-leads";

const VIEW_KEY = "academorix.ops.leads.view";
const SECTION_KEY = "academorix.ops.leads.section";

/** The viewer's last section (per browser; the sales board when storage is unavailable). */
function readSection(): LeadsSection {
  try {
    return parseLeadsSection(globalThis.localStorage?.getItem(SECTION_KEY));
  } catch {
    return "sales";
  }
}

function saveSection(section: LeadsSection) {
  try {
    globalThis.localStorage?.setItem(SECTION_KEY, section);
  } catch {
    /* storage blocked: the choice lasts for this visit only */
  }
}

/*
 * Leads and invitations (`/leads`, boards `OpsLeads` and `OpsPipeline`): two sections. Sales leads
 * (ACA-2636, `sales-leads.tsx`): schools and clubs before an academy exists, on the five-stage board
 * with the send-invitation drawer. Trying Academorix: academies that signed up and do not pay yet.
 */
export function LeadsScreen() {
  const { t } = useI18n();
  const [section, setSection] = useState<LeadsSection>(readSection);
  const choice = (
    <Choice<LeadsSection>
      label={t("ops.leads.section")}
      options={LEADS_SECTIONS.map((s) => ({ id: s, label: t(`ops.leads.section.${s}`) }))}
      value={section}
      onChange={(next) => {
        setSection(next);
        saveSection(next);
      }}
    />
  );
  return section === "sales" ? <SalesLeads section={choice} /> : <TrialLeads section={choice} />;
}

/** The viewer's last view (a per-browser convenience; the list when storage is unavailable). */
function readView(): LeadsView {
  try {
    return parseLeadsView(globalThis.localStorage?.getItem(VIEW_KEY));
  } catch {
    return "list";
  }
}

function saveView(view: LeadsView) {
  try {
    globalThis.localStorage?.setItem(VIEW_KEY, view);
  } catch {
    /* storage blocked: the choice lasts for this visit only */
  }
}

type Format = ReturnType<typeof useI18n>;

/** The leads grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function leadColumns({ t, format }: Pick<Format, "t" | "format">): DataGridColumn<OperatorLead>[] {
  const count = (n: number | null) => (n === null ? "—" : format.number(n));

  return [
    {
      id: "name",
      header: t("ops.tenants.col.name"),
      isRowHeader: true,
      cell: (l) => (
        <Link className="font-medium text-link hover:underline" to={`/tenants/${l.tenantId}`}>
          {l.name}
        </Link>
      ),
    },
    { id: "stage", header: t("ops.leads.col.stage"), cell: (l) => t(`ops.leads.stage.${l.stage}`) },
    { id: "created", header: t("ops.tenants.col.created"), cell: (l) => format.date(l.createdAt) },
    {
      id: "trialEnds",
      header: t("ops.subs.col.trialEnds"),
      cell: (l) => (l.trialEndsAt ? format.date(l.trialEndsAt) : "—"),
    },
    { id: "country", header: t("ops.tenants.col.country"), cell: (l) => l.country ?? "—" },
    {
      id: "athletes",
      header: t("ops.tenants.col.athletes"),
      align: "end",
      cellClassName: "tabular-nums",
      cell: (l) => count(l.athletes),
    },
    {
      id: "staff",
      header: t("ops.tenants.col.staffLogins"),
      align: "end",
      cellClassName: "tabular-nums",
      cell: (l) => count(l.staffLogins),
    },
  ];
}

/*
 * Trying Academorix (feedback #62; the Leads page's second section since ACA-2636): academies
 * that signed up and are not paying yet, by stage — sign-up not finished, trial without athletes,
 * trial in use, trial ended. Counts and academy names only. A website demo request reaches the
 * team inbox; an operator adds it on the Sales leads section (source "Website demo request").
 *
 * The pipeline board (R1-32b, `OpsPipeline`) is the same rows as one column per stage, in funnel
 * order, the lead that needs a call first at the top (`lib/pipeline.ts`). The stage is the server's,
 * so cards are not dragged; a card opens the academy.
 */
function TrialLeads({ section }: { section: ReactNode }) {
  const { t, format } = useI18n();
  const q = useOperatorLeads();
  const [search, setSearch] = useState("");
  const [view, setView] = useState<LeadsView>(readView);
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const leads = q.data;
  const shown = leads.filter((l) => matchesAcademy(search, l));

  const columns = leadColumns({ t, format });

  return (
    <ListScreen
      beforeToolbar={
        <div className="flex flex-wrap items-end gap-4">
          {section}
          <Choice<LeadsView>
            label={t("ops.leads.view")}
            options={LEADS_VIEWS.map((v) => ({ id: v, label: t(`ops.leads.view.${v}`) }))}
            value={view}
            onChange={(next) => {
              setView(next);
              saveView(next);
            }}
          />
        </div>
      }
      description={t("ops.leads.note")}
      emptyText={t("ops.leads.empty")}
      isEmpty={shown.length === 0}
      kpis={
        <KpiTiles>
          {STAGES.map((s) => (
            <KpiTile
              key={s}
              label={t(`ops.leads.stage.${s}`)}
              value={format.number(leads.filter((l) => l.stage === s).length)}
            />
          ))}
        </KpiTiles>
      }
      query={q}
      search={{ label: t("ops.tenants.search"), value: search, onChange: setSearch }}
      title={t("ops.leads.trials.title")}
    >
      {view === "board" ? (
        <PipelineBoard leads={shown} />
      ) : (
        <OpsGrid<OperatorLead>
          aria-label={t("ops.leads.title")}
          columns={columns}
          contentClassName="min-w-[820px]"
          data={shown}
          getRowId={(l) => l.tenantId}
        />
      )}
    </ListScreen>
  );
}

/**
 * One column per stage. Four across on a wide screen; below that the columns scroll sideways inside
 * the board (snapping per column), never the page.
 */
function PipelineBoard({ leads }: { leads: readonly OperatorLead[] }) {
  const { t } = useI18n();
  return (
    <div
      aria-label={t("ops.leads.board.label")}
      className="-mx-4 overflow-x-auto px-4 pb-2 xl:mx-0 xl:overflow-visible xl:px-0"
      role="region"
    >
      <div className="grid snap-x snap-mandatory auto-cols-[minmax(16rem,85%)] grid-flow-col gap-4 sm:auto-cols-[minmax(16rem,1fr)] xl:grid-flow-row xl:grid-cols-4">
        {pipelineColumns(leads).map((col) => (
          <PipelineColumn key={col.stage} leads={col.leads} stage={col.stage} />
        ))}
      </div>
    </div>
  );
}

function PipelineColumn({
  stage,
  leads,
}: {
  stage: (typeof STAGES)[number];
  leads: readonly OperatorLead[];
}) {
  const { t, format } = useI18n();
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 snap-start flex-col gap-3 rounded-surface bg-surface-secondary p-3"
    >
      <header className="flex items-center justify-between gap-2 px-1">
        <h2 className="font-heading text-sm font-semibold" id={headingId}>
          {t(`ops.leads.stage.${stage}`)}
        </h2>
        <span className="rounded-full bg-surface px-2 text-xs tabular-nums text-muted">
          {format.number(leads.length)}
        </span>
      </header>
      {leads.length === 0 ? (
        <p className="px-1 py-4 text-center text-sm text-muted">{t("ops.leads.board.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {leads.map((l) => (
            <li key={l.tenantId}>
              <PipelineCard lead={l} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PipelineCard({ lead }: { lead: OperatorLead }) {
  const { t, format } = useI18n();
  const count = (n: number | null) => (n === null ? "—" : format.number(n));
  return (
    <Card className="gap-2 p-3">
      <Link
        className="font-medium text-link hover:underline focus-visible:underline"
        dir="auto"
        to={`/tenants/${lead.tenantId}`}
      >
        {lead.name}
      </Link>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted">{t("ops.tenants.col.created")}</dt>
        <dd className="text-end">{format.date(lead.createdAt)}</dd>
        {lead.trialEndsAt ? (
          <>
            <dt className="text-muted">{t("ops.subs.col.trialEnds")}</dt>
            <dd className="text-end">{format.date(lead.trialEndsAt)}</dd>
          </>
        ) : null}
        {lead.country ? (
          <>
            <dt className="text-muted">{t("ops.tenants.col.country")}</dt>
            <dd className="text-end">{lead.country}</dd>
          </>
        ) : null}
        <dt className="text-muted">{t("ops.tenants.col.athletes")}</dt>
        <dd className="text-end tabular-nums">{count(lead.athletes)}</dd>
        <dt className="text-muted">{t("ops.tenants.col.staffLogins")}</dt>
        <dd className="text-end tabular-nums">{count(lead.staffLogins)}</dd>
      </dl>
    </Card>
  );
}
