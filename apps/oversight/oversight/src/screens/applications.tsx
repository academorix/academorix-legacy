import type {
  ApplicationRow,
  ApplicationStatus,
  OversightSession,
} from "@academorix/oversight-api";
import { Plus } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";

import { ApplicationStatusChip } from "@/components/application-kit/application-kit";
import { Ltr } from "@/components/case-kit/case-kit";
import { ALL, Filters, type ResourceFilter } from "@/components/kit-console/filters";
import { PageShell } from "@/components/kit-console/page-header";
import {
  ResourceTable,
  type ResourceColumn,
  type RowAction,
} from "@/components/kit-console/resource-table";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { StartRegistrationSheet } from "@/components/start-registration-sheet/start-registration-sheet";
import { APPLICATION_STATUSES } from "@/functions/applications.function";
import { useRouteSheet } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";

/*
 * Applications (board CcRegister, "Start a registration"): the academies that have asked for a licence and
 * where each stands, newest first. The list is read a cursor page at a time and narrowed by the server (a word
 * of the name or the reference, a status). An approved application is a register entry: it is counted and
 * listed with every other academy, and its row says so. Opening one shows its timeline and what may be done.
 */

const TABLE = "applications";
const rowId = (r: ApplicationRow) => r.id;

/*
 * The table cells that draw markup are components of their own, defined once here (a component defined
 * inside a screen is a new component on every render). Each cell reads its words and names where it is drawn.
 */

function ApplicationCell({ row }: { row: ApplicationRow }) {
  return (
    <span className="block min-w-0">
      <span className="block font-medium wrap-break-word">{row.academyName}</span>
      <span className="block text-xs text-muted">
        <Ltr>{row.reference}</Ltr>
      </span>
    </span>
  );
}
const applicationOf = (r: ApplicationRow) => <ApplicationCell row={r} />;

function ApplicationStatusCell({ row }: { row: ApplicationRow }) {
  const { t } = useI18n();
  return (
    <span className="flex flex-col items-start gap-1">
      <ApplicationStatusChip status={row.status} />
      {row.status === "approved" ? (
        <span className="text-xs text-muted">{t("oversight.applications.onRegister")}</span>
      ) : null}
    </span>
  );
}
const applicationStatusOf = (r: ApplicationRow) => <ApplicationStatusCell row={r} />;

function AreaCell({ row }: { row: ApplicationRow }) {
  const names = useNames();
  return (
    <span className="block">
      {names.area(row.areaId)}
      <span className="block text-xs text-muted">{names.office(row.officeId)}</span>
    </span>
  );
}
const areaOf = (r: ApplicationRow) => <AreaCell row={r} />;

export function ApplicationsScreen({ session }: { session: OversightSession }) {
  const { t, td } = useI18n();
  const { n, date } = useFmt();
  const navigate = useNavigate();
  const routeSheet = useRouteSheet();
  const [status, setStatus] = useState<string>(ALL);
  // Typing searches after a short pause; what is typed stays in this component, never in the address.
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const searched = typed.trim();
    if (searched === q) return;
    const timer = setTimeout(() => setQ(searched), 250);
    return () => clearTimeout(timer);
  }, [typed, q]);

  const { resource, paging, first } = useCursorList(
    "academies",
    "listApplications",
    {
      ...(q ? { q } : {}),
      ...(status !== ALL ? { status: status as ApplicationStatus } : {}),
    },
    { tableId: TABLE, getId: rowId },
  );

  const filters: ResourceFilter[] = [
    {
      id: "status",
      label: t("oversight.applications.filter.status"),
      allLabel: t("oversight.applications.filter.all"),
      options: APPLICATION_STATUSES.map((s) => ({
        id: s,
        label: t(`oversight.applications.status.${s}`),
      })),
      value: status,
      onChange: setStatus,
    },
  ];

  const columns: ResourceColumn<ApplicationRow>[] = [
    {
      id: "academy",
      header: t("oversight.applications.col.academy"),
      isPrimary: true,
      cell: applicationOf,
    },
    {
      id: "status",
      header: t("oversight.applications.col.status"),
      cell: applicationStatusOf,
    },
    {
      id: "area",
      header: t("oversight.applications.col.area"),
      cell: areaOf,
    },
    {
      id: "sports",
      header: t("oversight.applications.col.sports"),
      cell: (r) => r.sports.map((s) => td(`oversight.sport.${s}`, s)).join(", "),
    },
    {
      id: "received",
      header: t("oversight.applications.col.received"),
      cell: (r) => date(r.receivedAt),
    },
  ];

  const rowActions: RowAction<ApplicationRow>[] = [
    {
      id: "open",
      label: t("oversight.applications.open"),
      onAction: (r) => void navigate(`/academies/applications/${encodeURIComponent(r.id)}`),
    },
  ];

  return (
    <PageShell variant="list">
      <SubPageHeader
        actions={
          session.can.planLicences ? (
            <Button
              size="sm"
              variant="primary"
              onPress={() => routeSheet.open("start-registration")}
            >
              <Plus aria-hidden className="size-4" />
              {t("oversight.registration.action")}
            </Button>
          ) : null
        }
        fallback="/academies"
        title={t("oversight.applications.title")}
      />
      <p className="max-w-3xl text-sm text-muted">{t("oversight.applications.subtitle")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Filters
          filters={filters}
          onClearAll={() => {
            setStatus(ALL);
            setTyped("");
          }}
        />
      </div>
      <ResourceTable
        ariaLabel={t("oversight.applications.title")}
        columns={columns}
        empty={{
          title: t("oversight.applications.empty.title"),
          description: t("oversight.applications.empty.body"),
        }}
        getRowId={rowId}
        minWidth={860}
        paging={paging}
        resource={resource}
        rowActions={rowActions}
        rowTitle={(r) => r.academyName}
        search={{
          value: typed,
          onChange: setTyped,
          label: t("oversight.applications.search"),
        }}
        summary={
          first
            ? t("oversight.applications.listed", { shown: n(paging.loaded), total: n(first.total) })
            : undefined
        }
        tableId={TABLE}
        onClearAll={() => {
          setStatus(ALL);
          setTyped("");
        }}
        onRowAction={(r) => void navigate(`/academies/applications/${encodeURIComponent(r.id)}`)}
      />
      {routeSheet.sheet?.name === "start-registration" && session.can.planLicences ? (
        <StartRegistrationSheet onClose={routeSheet.close} />
      ) : null}
    </PageShell>
  );
}
