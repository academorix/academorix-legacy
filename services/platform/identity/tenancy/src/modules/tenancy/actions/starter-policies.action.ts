import { createHash } from "node:crypto";

import { uuidv7, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { getOrm } from "../../../database/orm";
import {
  PLACEHOLDERS,
  POLICY_KINDS,
  SEED_TEMPLATES,
  STARTER_NOTICE,
  type PolicyKind,
} from "../functions/policy-templates.function";
import {
  assertDifferentOperator,
  kindOrThrow,
  STARTER_LOCALE,
  validBody,
  validCounsel,
  validNote,
} from "../functions/starter-policy-rules.function";

/*
 * Starter policy texts as versioned records (HARDCODED-SCAN-PLAN move 6). The code's wording
 * (`SEED_TEMPLATES`) is the seed and the fallback; an operator keeps a draft per kind in Ops and
 * a DIFFERENT operator records counsel's approval of it (counsel approves outside Ops: the
 * version keeps their name and a reference). `starter_policy_versions` is global by design.
 *
 * Internal: the Support Service checks the Operator Flag, the second factor, the roster's
 * `platform_config`, the step-up and the reason, records the operator trail, and passes the
 * operator's id. Nothing here is exposed.
 *
 *   POST   /internal/ops/tenancy/starter-policies                      every kind: seed, draft, history
 *   PUT    /internal/ops/tenancy/starter-policies/:kind/draft          save the draft (new or edit)
 *   POST   /internal/ops/tenancy/starter-policies/:kind/discard        drop the draft
 *   POST   /internal/ops/tenancy/starter-policies/:kind/approve        record counsel's approval
 *
 * The text of a kind served to academies is its highest approved version (`approvedTemplate`,
 * read by policies.ts); with none approved the code's seed is served, as before. Whether starter
 * texts are offered at all stays the platform setting `policies.starterTemplates`.
 */

export interface StarterVersionWire {
  version: number;
  /**
   * Names the exact text: send it back with the approval. An approval of a text that was edited
   * since the operator looked is refused (the version number alone would not tell).
   */
  etag: string;
  status: "draft" | "approved";
  body: string;
  changeNote: string;
  /** usr_… who last edited the draft. */
  draftedBy: string;
  draftedAt: string;
  /** usr_… who recorded counsel's approval; null for a draft. */
  approvedBy: string | null;
  approvedAt: string | null;
  counselName: string | null;
  counselReference: string | null;
}

export interface StarterKindWire {
  kind: PolicyKind;
  /** The code's wording (a template): served while no version is approved. */
  seed: string;
  /** The waiting draft, or null. */
  draft: StarterVersionWire | null;
  /** The approved version academies get now, or null (the seed is served). */
  active: StarterVersionWire | null;
  /** Approved versions, newest first (the active one first). */
  history: StarterVersionWire[];
}

export interface StarterPoliciesWire {
  /** Put in front of every text by the code; a record cannot remove it. */
  notice: string;
  placeholders: readonly string[];
  kinds: StarterKindWire[];
}

interface Row {
  kind: PolicyKind;
  version: number;
  status: "draft" | "approved";
  body: string;
  change_note: string;
  created_by: string;
  drafted_by: string;
  drafted_at: Date;
  approved_by: string | null;
  approved_at: Date | null;
  counsel_name: string | null;
  counsel_reference: string | null;
}

const COLUMNS = `kind, version, status, body, change_note, created_by, drafted_by, drafted_at,
  approved_by, approved_at, counsel_name, counsel_reference`;

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

/** SHA-256 of the template text: what counsel's approval is bound to. */
export const etagOf = (body: string): string => createHash("sha256").update(body).digest("hex");

const wire = (r: Row): StarterVersionWire => ({
  version: r.version,
  etag: etagOf(r.body),
  status: r.status,
  body: r.body,
  changeNote: r.change_note,
  draftedBy: r.drafted_by,
  draftedAt: iso(r.drafted_at)!,
  approvedBy: r.approved_by,
  approvedAt: iso(r.approved_at),
  counselName: r.counsel_name,
  counselReference: r.counsel_reference,
});

/** How many approved versions of a kind the operator's list carries (the rest stay in the table). */
const HISTORY_LIMIT = 20;

/** The approved template academies get for `kind`, or null (the code's seed is served). */
export async function approvedTemplate(kind: PolicyKind): Promise<string | null> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ body: string }[]>(
      `SELECT body FROM starter_policy_versions
        WHERE kind = ? AND locale = ? AND status = 'approved'
        ORDER BY version DESC LIMIT 1`,
      [kind, STARTER_LOCALE],
    ),
  );
  return rows[0]?.body ?? null;
}

export async function startersOf(): Promise<StarterPoliciesWire> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<Row[]>(
      `SELECT ${COLUMNS} FROM starter_policy_versions WHERE locale = ?
        ORDER BY kind, version DESC`,
      [STARTER_LOCALE],
    ),
  );
  return {
    notice: STARTER_NOTICE,
    placeholders: PLACEHOLDERS,
    kinds: POLICY_KINDS.map((kind) => {
      const mine = rows.filter((r) => r.kind === kind);
      const approved = mine.filter((r) => r.status === "approved");
      const draft = mine.find((r) => r.status === "draft");
      return {
        kind,
        seed: SEED_TEMPLATES[kind],
        draft: draft ? wire(draft) : null,
        active: approved[0] ? wire(approved[0]) : null,
        history: approved.slice(0, HISTORY_LIMIT).map(wire),
      };
    }),
  };
}

export const opsStarterPolicies = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/starter-policies" },
  async (): Promise<StarterPoliciesWire> => guard(startersOf),
);

