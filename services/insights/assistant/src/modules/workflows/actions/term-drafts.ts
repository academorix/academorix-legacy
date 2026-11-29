import { withTenant } from "@academorix/db";
import type { InferEntity } from "@mikro-orm/core";
import { parseId } from "@academorix/domain";
import { api, type Header, type Query } from "encore.dev/api";
import { development, people, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { aiAllowedAthletes } from "../../ai_consent/functions/ai-consent";
import { recordAudit } from "../../assistant/functions/audit-publish";
import { idempotencyStore } from "../../../infra/cache";
import { AiDraftRow, AssistantWorkflowRunRow } from "../../../database/entities/entities";

type AiDraft = InferEntity<typeof AiDraftRow>;
type AiRun = InferEntity<typeof AssistantWorkflowRunRow>;
import { getOrm } from "../../../database/orm";
import {
  coachesOf,
  isTermKey,
  TERM_REPORT_CAPABILITY,
  TERM_REPORT_KIND,
} from "../functions/term-reports-rule";

/*
 * The coach's own term report drafts (phase 4, `ai.workflows.termReports`): read them, edit the
 * text, keep or discard, and share a kept one with the family as a shared coach note.
 *
 *   GET  /assistant/term-drafts              my drafts (optionally one athlete and / or term)
 *   PUT  /assistant/term-drafts/:id/text     replace the text (draft or kept)
 *   PUT  /assistant/term-drafts/:id/status   keep | discard
 *   POST /assistant/term-drafts/:id/share    a kept draft becomes a family-visible coach note
 *
 * The asker only: anyone else's draft is `not_found` (no existence leak). A child whose AI consent
 * is withdrawn is never returned or changed (consent is read on every call; the withdrawal also
 * deletes the drafts, consent-withdrawal.ts). The review state lives on the run row's `reason`
 * word (kept | discarded | shared; no migration), the text in `ai_drafts.content`. Sharing goes
 * through development's own `addCoachNote` AS THE COACH (visibility `family`, period = the term),
 * so the family's term review shows it by the rules of any coach note; there is no other
 * family-visible store. Audit records ids and the status word, never the text.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export const TERM_DRAFT_MAX = 2000;
const REVIEW: readonly TermDraftStatus[] = ["kept", "discarded", "shared"];
export type TermDraftStatus = "draft" | "kept" | "discarded" | "shared";

export interface TermDraftWire {
  id: string;
  athleteId: string;
  athleteFirstName: string;
  termKey: string;
  text: string;
  /** draft | kept | discarded | shared */
  status: TermDraftStatus;
  createdAt: string;
  updatedAt: string;
}

const statusOf = (reason: string | null | undefined): TermDraftStatus =>
  REVIEW.find((r) => r === reason) ?? "draft";

/** The term of a run's period key (`2026-T1:<coach uuid>`). */
export const termOfPeriod = (periodKey: string): string => {
  const i = periodKey.lastIndexOf(":");
  return i < 0 ? periodKey : periodKey.slice(0, i);
};

/** Where the note is written and the team found (the services, as the coach); tests pass stubs. */
export interface TermShareSources {
  teamFor(a: Caller, athleteId: string): Promise<string | null>;
  writeNote(
    a: Caller,
    n: { athleteId: string; teamId: string; body: string; period: string; key: string },
  ): Promise<void>;
}

const SERVICES: TermShareSources = {
  async teamFor(a, athleteId) {
    const { teams } = await tenancy.structureTeams({
      authData: authAs({ tenantID: a.tenantID, name: "Academorix AI workflows" }),
    });
    for (const teamId of coachesOf(teams).get(a.userID) ?? []) {
      const r = await people.teamRoster({ teamId }, { authData: a }).catch(() => null);
      if (r?.roster.some((x) => x.athleteId === athleteId)) return teamId;
    }
    return null;
  },
  async writeNote(a, n) {
    await development.addCoachNote(
      {
        idempotencyKey: n.key,
        athleteId: n.athleteId,
        teamId: n.teamId,
        body: n.body,
        visibility: "family",
        period: n.period,
      },
      { authData: a },
    );
  },
};

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];
interface Loaded {
  draft: AiDraft;
  run: AiRun;
}

