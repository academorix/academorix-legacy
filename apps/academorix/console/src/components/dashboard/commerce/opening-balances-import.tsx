import { useImportOpeningBalances } from "@academorix/api/react";
import {
  formatMoney,
  MAX_OPENING_BALANCE_ROWS,
  OPENING_BALANCE_COLUMNS,
  REQUIRED_OPENING_BALANCE_COLUMNS,
} from "@academorix/domain";

import {
  ImportRoute,
  type ImportResult,
  type ImportSpec,
} from "@/components/platform/import-route";
import { checkHead } from "@/components/platform/import-route-model";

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

const SPEC: ImportSpec<ImportResult<typeof useImportOpeningBalances>> = {
  base: "console.finance.openingBalances",
  columns: OPENING_BALANCE_COLUMNS,
  required: REQUIRED_OPENING_BALANCE_COLUMNS,
  maxRows: MAX_OPENING_BALANCE_ROWS,
  template: { filename: "opening-balances-template", csv: TEMPLATE },
  check: (r, t) => ({
    ...checkHead(r),
    rows: r.rows.map((row) => ({
      line: row.line,
      label: row.athleteName ?? row.raw.athlete ?? "",
      detail: row.amount
        ? [
            row.kind === "credit"
              ? t("console.finance.openingBalances.credit", {
                  amount: formatMoney({ ...row.amount, amountMinor: -row.amount.amountMinor }),
                })
              : t("console.finance.openingBalances.invoice", {
                  amount: formatMoney(row.amount),
                  date: row.dueOn ?? "",
                }),
            // Who is charged (or credited), so finance reads it before pressing Import.
            row.payerName
              ? t("console.finance.openingBalances.chargedTo", { name: row.payerName })
              : null,
          ]
            .filter(Boolean)
            .join(" · ")
        : undefined,
      errors: row.errors,
      warnings: [],
    })),
  }),
  commit: (r) => ({
    created: r.invoices + r.credits,
    skipped: r.invalid,
    jobId: r.jobId,
    queued: r.queued,
  }),
};

export function ImportOpeningBalancesRoute() {
  const { mutateAsync } = useImportOpeningBalances();
  return <ImportRoute spec={SPEC} write={mutateAsync} />;
}
