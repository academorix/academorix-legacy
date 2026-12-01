import { parseId } from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { error as logError } from "encore.dev/log";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { assertDemoSeedAllowed } from "#lib/seed/tenant-data";
import { idempotencyStore } from "../../../infra/cache";
import { retentionWindowDays } from "../../data_lifecycle/services/retention-window.service";
import { checkDraft, type DraftChecks } from "../../capabilities/functions/checks.function";
import { AiDraftRow, AiFeedbackRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * AI drafts (apps/academorix/docs/src/internal/standards/ai.md §2.6, §2.10): every `/assistant/run` answer is stored with its
 * output-check results, so a reviewer can see why a draft was held (a held draft keeps no
 * text). Only the asker reads a draft or leaves feedback on it — anyone else gets not_found.
 * Drafts (and their feedback) are purged 90 days after creation.
 */

export const FEEDBACK_VERDICTS = ["useful", "wrong", "not_needed", "tone"] as const;
export type FeedbackVerdict = (typeof FEEDBACK_VERDICTS)[number];
const MAX_NOTE = 500;

type Caller = AuthData & { tenantID: string };

export interface NewDraft {
  capability: string;
  subjectKind: string | null;
  subjectId: string | null;
  locale: string;
  status: "generated" | "held";
  content: string;
  checks: DraftChecks;
  model: string;
  callId: string | null;
  /**
   * Written from the demo engine's numbers (video-analysis' `sample` mark, agent/sample-facts.ts),
   * not from the video. Absent = false.
   */
  sample?: boolean;
  /**
   * The surface the turn was answered on (ACA-2717, channels/adapter.ts `TurnChannel`): every chat
   * turn records it; absent = null (a card capability, a match report, a brief).
   */
  channel?: string | null;
}

/** Store one draft for the caller; returns its id (`aid_…`). */
export async function saveDraft(a: Caller, d: NewDraft): Promise<string> {
  return withTenant(await getOrm(), a, async (em) => {
    await em.execute(
      "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
      [fromPublicId("tenant", a.tenantID)],
    );
    const row = em.create(AiDraftRow, {
      id: newPublicId("aiDraft"),
      tenantId: a.tenantID,
      askerId: a.userID,
      ...d,
      content: d.status === "held" ? "" : d.content,
      sample: d.sample === true,
      channel: d.channel ?? null,
      createdAt: new Date(),
    });
    await em.flush();
    return row.id;
  });
}

export interface AiDraftWire {
  id: string;
  capability: string;
  subjectKind: string | null;
  subjectId: string | null;
  locale: string;
  /** generated | held */
  status: string;
  /** The model's answer; empty when held. */
  content: string;
  checks: DraftChecks;
  model: string;
  /**
   * Written from the demo engine's numbers, not from the video (video.match-summary, or a chat
   * answer whose tools returned a sample): the apps show the "Sample result" notice with it.
   */
  sample: boolean;
  createdAt: string;
  /** The caller's own verdict, if they left one. */
  feedback: { verdict: string; note: string } | null;
}

/** GET /assistant/drafts/:id — the asker reopens their draft and sees its check results. */
export const assistantDraft = api(
  { expose: true, auth: true, method: "GET", path: "/assistant/drafts/:id", sensitive: true },
  async ({ id }: { id: string }): Promise<AiDraftWire> =>
    guard(async () => {
      const a = tenantCaller();
      parseId("aiDraft", id);
      return withTenant(await getOrm(), a, async (em) => {
        const d = await em.findOne(AiDraftRow, { id, askerId: a.userID });
        if (!d) throw coded.notFound("assistant_draft_not_found", "draft not found");
        const f = await em.findOne(AiFeedbackRow, { draftId: d.id, actorId: a.userID });
        return {
          id: d.id,
          capability: d.capability,
          subjectKind: d.subjectKind ?? null,
          subjectId: d.subjectId ?? null,
          locale: d.locale,
          status: d.status,
          content: d.content,
          checks: d.checks,
          model: d.model,
          sample: d.sample === true,
          createdAt: d.createdAt.toISOString(),
          feedback: f ? { verdict: f.verdict, note: f.note } : null,
        };
      });
    }),
);

interface FeedbackRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** useful | wrong | not_needed | tone */
  verdict: string;
  /** Optional, ≤ 500 characters. */
  note?: string | null;
}