/** The caller's own term-report draft or not_found (also when the child's AI consent is gone). */
async function load(em: Em, a: Caller, id: string) {
  const draft = await em.findOne(AiDraftRow, {
    id,
    askerId: a.userID,
    capability: TERM_REPORT_CAPABILITY,
    status: "generated",
  });
  const run = draft
    ? await em.findOne(AssistantWorkflowRunRow, { draftId: draft.id, kind: TERM_REPORT_KIND })
    : null;
  if (!draft || !run || !draft.subjectId)
    throw coded.notFound("assistant_draft_not_found", "draft not found");
  if (!(await aiAllowedAthletes([draft.subjectId], a)).has(draft.subjectId))
    throw coded.notFound("assistant_draft_not_found", "draft not found");
  return { draft, run } satisfies Loaded;
}

const wire = (d: Loaded, firstName: string): TermDraftWire => ({
  id: d.draft.id,
  athleteId: d.draft.subjectId!,
  athleteFirstName: firstName,
  termKey: termOfPeriod(d.run.periodKey),
  text: d.draft.content,
  status: statusOf(d.run.reason),
  createdAt: d.draft.createdAt.toISOString(),
  updatedAt: d.run.updatedAt.toISOString(),
});

async function firstNames(a: Caller, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const r = await people.athleteSummaries({ ids }, { authData: a }).catch(() => ({ athletes: [] }));
  return new Map(r.athletes.map((x) => [x.id, x.firstName]));
}

const audit = (a: Caller, id: string, action: string, field: string, after: unknown) =>
  recordAudit(a, a.tenantID, {
    action,
    scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
    target: { type: "ai_draft", id, label: "term_report" },
    changes: [{ field, after, class: "internal" }],
  });

export async function listTermDrafts(
  a: Caller,
  q: { athleteId?: string; termKey?: string },
): Promise<{ drafts: TermDraftWire[] }> {
  if (q.athleteId) parseId("athlete", q.athleteId);
  if (q.termKey && !isTermKey(q.termKey))
    throw coded.invalidArgument(
      "assistant_termkey_looks_like_2026_t1_or_2026",
      "termKey looks like 2026-T1 or 2026-autumn",
    );
  const orm = await getOrm();
  const rows = await withTenant(orm, a, async (em) => {
    const drafts = await em.find(
      AiDraftRow,
      {
        askerId: a.userID,
        capability: TERM_REPORT_CAPABILITY,
        status: "generated",
        ...(q.athleteId ? { subjectId: q.athleteId } : {}),
      },
      { orderBy: { createdAt: "desc" } },
    );
    const runs = drafts.length
      ? await em.find(AssistantWorkflowRunRow, {
          kind: TERM_REPORT_KIND,
          draftId: { $in: drafts.map((d) => d.id) as never[] },
        })
      : [];
    const byDraft = new Map(runs.map((r) => [r.draftId as string, r]));
    return drafts.flatMap((draft) => {
      const run = byDraft.get(draft.id);
      return run && draft.subjectId ? [{ draft, run }] : [];
    });
  });
  const athleteIds = [...new Set(rows.map((r) => r.draft.subjectId!))];
  const allowed = await aiAllowedAthletes(athleteIds, a);
  const names = await firstNames(
    a,
    athleteIds.filter((x) => allowed.has(x)),
  );
  return {
    drafts: rows
      .filter((r) => allowed.has(r.draft.subjectId!))
      .filter((r) => !q.termKey || termOfPeriod(r.run.periodKey) === q.termKey)
      .map((r) => wire(r, names.get(r.draft.subjectId!) ?? "")),
  };
}

export async function editTermDraft(a: Caller, id: string, text: string): Promise<TermDraftWire> {
  parseId("aiDraft", id);
  const body = (text ?? "").trim();
  if (!body) throw coded.invalidArgument("assistant_term_draft_empty", "Write the report first");
  if (body.length > TERM_DRAFT_MAX)
    throw coded.invalidArgument(
      "assistant_term_draft_too_long",
      `A term report is at most ${TERM_DRAFT_MAX} characters`,
    );
  const out = await withTenant(await getOrm(), a, async (em) => {
    const d = await load(em, a, id);
    const state = statusOf(d.run.reason);
    if (state === "shared" || state === "discarded")
      throw coded.failedPrecondition(
        "assistant_term_draft_closed",
        state === "shared"
          ? "This report is already shared with the family; add a new note instead"
          : "This draft was discarded; restore it first",
      );
    em.assign(d.draft, { content: body });
    // An edited draft needs a fresh "keep" before it can be shared.
    em.assign(d.run, { reason: null, updatedAt: new Date() });
    await em.flush();
    return d;
  });
  await audit(a, id, "assistant.term_draft_edited", "edited", true);
  return wire(out, (await firstNames(a, [out.draft.subjectId!])).get(out.draft.subjectId!) ?? "");
}

