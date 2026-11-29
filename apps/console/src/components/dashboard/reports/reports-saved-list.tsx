import type { SavedReportView } from "@academorix/api";
import { useRemoveSavedReport, useSavedReports } from "@academorix/api/react";
import { isReportKey, reportDefinition } from "@academorix/domain";
import { Lock, Persons } from "@gravity-ui/icons";
import { useState } from "react";
import { useNavigate } from "react-router";

import { notify } from "@/components/platform/notify";
import { StatusChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

import { ResourceTable, useResource, type ResourceColumn, type RowAction } from "../crud";
import { formatDate } from "../format";
import { useReportsCan, useReportText } from "./kit";
import { removalBody, savedDay, savedHref } from "./reports-saved-model";
import { ReportSaveSheet } from "./report-save-sheet";

/*
 * Saved reports (R1-76): the caller's own and the ones shared with them, as a list. A row opens the
 * report with its saved filters. Rename (the owner's) reopens the save drawer; Schedule needs the
 * server's schedule permission; Remove goes through a confirmation that names what goes with it:
 * the report's schedules stop emailing and the people it is shared with lose it. Who may remove is
 * the server's call (`removeSavedReport`); the list only offers it on the caller's own.
 */

type Translate = ReturnType<typeof useT>;

/** What a removal takes with it, in words. */
function removalSentence(t: Translate, s: SavedReportView): string {
  switch (removalBody(s)) {
    case "both":
      return t("console.ops.reports.saved.removeBody.both", { count: s.schedules });
    case "schedules":
      return t("console.ops.reports.saved.removeBody.schedules", { count: s.schedules });
    case "shared":
      return t("console.ops.reports.saved.removeBody.shared");
    case "plain":
      return t("console.ops.reports.saved.removeBody.plain");
  }
}

export function SharingChip({ shared }: { shared: boolean }) {
  const t = useT();
  return shared ? (
    <StatusChip icon={Persons} label={t("console.ops.reports.home.shared")} tone="default" />
  ) : (
    <StatusChip icon={Lock} label={t("console.ops.reports.home.onlyYou")} tone="default" />
  );
}

export function ReportsSavedList() {
  const t = useT();
  const text = useReportText();
  const navigate = useNavigate();
  const can = useReportsCan();
  const q = useSavedReports();
  const remove = useRemoveSavedReport();
  const [target, setTarget] = useState<SavedReportView | null>(null);
  const [renaming, setRenaming] = useState(false);

  const saved = useResource<SavedReportView>({
    noun: t("console.ops.reports.saved.noun"),
    plural: t("console.ops.reports.home.savedReports"),
    list: q,
  });

  const reportTitle = (key: string): string => {
    const def = isReportKey(key) ? reportDefinition(key) : null;
    return text.title(key, def?.title ?? key);
  };

  const columns: readonly ResourceColumn<SavedReportView>[] = [
    {
      id: "name",
      header: t("console.ops.reports.view.name"),
      isPrimary: true,
      sortable: true,
      value: (s) => s.name,
      cell: (s) => <span className="font-medium">{s.name}</span>,
    },
    {
      id: "report",
      header: t("console.ops.reports.saved.report"),
      sortable: true,
      card: "subtitle",
      value: (s) => reportTitle(s.key),
      cell: (s) => reportTitle(s.key),
    },
    {
      id: "owner",
      header: t("console.ops.reports.saved.owner"),
      sortable: true,
      card: "field",
      value: (s) => (s.mine ? t("console.ops.reports.home.yours") : s.ownerName),
      cell: (s) => (s.mine ? t("console.ops.reports.home.yours") : s.ownerName),
    },
    {
      id: "sharing",
      header: t("console.ops.reports.saved.sharing"),
      sortable: true,
      card: "status",
      value: (s) => (s.shared ? 1 : 0),
      cell: (s) => <SharingChip shared={s.shared} />,
    },
    {
      id: "schedules",
      header: t("console.ops.reports.saved.schedules"),
      align: "end",
      sortable: true,
      card: "field",
      value: (s) => s.schedules,
      cell: (s) => <span className="type-data tabular-nums">{s.schedules}</span>,
    },
    {
      id: "saved",
      header: t("console.ops.reports.saved.savedOn"),
      align: "end",
      sortable: true,
      card: "field",
      value: (s) => s.createdAt,
      cell: (s) => <time dateTime={s.createdAt}>{formatDate(savedDay(s))}</time>,
    },
  ];

  const rowActions: readonly RowAction<SavedReportView>[] = [
    {
      id: "schedule",
      label: t("console.ops.reports.view.schedule"),
      isAvailable: () => can.schedule,
      onAction: (s) => void navigate(`/reports/schedules/new?saved=${s.id}`),
    },
    {
      id: "rename",
      label: t("console.ops.reports.saved.rename"),
      isAvailable: (s) => s.mine,
      onAction: (s) => {
        setTarget(s);
        setRenaming(true);
      },
    },
    {
      id: "remove",
      label: t("console.ops.reports.home.remove"),
      tone: "danger",
      isAvailable: (s) => s.mine,
      confirm: (s) => ({
        title: t("console.ops.reports.saved.removeTitle", { name: s.name }),
        body: removalSentence(t, s),
        confirmLabel: t("console.ops.reports.home.remove"),
        tone: "danger",
      }),
      onAction: async (s) => {
        try {
          await remove.mutateAsync({ id: s.id });
          notify.success(t("console.ops.reports.home.removed"));
        } catch (e) {
          notify.apiError(e);
        }
      },
    },
  ];

  return (
    <>
      <ResourceTable
        ariaLabel={t("console.ops.reports.home.savedReports")}
        columns={columns}
        csvFilename="saved-reports"
        empty={{
          title: t("console.ops.reports.home.noSaved"),
          description: t("console.ops.reports.home.noSavedHint"),
        }}
        getRowId={(s) => s.id}
        initialSort={{ column: "saved", direction: "descending" }}
        resource={saved}
        rowActions={rowActions}
        onView={(s) => void navigate(savedHref(s))}
      />
      {target ? (
        <ReportSaveSheet
          existing={target}
          filters={target.filters}
          groupBy={target.groupBy}
          isOpen={renaming}
          reportKey={target.key}
          onOpenChange={setRenaming}
        />
      ) : null}
    </>
  );
}
