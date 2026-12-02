import { commerce, reports } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { logAiAccess } from "../../assistant/services/ai-access-log.service";
import { aiAllowedAthletes } from "../../ai_consent/functions/ai-consent.function";
import type { ReadTool } from "../../chat/functions/types.function";
import {
  INVOICE_NEEDED,
  INVOICE_NOT_FOUND,
  invoiceByNumber,
  paymentStatusFacts,
  revenueFacts,
} from "./finance-desk-rule";
import type { AdminInvoiceLike } from "./finance-rule.function";
import { record } from "./read.function";
import { NoInput, StatusInput } from "./role-inputs";

/*
 * The finance role tools (ACA-2722, plan ai-surface §5), only with `ai.tools.roleSet` and
 * `ai.personas.finance` on. Read AS THE CALLER: commerce's own Finance › Invoices list (the
 * invoices this person sees) and reports' finance figures (`reports.finance`). Pure rules in
 * finance-desk-rule.ts. Nothing here takes, changes or refunds a payment.
 *
 *   payment_status   one invoice (handle or number): status, total, paid, due, dates, reminder
 *   revenue_summary  collected, invoiced, overdue and refunds as totals, six months, ageing
 */

type Caller = AuthData & { tenantID: string; userID: string };

const today = () => new Date().toISOString().slice(0, 10);

export function financeDeskTools(a: Caller): ReadTool[] {
  return [
    {
      kind: "read",
      name: "payment_status",
      description:
        "One invoice's payment status, by its handle (from overdue_invoices or unusual_invoices) or by the number the person gave: status, total, paid, amount due, issue and due dates, days overdue and the last reminder date; the payer and athlete by first name only while the child has AI consent. Amounts are pre-formatted: quote them, never calculate.",
      audiences: ["finance"],
      input: StatusInput,
      run: async (i, ctx) => {
        const input = StatusInput.parse(i);
        const handle = input.invoice ? record(ctx, input.invoice, "invoice") : null;
        if (!handle && !input.number) throw new Error(INVOICE_NEEDED);
        const { invoices } = await commerce.adminInvoices({}, { authData: a });
        const inv = handle
          ? (invoices.find((x: AdminInvoiceLike) => x.id === handle.id) ?? null)
          : invoiceByNumber(invoices, input.number ?? "");
        if (!inv) throw new Error(INVOICE_NOT_FOUND);
        const named =
          inv.athleteId === null ||
          (await aiAllowedAthletes([inv.athleteId], a)).has(inv.athleteId);
        const f = paymentStatusFacts(inv, today(), named, (r) => ctx.handles.add(r));
        await logAiAccess(a, f.athleteIds, "billing");
        return { model: f.model, raw: f.raw, records: 1 };
      },
    },
    {
      kind: "read",
      name: "revenue_summary",
      description:
        "The academy's revenue as totals: collected, invoiced, overdue and refunds this month against last month, the on-time payment rate, the last six months invoiced and collected, and overdue money by age. Figures in other currencies are listed apart, never added. Amounts are pre-formatted: quote them, never calculate.",
      audiences: ["finance"],
      input: NoInput,
      run: async () => {
        const f = revenueFacts(await reports.financeStats({}, { authData: a }));
        return { model: f.model, raw: f.raw, records: f.model.lastSixMonths.length };
      },
    },
  ];
}
