import {
  PEOPLE_KINDS,
  PEOPLE_PLACEHOLDER_NOTE,
  peopleRedactor,
  type PeopleCounts,
  type PeopleRedactor,
} from "@academorix/domain";

import type { AuditFieldChangeV1 } from "../../../../../audit/src/infra/topics";

/*
 * Support's side of removing people's details before an AI provider call (ACA-2896, HIGH), the
 * pure part. No Encore.
 *
 * Flag `support.ai.redaction` (global; on in development and staging, off in production until the
 * test track verifies it). On: before ticket triage (ai-assist.ts) and the Ops assistant
 * (ops-assistant.ts) call `ai.generatePlatform`, every name, e-mail address, phone number and
 * person id in the text a person wrote is replaced with a placeholder (@academorix/domain
 * `peopleRedactor`), and the call says `redacted: true`. Off: the text goes as before, and the ai
 * service runs it on Amazon Bedrock or refuses it (`ai_platform_people_text_needs_bedrock`): a
 * child's plain name never reaches the Claude API.
 *
 * The placeholders go back on the server only, into the answer the operator sees (`restore`); the
 * map lives in the redactor for this one request and is never stored, logged or audited. The audit
 * records the ticket id and how many values of each kind were replaced (`redactionChanges`).
 */

export const SUPPORT_AI_REDACTION_FLAG = "support.ai.redaction";

/** One message of a ticket thread as the triage prompt reads it. */
export interface ThreadText {
  authorKind: string;
  body: string;
}

/**
 * A request's redactor: the names it knows are people (the requester, the thread's authors),
 * and the words it keeps (the academy's own name: not a person).
 */
export function supportRedactor(opts: {
  knownNames?: readonly (string | null | undefined)[];
  keep?: readonly (string | null | undefined)[];
}): PeopleRedactor {
  return peopleRedactor({ knownNames: opts.knownNames ?? [], keep: opts.keep ?? [] });
}

/** The thread with every body redacted by one redactor (the same person keeps one placeholder). */
export function redactThread<T extends ThreadText>(messages: readonly T[], r: PeopleRedactor): T[] {
  return messages.map((m) => ({ ...m, body: r.redact(m.body) }));
}

/** The system text the model reads: with the placeholder note when people's details were removed. */
export function systemWithNote(system: string, redacted: boolean): string {
  return redacted ? `${system}\n${PEOPLE_PLACEHOLDER_NOTE}` : system;
}

/** What the audit and the log may say about a redaction: how many of each kind, never a value. */
export function redactionChanges(counts: PeopleCounts): AuditFieldChangeV1[] {
  return PEOPLE_KINDS.map((k) => ({ field: `redacted_${k}s`, after: counts[k], class: "public" }));
}

/** The same counts as one flat object for a log line. */
export function redactionLog(counts: PeopleCounts | null): Record<string, number | boolean> {
  if (!counts) return { redacted: false };
  return {
    redacted: true,
    names: counts.name,
    emails: counts.email,
    phones: counts.phone,
    ids: counts.id,
  };
}
