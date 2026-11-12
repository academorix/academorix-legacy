import { useImportOpeningBalances } from "@academorix/api/react";
import {
  formatMoney,
  MAX_OPENING_BALANCE_ROWS,
  OPENING_BALANCE_COLUMNS,
  REQUIRED_OPENING_BALANCE_COLUMNS,
} from "@academorix/domain";
import { useMemo } from "react";

import { ImportDrawer, type ImportCheck } from "@/components/platform/import-drawer";
import { useT } from "@/lib/i18n";

/*
 * /finance/invoices/import (row 2.29) — opening balances from another system through the
 * shared ImportDrawer. Validate is the server dry run; Confirm posts every valid row in one
 * transaction: a positive amount is an unpaid opening invoice, a negative one wallet credit.
 * Athletes are matched by the ID from the athletes export (ATH-000123).
 */

const TEMPLATE = [
  OPENING_BALANCE_COLUMNS.join(","),
  "ATH-000012,250,2026-11-30,Term 1 fees",
  "ATH-000013,-75.50,,Prepaid kit",
].join("\r\n");

export function ImportOpeningBalancesRoute() {
  const t = useT();
  const { mutateAsync } = useImportOpeningBalances();

  const fields = useMemo(
    () =>
      OPENING_BALANCE_COLUMNS.map((key) => ({
        key,
        label: t(`console.finance.openingBalances.field.${key}`),
        required: REQUIRED_OPENING_BALANCE_COLUMNS.includes(key),
      })),
    [t],
  );

  return (
    <ImportDrawer
      check={async (csv): Promise<ImportCheck> => {
        const r = await mutateAsync({ csv, dryRun: true });
        return {
          total: r.total,
          valid: r.valid,
          invalid: r.invalid,
          fileErrors: r.fileErrors,
          ignoredColumns: r.ignoredColumns,
          rows: r.rows.map((row) => ({
            line: row.line,
            label: row.athleteName ?? row.raw.athlete ?? "",
            detail: row.amount
              ? row.kind === "credit"
                ? t("console.finance.openingBalances.credit", {
                    amount: formatMoney({ ...row.amount, amountMinor: -row.amount.amountMinor }),
                  })
                : t("console.finance.openingBalances.invoice", {
                    amount: formatMoney(row.amount),
                    date: row.dueOn ?? "",
                  })
              : undefined,
            errors: row.errors,
            warnings: [],
          })),
        };
      }}
      commit={async (csv, idempotencyKey) => {
        const r = await mutateAsync({ csv, dryRun: false, idempotencyKey });
        return {
          created: r.invoices + r.credits,
          skipped: r.invalid,
          jobId: r.jobId,
          queued: r.queued,
        };
      }}
      copy={{
        willCreate: (count) => t("console.finance.openingBalances.willCreate", { count }),
        willSkip: (count) => t("console.finance.openingBalances.willSkip", { count }),
        imported: (count) => t("console.finance.openingBalances.imported", { count }),
        skipped: (count) => t("console.finance.openingBalances.skipped", { count }),
        confirmNote: t("console.finance.openingBalances.confirmNote"),
      }}
      description={t("console.finance.openingBalances.description")}
      fields={fields}
      maxRows={MAX_OPENING_BALANCE_ROWS}
      template={{ filename: "opening-balances-template", csv: TEMPLATE }}
      title={t("console.finance.openingBalances.title")}
    />
  );
}