export interface SaveStarterDraftRequest {
  kind: string;
  body: string;
  /** Why the text changes, 10 to 500 characters (kept with the version). */
  changeNote: string;
  /** usr_… the operator, set by the Support Service from its own session. */
  operatorId: string;
}

/** Create the kind's draft (the next version number) or replace its waiting one. */
export const opsSaveStarterDraft = api(
  { expose: false, method: "PUT", path: "/internal/ops/tenancy/starter-policies/:kind/draft" },
  async (req: SaveStarterDraftRequest): Promise<{ draft: StarterVersionWire }> =>
    guard(async () => {
      const kind = kindOrThrow(req.kind);
      const body = validBody(req.body);
      const note = validNote(req.changeNote);
      const row = await withGlobal(await getOrm(), async (em) => {
        // Two operators saving the FIRST draft of a kind at the same moment both reach the INSERT
        // (nothing to lock): the unique index stops the second, answered as a conflict to reload.
        const conflict = (e: unknown) => {
          if (e instanceof Error && e.message.includes("starter_policy_versions_one_draft"))
            throw coded.failedPrecondition(
              "tenancy_starter_policy_not_a_draft",
              "another operator saved a draft at the same moment: reload the page",
            );
          throw e;
        };
        const [waiting] = await em.execute<{ version: number }[]>(
          `SELECT version FROM starter_policy_versions
            WHERE kind = ? AND locale = ? AND status = 'draft' FOR UPDATE`,
          [kind, STARTER_LOCALE],
        );
        if (waiting) {
          const [r] = await em.execute<Row[]>(
            `UPDATE starter_policy_versions
                SET body = ?, change_note = ?, drafted_by = ?, drafted_at = now()
              WHERE kind = ? AND locale = ? AND version = ? AND status = 'draft'
              RETURNING ${COLUMNS}`,
            [body, note, req.operatorId, kind, STARTER_LOCALE, waiting.version],
          );
          return r!;
        }
        const [top] = await em.execute<{ version: number }[]>(
          `SELECT COALESCE(max(version), 0) AS version FROM starter_policy_versions
            WHERE kind = ? AND locale = ?`,
          [kind, STARTER_LOCALE],
        );
        const [r] = await em
          .execute<Row[]>(
            `INSERT INTO starter_policy_versions
             (id, kind, locale, version, status, body, change_note, created_by, drafted_by)
           VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?)
           RETURNING ${COLUMNS}`,
            [
              uuidv7(),
              kind,
              STARTER_LOCALE,
              Number(top!.version) + 1,
              body,
              note,
              req.operatorId,
              req.operatorId,
            ],
          )
          .catch(conflict);
        return r!;
      });
      return { draft: wire(row) };
    }),
);

/** Drop the kind's waiting draft (approved versions are never deleted). */
export const opsDiscardStarterDraft = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/starter-policies/:kind/discard" },
  async (req: { kind: string }): Promise<{ discarded: boolean }> =>
    guard(async () => {
      const kind = kindOrThrow(req.kind);
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<{ version: number }[]>(
          `DELETE FROM starter_policy_versions
            WHERE kind = ? AND locale = ? AND status = 'draft' RETURNING version`,
          [kind, STARTER_LOCALE],
        ),
      );
      return { discarded: rows.length > 0 };
    }),
);

export interface ApproveStarterRequest {
  kind: string;
  /** The draft's version number the operator saw. */
  version: number;
  /** The text's `etag` the operator saw: a draft edited since (same number) is refused. */
  etag: string;
  counselName: string;
  counselReference: string;
  /** usr_… the operator recording the approval (never the draft's last editor). */
  operatorId: string;
}

/** Record counsel's approval of the waiting draft: it becomes the version academies get. */
export const opsApproveStarterVersion = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/starter-policies/:kind/approve" },
  async (req: ApproveStarterRequest): Promise<{ active: StarterVersionWire }> =>
    guard(async () => {
      const kind = kindOrThrow(req.kind);
      const counsel = validCounsel(req.counselName, req.counselReference);
      const row = await withGlobal(await getOrm(), async (em) => {
        const [draft] = await em.execute<Row[]>(
          `SELECT ${COLUMNS} FROM starter_policy_versions
            WHERE kind = ? AND locale = ? AND version = ? AND status = 'draft' FOR UPDATE`,
          [kind, STARTER_LOCALE, req.version],
        );
        if (!draft)
          throw coded.failedPrecondition(
            "tenancy_starter_policy_not_a_draft",
            "that version is no longer a waiting draft: reload the page",
          );
        // Counsel signed the text the operator saw: an edit since (it keeps its number) is refused.
        if (etagOf(draft.body) !== req.etag)
          throw coded.failedPrecondition(
            "tenancy_starter_policy_not_a_draft",
            "the text was edited since you opened it: reload the page and check what counsel approved",
          );
        // Neither the person who started the version nor the last editor records the approval.
        assertDifferentOperator(draft.created_by, req.operatorId);
        assertDifferentOperator(draft.drafted_by, req.operatorId);
        const [r] = await em.execute<Row[]>(
          `UPDATE starter_policy_versions
              SET status = 'approved', approved_by = ?, approved_at = now(),
                  counsel_name = ?, counsel_reference = ?
            WHERE kind = ? AND locale = ? AND version = ? AND status = 'draft'
            RETURNING ${COLUMNS}`,
          [req.operatorId, counsel.name, counsel.reference, kind, STARTER_LOCALE, req.version],
        );
        return r!;
      });
      return { active: wire(row) };
    }),
);
