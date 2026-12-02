import type { SavedReportView, SaveReportInput } from "@academorix/api";
import { useSaveReport } from "@academorix/api/react";
import type { ReportFilters, ReportKey } from "@academorix/domain";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { Bound } from "../commerce/kit";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";

/*
 * Save a report's filters under a name (R1-76), or rename and re-share a saved one. A small side
 * drawer like the other one-field forms: a name, one switch for who else sees it, one primary.
 * With an `existing` saved report the primary updates it (name, sharing and the filters now on
 * screen); "Save as a new report" keeps it as it was and saves a copy. A new report starts private:
 * sharing is the person's explicit choice, and the switch says who it reaches.
 */

export interface ReportSaveSheetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  reportKey: ReportKey;
  filters: ReportFilters;
  groupBy?: string;
  /** The saved report being renamed or updated; absent = a new one. */
  existing?: Pick<SavedReportView, "id" | "name" | "shared"> | null;
  /** The primary's words ("Save", "Save and schedule"). */
  confirmLabel?: string;
  /** The saved report as the server returned it. */
  onSaved?: (saved: SavedReportView) => void;
}

export function ReportSaveSheet(props: ReportSaveSheetProps) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.ops.reports.view.saveReport")}
      isOpen={props.isOpen}
      size="sm"
      onOpenChange={props.onOpenChange}
    >
      {props.isOpen ? <SaveBody {...props} /> : null}
    </OverlaySheet>
  );
}

function SaveBody({
  onOpenChange,
  reportKey,
  filters,
  groupBy,
  existing,
  confirmLabel,
  onSaved,
}: ReportSaveSheetProps) {
  const t = useT();
  const save = useSaveReport();
  const [name, setName] = useState(existing?.name ?? "");
  const [shared, setShared] = useState(existing?.shared ?? false);
  const [tried, setTried] = useState(false);
  const missing = name.trim().length === 0;
  const formId = "report-save-form";

  const run = async (asNew: boolean) => {
    setTried(true);
    if (missing) return;
    try {
      const saved = await save.mutateAsync({
        id: asNew ? undefined : existing?.id,
        name: name.trim(),
        key: reportKey,
        filters,
        groupBy: groupBy as SaveReportInput["groupBy"],
        shared,
      });
      notify.success(t("console.ops.reports.view.saved"));
      onSaved?.(saved);
      onOpenChange(false);
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <ResourceDrawer
      primary={{
        label:
          confirmLabel ??
          (existing ? t("console.ops.reports.view.update") : t("console.ops.reports.view.save")),
        form: formId,
        isPending: save.isPending,
      }}
      secondary={
        existing
          ? [
              {
                label: t("console.ops.reports.view.saveAsNew"),
                onPress: () => void run(true),
                isDisabled: save.isPending,
              },
            ]
          : undefined
      }
      subtitle={t("console.ops.reports.view.saveHint")}
      title={
        existing
          ? t("console.ops.reports.view.updateReport")
          : t("console.ops.reports.view.saveReport")
      }
    >
      <OverlayForm
        className="space-y-4"
        id={formId}
        isDirty={
          !save.isPending &&
          (name !== (existing?.name ?? "") || shared !== (existing?.shared ?? false))
        }
        onSubmit={() => void run(false)}
      >
        <Bound
          error={tried && missing ? t("console.ops.reports.view.nameRequired") : undefined}
          field={{
            name: "name",
            label: t("console.ops.reports.view.name"),
            kind: "text",
            required: true,
            placeholder: t("console.ops.reports.view.namePlaceholder"),
          }}
          value={name}
          onChange={(v) => setName(typeof v === "string" ? v : "")}
        />
        <Bound
          field={{
            name: "shared",
            label: t("console.ops.reports.view.share"),
            description: t("console.ops.reports.view.shareHint"),
            kind: "switch",
          }}
          value={shared}
          onChange={(v) => setShared(Boolean(v))}
        />
      </OverlayForm>
    </ResourceDrawer>
  );
}
