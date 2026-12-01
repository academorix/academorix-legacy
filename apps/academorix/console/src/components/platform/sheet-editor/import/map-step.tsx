import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { SelectField } from "@/components/dashboard/pickers";
import { useT } from "@/components/i18n/i18n";

import {
  autoMap,
  isAutoMapping,
  type ImportField,
  type ImportMapping,
  type MatchSummary,
} from "#components/platform/import-csv";
import { NO_COLUMN, withColumn } from "#components/platform/import-drawer-model";
import { SummaryTable } from "#components/platform/summary-table";

/*
 * The Map step of an import: every field of the importer against a column of the person's file,
 * as a Field / Column table whose Column cells are selects. The sentences above it say what the
 * automatic match found.
 */

export function MapStep({
  fields,
  headers,
  mapping,
  summary,
  missing,
  showErrors,
  columnName,
  onMapping,
}: {
  fields: readonly ImportField[];
  headers: readonly string[];
  mapping: ImportMapping;
  summary: MatchSummary;
  missing: readonly ImportField[];
  /** Show what is still unmatched (after the person pressed Next). */
  showErrors: boolean;
  columnName(index: number): string;
  onMapping(mapping: ImportMapping): void;
}) {
  const t = useT();
  const options = [
    { id: NO_COLUMN, label: t("console.import.skipColumn") },
    ...headers.map((h, i) => ({
      id: String(i),
      label: h || t("console.import.columnN", { n: i + 1 }),
    })),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="type-small text-muted">{t("console.import.mapHint")}</p>
        <Button
          isDisabled={isAutoMapping(headers, fields, mapping)}
          size="sm"
          variant="secondary"
          onPress={() => onMapping(autoMap(headers, fields))}
        >
          {t("console.import.resetMapping")}
        </Button>
      </div>
      <ul className="type-small space-y-1" aria-label={t("console.import.matchSummary")}>
        {summary.auto.length ? (
          <li className="flex items-start gap-1 text-success">
            <CircleCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {t("console.import.autoMatched", {
              fields: summary.auto.map((f) => f.label).join(", "),
            })}
          </li>
        ) : null}
        {summary.manual.length ? (
          <li className="text-muted">
            {t("console.import.changedByYou", {
              fields: summary.manual.map((f) => f.label).join(", "),
            })}
          </li>
        ) : null}
        {summary.unmatched.length ? (
          <li className="flex items-start gap-1 text-warning-text">
            <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {t("console.import.notMatched", {
              fields: summary.unmatched.map((f) => f.label).join(", "),
            })}
          </li>
        ) : null}
        {summary.unusedColumns.length ? (
          <li className="text-muted">
            {t("console.import.unusedColumns", {
              columns: summary.unusedColumns.map(columnName).join(", "),
            })}
          </li>
        ) : null}
      </ul>
      <SummaryTable
        caption={t("console.import.mapTable")}
        columns={[
          {
            id: "field",
            header: t("console.import.mapField"),
            cell: (f) => (
              <span className="font-medium">
                {f.label}
                {f.required ? (
                  <span className="type-small ms-2 font-normal text-muted">
                    {t("console.import.required")}
                  </span>
                ) : null}
              </span>
            ),
          },
          {
            id: "column",
            header: t("console.import.mapColumn"),
            cell: (f) => {
              const unmapped = (mapping[f.key] ?? -1) < 0;
              return (
                <SelectField
                  hideLabel
                  errorMessage={
                    showErrors && f.required && unmapped
                      ? t("console.import.mapRequired")
                      : undefined
                  }
                  label={t("console.import.mapFieldLabel", { field: f.label })}
                  options={options}
                  value={unmapped ? NO_COLUMN : String(mapping[f.key])}
                  onChange={(v) => onMapping(withColumn(mapping, f.key, v ?? NO_COLUMN))}
                />
              );
            },
          },
        ]}
        getRowId={(f) => f.key}
        minWidth={420}
        rows={fields}
      />
      {showErrors && missing.length ? (
        <p className="type-small text-danger" role="alert">
          {t("console.import.missing", { fields: missing.map((f) => f.label).join(", ") })}
        </p>
      ) : null}
    </div>
  );
}
