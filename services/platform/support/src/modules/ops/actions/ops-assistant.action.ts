import { api } from "encore.dev/api";
import { info } from "encore.dev/log";
import { ai } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import { assistOn, redactionOn } from "../../support/actions/ai-assist.action";
import { redactionLog, supportRedactor, systemWithNote } from "../../support/actions/ai-redaction";
import { capabilitiesOf } from "../../operator_roster/services/authority.service";
import { academyOf, operatorFor } from "../../support/actions/operator-console.action";
import {
  allowedActions,
  assistantPrompt,
  assistantSystem,
  parseAssistant,
  previousTurn,
  questionRefusal,
  type AssistAcademy,
  type AssistActionKind,
} from "../functions/ops-assistant-rule.function";
import { callerName } from "../../support/actions/caller-name";

/*
 * The Ops assistant (R1-108b, ACA-1048; pure rules in ops-assistant-rule.ts).
 *
 *   POST /support/operator/assistant   the operator's question (and, optionally, the academy
 *                                      chosen on the page and the previous turn for a
 *                                      follow-up) → a short reply and at most three
 *                                      SUGGESTED actions for that academy
 *
 * Nothing runs here: one `ai.generatePlatform` call in the operator bucket, with no tools, and
 * nothing is stored or changed. The page shows each suggestion as a confirm card; the operator's
 * press runs it through the action's own endpoint (operator-console.ts / operator.ts), which
 * checks the roster capability, the reason, a fresh second factor (step-up) and audits it — the
 * assistant adds no authority. Offered actions are only those the caller's roster capabilities
 * cover, read on every call; the target is always the academy the operator chose.
 *
 * Same gate as the other operator assist calls (ai-assist.ts): the Operator Flag outside an
 * Impersonation Session, a second factor, and the global `ai.operator.assist` flag (off →
 * `not_found`). The question is the operator's own words, quoted as data; one that names health,
 * injury or safeguarding is refused with no model call. Only account facts of the chosen academy
 * (name, status, plan, trial end) reach the model — never a member, an owner or a record.
 *
 * ACA-2896 (HIGH, flag `support.ai.redaction`, off in production): with the flag on, names,
 * e-mail addresses, phone numbers and person ids in the question are replaced with placeholders
 * before the call (the academy's own name is kept), and put back into the reply and the suggested
 * note and reason for the operator only. Off, the question goes as before and the ai service runs
 * it on Amazon Bedrock or refuses it. The log line carries counts only. A follow-up's previous
 * turn (ACA-2446) is redacted by the same redactor before the call.
 */

export interface OpsAssistSuggestionWire {
  kind: AssistActionKind;
  academyId: string;
  /** `trial`: days to add (1–90). */
  days: number | null;
  /** `plan`: a listed plan id. */
  plan: string | null;
  /** `note`: the note text. */
  note: string | null;
  /** A draft reason the operator edits; the endpoint checks 10–500 characters on confirm. */
  reason: string;
}

export interface OpsAssistantWire {
  reply: string;
  suggestions: OpsAssistSuggestionWire[];
  /** Suggestions dropped as not allowed for this operator, not valid or not sensible now. */
  dropped: number;
  /** False when the model's answer was unusable (the words are still shown, with no action). */
  parsed: boolean;
  /** The academy the suggestions apply to (the one chosen on the page), or null. */
  academy: { id: string; name: string } | null;
  model: string;
  aiGenerated: boolean;
}

export const operatorAssistant = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/assistant",
  },
  async (req: {
    question: string;
    academyId?: string;
    /** ACA-2446: the last question and the reply the page shows, for a follow-up (quoted context). */
    previous?: { question: string; reply: string };
  }): Promise<OpsAssistantWire> =>
    guard(async () => {
      const a = await operatorFor(false);
      await assistOn();
      const q = questionRefusal(req.question);
      if (!q.ok) {
        info("support: operator assistant refused", { operator: a.userID, reason: q.code });
        throw q.code === "support_ai_assistant_special_category"
          ? coded.failedPrecondition(q.code, q.message)
          : coded.invalidArgument(q.code, q.message);
      }
      let academy: AssistAcademy | null = null;
      if (req.academyId) {
        const t = await academyOf(req.academyId);
        academy = {
          id: t.id,
          name: t.name,
          status: t.status,
          plan: t.plan,
          planStatus: t.planStatus,
          trialEndsAt: t.trialEndsAt,
        };
      }
      // Read now, not from the session: a capability removed a second ago is not offered.
      const allowed = allowedActions(await capabilitiesOf(a.userID));
      const previous = previousTurn(req.previous);
      // ACA-2896: people's details out of the question; the map stays in this request only.
      const redacting = await redactionOn();
      const people = redacting
        ? supportRedactor({ knownNames: [await callerName(a)], keep: [academy?.name] })
        : null;
      // The follow-up turn (ACA-2446) goes through the same redactor: its reply is the restored
      // text the page showed, so it can carry the values the first call replaced.
      const prior =
        people && previous
          ? { question: people.redact(previous.question), reply: people.redact(previous.reply) }
          : previous;
      const r = await ai.generatePlatform({
        bucket: "operator",
        capability: "operator.assistant",
        // The academy chosen on the page, when there is one: its data region is checked (ACA-2747).
        ...(academy ? { tenantId: academy.id } : {}),
        system: systemWithNote(assistantSystem(allowed, academy, previous !== null), redacting),
        prompt: assistantPrompt(people ? people.redact(q.question) : q.question, academy, prior),
        maxOutputTokens: 700,
        redacted: redacting,
      });
      const parsed = parseAssistant(r.text, { allowed, academy });
      // Placeholders back for the operator's screen only (server side; nothing is stored).
      const out = people
        ? {
            ...parsed,
            reply: people.restore(parsed.reply),
            suggestions: parsed.suggestions.map((s) => ({
              ...s,
              note: s.note === null ? null : people.restore(s.note),
              reason: people.restore(s.reason),
            })),
          }
        : parsed;
      info("support: operator assistant", {
        operator: a.userID,
        parsed: out.parsed,
        suggestions: out.suggestions.length,
        dropped: out.dropped,
        followUp: previous !== null,
        provider: r.provider,
        ...redactionLog(people ? people.counts() : null),
      });
      return {
        ...out,
        academy: academy ? { id: academy.id, name: academy.name } : null,
        model: r.model,
        aiGenerated: true,
      };
    }),
);
