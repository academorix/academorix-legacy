import { formatMoney, RecordHandle, type Money } from "@academorix/domain";
import { commerce } from "~encore/clients";
import { z } from "zod";

import { withAgentActor } from "../../../../lib/agent-actor";
import type { AuthData } from "../../../../lib/auth-data";
import { logAiAccess } from "../../ai-access-log";
import { aiAllowedAthletes } from "../../ai-consent";
import { assertConfirmed, writeKey } from "../../confirmations";
import type { AgentTool, ToolContext } from "../types";
import {
  overdueFacts,
  REMIND_MAX,
  remindable,
  reminderSubject,
  unusualFacts,
  unusualInvoices,
  type PlanPriceLike,
} from "./finance-rule";
import { record } from "./read";
import { auditToolWrite } from "./write-audit";

/*
 * The finance / front desk phase 4 tools (plan ai-full-scope §2, flag `ai.personas.finance`, off
 * everywhere). Read AS THE CALLER through commerce's own Finance › Invoices endpoints (finance.manage,
 * the caller's scopes), so the AI sees exactly the invoice list they see. Pure rules in
 * finance-rule.ts.
 *
 *   overdue_invoices       open invoices past due, oldest first, with age buckets and the total
 *   unusual_invoices       invoices that differ from the plan price or look like duplicates
 *                          (rules, explained by reason)
 *   send_payment_reminder  WRITE, behind the approval card: commerce's own reminder (one per
 *                          invoice per day, to the payer) AS THE CALLER. Never takes, changes or
 *                          refunds a payment.
 */

type Caller = AuthData & { tenantID: string; userID: string };

const today = () => new Date().toISOString().slice(0, 10);

export const NOT_REMINDABLE = "Only an open invoice with something due can be reminded.";

/** C9: the invoices' athletes with an AI "yes", read per call (a withdrawal applies at once). */
const allowedFor = (a: Caller, invoices: readonly { athleteId: string | null }[]) =>
  aiAllowedAthletes(
    invoices.map((i) => i.athleteId).filter((x): x is string => !!x),
    a,
  );

async function planPrices(a: Caller): Promise<PlanPriceLike[]> {
  try {
    const b = await commerce.adminMemberships({}, { authData: a });
    return b.rows.map((r) => ({
      membershipId: r.membership.id,
      planName: r.plan.name,
      price: r.plan.price,
    }));
  } catch {
    return []; // without orders.manage the plan-price rule is skipped
  }
}

function invoicesOf(ctx: ToolContext, handles: readonly string[]) {
  return [...new Set(handles)].map((h) => {
    const r = record(ctx, h, "invoice");
    const due = r.data?.amountDue as Money | undefined;
    const status = String(r.data?.status ?? "");
    if (!due || !remindable({ status, amountDue: due })) throw new Error(NOT_REMINDABLE);
    return { id: r.id, label: r.label, sub: r.sub ?? null, due };
  });
}

export function financeTools(a: Caller): AgentTool[] {
  return [
    {
      kind: "read",
      name: "overdue_invoices",
      description:
        "Open invoices past their due date, oldest first: number, payer and athlete first names, team, amount due, days overdue and the last reminder date, each with a handle; with the total due and how many are overdue by up to 30, 31–60 and over 60 days. An invoice about a child without AI consent is listed by number, amount and age only (no names): say so, never guess who. Amounts are pre-formatted: quote them, never calculate.",
      audiences: ["finance"],
      input: z.object({}).strict(),
      run: async (_i, ctx) => {
        const { invoices } = await commerce.adminInvoices({}, { authData: a });
        const f = overdueFacts(
          invoices,
          today(),
          (r) => ctx.handles.add(r),
          await allowedFor(a, invoices),
        );
        await logAiAccess(a, f.athleteIds, "billing");
        return { model: f.model, raw: f.raw, records: f.model.invoices.length };
      },
    },
    {
      kind: "read",
      name: "unusual_invoices",
      description:
        "Invoices that look unusual by two rules: a membership invoice whose amount differs from the plan's price, and possible duplicates (same payer, athlete and total within 7 days). Each with a handle and its reasons (differs_from_plan_price, possible_duplicate); explain the reason, don't guess beyond it.",
      audiences: ["finance"],
      input: z.object({}).strict(),
      run: async (_i, ctx) => {
        const [{ invoices }, plans] = await Promise.all([
          commerce.adminInvoices({}, { authData: a }),
          planPrices(a),
        ]);
        const found = unusualInvoices(invoices, plans);
        const f = unusualFacts(
          found,
          (r) => ctx.handles.add(r),
          await allowedFor(
            a,
            found.map((u) => u.invoice),
          ),
        );
        await logAiAccess(a, f.athleteIds, "billing");
        return { model: f.model, raw: f.raw, records: f.model.invoices.length };
      },
    },
    {
      kind: "write",
      name: "send_payment_reminder",
      description: `Send the payer a payment reminder for 1–${REMIND_MAX} open invoices (handles from overdue_invoices or unusual_invoices). The person approves it on a card first; nothing is sent unless they approve. At most one reminder per invoice per day.`,
      audiences: ["finance"],
      input: z.object({ invoices: z.array(RecordHandle).min(1).max(REMIND_MAX) }).strict(),
      preview: async (i, ctx) => {
        const list = invoicesOf(ctx, (i as { invoices: string[] }).invoices);
        const n = list.length;
        return {
          preview: {
            title:
              n === 1
                ? `Send a payment reminder for ${list[0]!.label}?`
                : `Send payment reminders for ${n} invoices?`,
            lines: list.map(
              (x) => `${x.label}${x.sub ? ` · ${x.sub}` : ""} · ${formatMoney(x.due)} due`,
            ),
            amount: null,
          },
          subject: reminderSubject(list.map((x) => x.id)),
        };
      },
      run: async (confirmed, subject) => {
        const token = assertConfirmed(confirmed, "send_payment_reminder", subject);
        const channel = confirmed.binding.channel;
        const invoiceIds = (subject.invoiceIds as string[]).map(String);
        const key = writeKey(token, channel);
        // The write is the assistant's, made for the member with the member's own rights.
        const agent = withAgentActor(a, "send_payment_reminder");
        const r = await commerce.remindInvoices(
          { idempotencyKey: key, invoiceIds },
          { authData: agent },
        );
        await auditToolWrite(a, {
          tool: "send_payment_reminder",
          channel,
          key,
          target: { type: "invoice", id: invoiceIds[0]! },
          counts: { invoices: invoiceIds.length, sent: r.ok.length, failed: r.failed.length },
        });
        return {
          model: { reminded: r.ok.length, notReminded: r.failed.length },
          records: invoiceIds.length,
        };
      },
    },
  ];
}