/** POST /assistant/drafts/:id/feedback — the asker's verdict; a second one replaces the first. */
export const assistantDraftFeedback = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/assistant/drafts/:id/feedback",
    sensitive: true,
  },
  async (req: FeedbackRequest): Promise<{ id: string; verdict: string }> =>
    guard(async () => {
      const a = tenantCaller();
      parseId("aiDraft", req.id);
      if (!FEEDBACK_VERDICTS.some((v) => v === req.verdict))
        throw coded.invalidArgument(
          "assistant_verdict_must_be_useful_wrong_not_needed",
          "verdict must be useful, wrong, not_needed or tone",
        );
      const note = (req.note ?? "").trim();
      if (note.length > MAX_NOTE)
        throw coded.invalidArgument(
          "assistant_keep_note_under",
          `Keep the note under ${MAX_NOTE} characters`,
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "assistantDraftFeedback",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const d = await em.findOne(AiDraftRow, { id: req.id, askerId: a.userID });
            if (!d) throw coded.notFound("assistant_draft_not_found", "draft not found");
            const now = new Date();
            let f = await em.findOne(AiFeedbackRow, { draftId: d.id, actorId: a.userID });
            if (f) em.assign(f, { verdict: req.verdict, note, createdAt: now });
            else
              f = em.create(AiFeedbackRow, {
                id: newPublicId("aiFeedback"),
                tenantId: a.tenantID,
                draftId: d.id,
                verdict: req.verdict,
                note,
                actorId: a.userID,
                createdAt: now,
              });
            await em.flush();
            return { id: f.id, verdict: f.verdict };
          }),
      );
    }),
);

// --- retention ------------------------------------------------------------------------------------

/** Internal: delete drafts older than 90 days in every tenant (feedback goes with them). */
export const purgeOldDrafts = api(
  { expose: false, method: "POST", path: "/internal/assistant/drafts/purge" },
  async (req: { at?: string }): Promise<{ tenants: number; drafts: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const cutoff = new Date(
      now.getTime() - (await retentionWindowDays("retention.ai.workingCopyDays")) * 86_400_000,
    );
    const orm = await getOrm();
    // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    const out = { tenants: 0, drafts: 0 };
    for (const r of rows) {
      const tenantID = toPublicId("tenant", r.tenant_id);
      try {
        out.drafts += await withTenant(orm, { tenantID }, (em) =>
          em.nativeDelete(AiDraftRow, { createdAt: { $lt: cutoff } }),
        );
        out.tenants++;
      } catch (e) {
        logError("AI draft retention failed for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return out;
  },
);

/** Cron target (no parameters). */
export const purgeOldDraftsDaily = api(
  { expose: false, method: "POST", path: "/internal/assistant/drafts/purge-daily" },
  async (): Promise<{ tenants: number; drafts: number }> => purgeOldDrafts({}),
);

// --- demo world -----------------------------------------------------------------------------------

/**
 * Private: one sample draft + verdict for the caller (the demo world; never production), so the
 * seed coverage check sees rows in both tables without a model call. No child is named.
 */
export const seedDemoDraft = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/assistant/drafts/seed-demo",
    tags: ["writes-as-caller"],
  },
  async (): Promise<{ draftId: string; created: boolean }> =>
    guard(async () => {
      assertDemoSeedAllowed();
      const a = tenantCaller();
      const content =
        "This week: 3 sessions planned, attendance at 86%. Two players missed both Tuesday sessions — worth a check-in.";
      const existing = await withTenant(await getOrm(), a, (em) =>
        em.findOne(AiDraftRow, { askerId: a.userID, capability: "coach.brief", content }),
      );
      if (existing) return { draftId: existing.id, created: false };
      const draftId = await saveDraft(a, {
        capability: "coach.brief",
        subjectKind: null,
        subjectId: null,
        locale: "en",
        status: "generated",
        content,
        checks: checkDraft(content, "", "en", 1),
        model: "demo",
        callId: null,
      });
      await withTenant(await getOrm(), a, async (em) => {
        em.create(AiFeedbackRow, {
          id: newPublicId("aiFeedback"),
          tenantId: a.tenantID,
          draftId,
          verdict: "useful",
          note: "",
          actorId: a.userID,
          createdAt: new Date(),
        });
        await em.flush();
      });
      return { draftId, created: true };
    }),
);
