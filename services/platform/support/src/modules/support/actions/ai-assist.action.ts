import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { info } from "encore.dev/log";
import { ai, config, identity, tenancy } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import {
  redactionChanges,
  redactionLog,
  redactThread,
  supportRedactor,
  systemWithNote,
  type ThreadText,
} from "./ai-redaction";
import {
  HEALTH_SYSTEM,
  healthFacts,
  healthRefusal,
  parseTriage,
  TRIAGE_SYSTEM,
  triagePrompt,
  triageRefusal,
  type TriageCategory,
  type TriagePriority,
} from "../functions/ai-assist-rule.function";
import { recordAudit } from "../functions/audit-publish.function";
import { academyOf, operatorFor } from "./operator-console.action";
import { getOrm } from "../../../database/orm";
import { privilegedTicket, requireSupportOperator, thread } from "./tickets.action";

/*
 * Operator assist (plan ai-full-scope §2 "Operator (Figentra)"; pure rules in ai-assist-rule.ts).
 * Platform operators only (operator flag + second factor; triage also the roster's `support`
 * capability, like every ticket endpoint), and only while the global `ai.operator.assist` flag is
 * on — off, both answer `not_found`. Each call is one `ai.generatePlatform` step in the platform
 * operator bucket (metered there, never in an academy's credits), with no tools. Nothing is
 * stored, sent or changed: the operator edits the draft and replies through the normal endpoint.
 *
 *   POST /support/operator/tickets/:id/ai-triage   category, priority, draft reply; the ticket
 *                                                  text is untrusted and shares the call with
 *                                                  no record data. Refused with no model call
 *                                                  when the thread holds a health / injury /
 *                                                  safeguarding word, or the ticket's academy
 *                                                  has Academorix AI off (failed_precondition)
 *   GET  /support/operator/tenants/:id/ai-health   a short summary from the academy's roll-up
 *                                                  counts only. Refused with no model call, and
 *                                                  before the counts are read, when the academy
 *                                                  has Academorix AI off (failed_precondition)
 *
 * Both read the academy's switch per call through platform/ai `academyAiOn` (never cached); a
 * switch that cannot be read counts as off, so a failure never lets a call through.
 *
 * Served by support (not tenancy) because tenant-data services answer an operator `not_found`
 * outside a support session (impersonationGuard, spec 046 criterion 3.5), like the other
 * operator AI views (ai-operator.ts).
 *
 * ACA-2896 (HIGH, flag `support.ai.redaction`, off in production): with the flag on, triage
 * replaces the names (the requester's, the thread's authors', any other it finds), e-mail
 * addresses, phone numbers and person ids in the thread with placeholders before the call
 * (ai-redaction.ts), and puts them back into the draft reply for the operator only. Off, the
 * thread goes as before and the ai service runs it on Amazon Bedrock or refuses it. Each triage is
 * audited (`support_ticket.ai_triaged`): the ticket id, the provider and how many values of each
 * kind were replaced, never a value.
 */

export const OPERATOR_ASSIST_FLAG = "ai.operator.assist";

/**
 * Whether people's details are removed before an operator AI call (`support.ai.redaction`). An
 * unreadable flag reads as off, which is the safe side: the ai service then runs the call on
 * Bedrock or refuses it, never the Claude API with a plain name.
 */
export async function redactionOn(): Promise<boolean> {
  return config
    .capabilityFlag({ key: "support.ai.redaction" })
    .then((r) => r.on)
    .catch(() => false);
}

/** The names triage knows are people: the requester and the thread's authors. */
async function ticketPeople(userId: string, messages: readonly { authorName: string }[]) {
  const requester = await identity
    .supportContacts({ userIds: [userId] })
    .then((r) => r.contacts.map((c) => c.name))
    .catch((): string[] => []);
  return [...requester, ...messages.map((m) => m.authorName)];
}

/** `not_found` unless the global `ai.operator.assist` flag is on (also the Ops assistant's gate). */
export async function assistOn(): Promise<void> {
  const on = await config
    .capabilityFlag({ key: OPERATOR_ASSIST_FLAG })
    .then((r) => r.on)
    .catch(() => false);
  if (!on) throw coded.notFound("support_not_found", "not found");
}

/** Whether the academy (`ten_…`) has Academorix AI on, read now; false when it cannot be read. */
async function academyAiIsOn(tenantId: string): Promise<boolean> {
  return ai
    .academyAiOn({ tenantId })
    .then((x) => x.on)
    .catch(() => false);
}