export async function setTermDraftStatus(
  a: Caller,
  id: string,
  status: string,
): Promise<TermDraftWire> {
  parseId("aiDraft", id);
  if (status !== "kept" && status !== "discarded")
    throw coded.invalidArgument(
      "assistant_term_draft_status_is_kept_or_discarded",
      "status is kept or discarded",
    );
  const out = await withTenant(await getOrm(), a, async (em) => {
    const d = await load(em, a, id);
    if (statusOf(d.run.reason) === "shared")
      throw coded.failedPrecondition(
        "assistant_term_draft_closed",
        "This report is already shared with the family",
      );
    if (d.run.reason === status) return { d, changed: false };
    em.assign(d.run, { reason: status, updatedAt: new Date() });
    await em.flush();
    return { d, changed: true };
  });
  if (out.changed) await audit(a, id, "assistant.term_draft_reviewed", "status", status);
  const d = out.d;
  return wire(d, (await firstNames(a, [d.draft.subjectId!])).get(d.draft.subjectId!) ?? "");
}

export async function shareTermDraft(
  a: Caller,
  id: string,
  key: string,
  sources: TermShareSources = SERVICES,
): Promise<TermDraftWire> {
  parseId("aiDraft", id);
  const orm = await getOrm();
  const d = await withTenant(orm, a, (em) => load(em, a, id));
  const state = statusOf(d.run.reason);
  const names = await firstNames(a, [d.draft.subjectId!]);
  if (state === "shared") return wire(d, names.get(d.draft.subjectId!) ?? "");
  if (state !== "kept")
    throw coded.failedPrecondition(
      "assistant_term_draft_not_kept",
      "Keep the draft first, then share it with the family",
    );
  const athleteId = d.draft.subjectId!;
  const teamId = await sources.teamFor(a, athleteId);
  if (!teamId) throw coded.notFound("assistant_draft_not_found", "draft not found");
  // One coach note per draft: the key is derived from the draft, so a retry never writes twice.
  await sources.writeNote(a, {
    athleteId,
    teamId,
    body: d.draft.content,
    period: termOfPeriod(d.run.periodKey),
    // One family note per draft, whatever the request's key: a retry after the note was
    // written but before the draft was marked shared must not write a second (review of R1-106).
    key: `term-draft-${id}`,
  });
  const done = await withTenant(orm, a, async (em) => {
    const fresh = await load(em, a, id);
    em.assign(fresh.run, { reason: "shared", updatedAt: new Date() });
    await em.flush();
    return fresh;
  });
  await audit(a, id, "assistant.term_draft_shared", "status", "shared");
  return wire(done, names.get(athleteId) ?? "");
}

// --- endpoints --------------------------------------------------------------------------------

export const assistantTermDrafts = api(
  { expose: true, auth: true, method: "GET", path: "/assistant/term-drafts", sensitive: true },
  async (req: {
    athleteId?: Query<string>;
    termKey?: Query<string>;
  }): Promise<{ drafts: TermDraftWire[] }> =>
    guard(async () => listTermDrafts(tenantCaller() as Caller, req)),
);

export const editAssistantTermDraft = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/assistant/term-drafts/:id/text",
    sensitive: true,
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    text: string;
  }): Promise<TermDraftWire> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "editTermDraft",
          key: req.idempotencyKey,
        },
        () => editTermDraft(a, req.id, req.text),
      );
    }),
);

export const setAssistantTermDraftStatus = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/assistant/term-drafts/:id/status",
    sensitive: true,
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    /** kept | discarded */
    status: string;
  }): Promise<TermDraftWire> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setTermDraftStatus",
          key: req.idempotencyKey,
        },
        () => setTermDraftStatus(a, req.id, req.status),
      );
    }),
);

export const shareAssistantTermDraft = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/assistant/term-drafts/:id/share",
    sensitive: true,
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<TermDraftWire> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "shareTermDraft",
          key: req.idempotencyKey,
        },
        () => shareTermDraft(a, req.id, req.idempotencyKey),
      );
    }),
);