export interface TicketTriageWire {
  category: TriageCategory;
  priority: TriagePriority;
  /** A draft the operator edits; empty when the model gave none. */
  reply: string;
  /** False when the model's answer was unusable and the defaults were used. */
  parsed: boolean;
  model: string;
  aiGenerated: boolean;
}

export const operatorTicketAiTriage = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tickets/:id/ai-triage",
  },
  async (req: { id: string }): Promise<TicketTriageWire> =>
    guard(async () => {
      const a = await requireSupportOperator();
      await assistOn();
      const t = await privilegedTicket(req.id);
      const messages = await withTenant(await getOrm(), { tenantID: t.tenantId }, (em) =>
        thread(em, t),
      );
      const refused = triageRefusal(messages, await academyAiIsOn(t.tenantId));
      if (refused) {
        info("support: operator ai triage refused", { operator: a.userID, reason: refused.code });
        throw coded.failedPrecondition(refused.code, refused.message);
      }
      // ACA-2896: people's details out before the call; the map stays in this request only.
      const redacting = await redactionOn();
      const people = redacting
        ? supportRedactor({ knownNames: await ticketPeople(t.userId, messages) })
        : null;
      const sent: ThreadText[] = people ? redactThread(messages, people) : messages;
      const r = await ai.generatePlatform({
        bucket: "operator",
        capability: "operator.ticket-triage",
        // The ticket's academy: its data region is checked before the text is sent (ACA-2747).
        tenantId: t.tenantId,
        system: systemWithNote(TRIAGE_SYSTEM, redacting),
        prompt: triagePrompt(sent),
        maxOutputTokens: 600,
        redacted: redacting,
      });
      const out = parseTriage(r.text);
      const counts = people ? people.counts() : null;
      await recordAudit(a, t.tenantId, {
        action: "support_ticket.ai_triaged",
        scopePath: "",
        target: { type: "support_ticket", id: t.id },
        // Ids and counts only: never the thread, the draft or a replaced value.
        changes: [
          { field: "provider", after: r.provider, class: "public" },
          { field: "redaction", after: redacting, class: "public" },
          ...(counts ? redactionChanges(counts) : []),
        ],
      });
      info("support: operator ai triage", {
        operator: a.userID,
        ticket: t.id,
        parsed: out.parsed,
        provider: r.provider,
        ...redactionLog(counts),
      });
      // Placeholders back for the operator's screen only (server side; nothing is stored).
      const reply = people ? people.restore(out.reply) : out.reply;
      return { ...out, reply, model: r.model, aiGenerated: true };
    }),
);

export interface AcademyAiHealthWire {
  summary: string;
  /** The counts the summary was written from (integer minor units for money). */
  counts: {
    activeAthletes: number;
    overdueInvoices: number;
    overdueMinor: number;
    collected30dMinor: number;
    currency: string;
    refreshedAt: string | null;
  };
  model: string;
  aiGenerated: boolean;
}

export const operatorAcademyAiHealth = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/tenants/:id/ai-health",
  },
  async (req: { id: string }): Promise<AcademyAiHealthWire> =>
    guard(async () => {
      const a = await operatorFor(false);
      await assistOn();
      const academy = await academyOf(req.id);
      // Before the counts are read: an academy with AI off sends nothing to the model (ACA-2617).
      const refused = healthRefusal(await academyAiIsOn(academy.id));
      if (refused) {
        info("support: operator ai health refused", { operator: a.userID, reason: refused.code });
        throw coded.failedPrecondition(refused.code, refused.message);
      }
      const c = await tenancy.academyHealthCounts({ tenantId: academy.id });
      const facts = healthFacts(c, academy);
      const r = await ai.generatePlatform({
        bucket: "operator",
        capability: "operator.academy-health",
        // The academy the counts are about (its data region is checked, ACA-2747).
        tenantId: academy.id,
        system: HEALTH_SYSTEM,
        prompt: `Counts (JSON): ${JSON.stringify(facts)}`,
        maxOutputTokens: 300,
      });
      return {
        summary: r.text,
        counts: {
          activeAthletes: c.activeAthletes,
          overdueInvoices: c.overdueInvoices,
          overdueMinor: c.overdueMinor,
          collected30dMinor: c.collected30dMinor,
          currency: c.currency,
          refreshedAt: c.refreshedAt,
        },
        model: r.model,
        aiGenerated: true,
      };
    }),
);
