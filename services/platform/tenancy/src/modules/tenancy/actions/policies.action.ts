import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { settings } from "~encore/clients";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  isPolicyKind,
  MAX_POLICY_LENGTH,
  POLICY_KINDS,
  starterText,
  type AcademyFacts,
  type PolicyKind,
} from "../functions/policy-templates.function";
import { approvedTemplate } from "./starter-policies.action";
import { callerName } from "./caller-name";

/*
 * The academy's policy texts (row E10): terms, refund and privacy, each with a working Draft
 * and published Versions (who, when). Drafting and publishing are always on; the starter texts
 * are served only while the platform setting `policies.starterTemplates` is on (off until
 * Figentra's counsel approves them). Owners / admins: `settings.tenant.view` reads,
 * `settings.tenant.edit` writes. The tenant comes from AuthData; RLS scopes every query.
 *
 *   GET    /policies                  every kind: draft + latest published, `starterAvailable`
 *   GET    /policies/:kind/versions   the published versions, newest first
 *   PUT    /policies/:kind/draft      save the draft
 *   DELETE /policies/:kind/draft      drop the draft (the published text stays)
 *   POST   /policies/:kind/starter    replace the draft with the starter text (flag on)
 *   POST   /policies/:kind/publish    publish the draft as the next version
 */

export type PolicyOrigin = "blank" | "starter";

export interface PolicyDraftWire {
  body: string;
  origin: PolicyOrigin;
  updatedAt: string;
  updatedByName: string;
}

export interface PolicyVersionWire {
  version: number;
  body: string;
  origin: PolicyOrigin;
  publishedAt: string;
  publishedByName: string;
}

export interface PolicyWire {
  kind: PolicyKind;
  draft: PolicyDraftWire | null;
  published: PolicyVersionWire | null;
}

export interface PoliciesWire {
  /** The platform allows starter texts (counsel approved). */
  starterAvailable: boolean;
  policies: PolicyWire[];
}

interface DraftRow {
  kind: string;
  body: string;
  origin: PolicyOrigin;
  updated_at: Date | string;
  updated_by_name: string;
}
interface VersionRow {
  kind: string;
  version: number;
  body: string;
  origin: PolicyOrigin;
  published_at: Date | string;
  published_by_name: string;
}

const iso = (d: Date | string) => new Date(d).toISOString();

const draftWire = (r: DraftRow): PolicyDraftWire => ({
  body: r.body,
  origin: r.origin,
  updatedAt: iso(r.updated_at),
  updatedByName: r.updated_by_name,
});
const versionWire = (r: VersionRow): PolicyVersionWire => ({
  version: r.version,
  body: r.body,
  origin: r.origin,
  publishedAt: iso(r.published_at),
  publishedByName: r.published_by_name,
});

function kindOf(raw: string): PolicyKind {
  if (!isPolicyKind(raw))
    throw coded.invalidArgument(
      "tenancy_kind_is_terms_refund_or_privacy",
      "kind is terms, refund or privacy",
    );
  return raw;
}

function checkBody(body: string) {
  if (typeof body !== "string")
    throw coded.invalidArgument("tenancy_write_policy_text", "write the policy text");
  if (body.length > MAX_POLICY_LENGTH)
    throw coded.invalidArgument(
      "tenancy_policy_can_hold_up_to_characters",
      `A policy can hold up to ${MAX_POLICY_LENGTH} characters; this one has ${body.length}.`,
    );
}

/** Platform `policies.starterTemplates` for this academy; off when settings can't answer. */
async function starterOn(tenantId: string): Promise<boolean> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "policies." });
    return entries.find((e) => e.key === "policies.starterTemplates")?.value === true;
  } catch {
    return false;
  }
}

async function academyFacts(tenantId: string): Promise<AcademyFacts> {
  const orm = await getOrm();
  const t = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.findOne(TenantRow, { id: tenantId as never }),
  );
  if (!t) throw coded.notFound("tenancy_academy_not_found", "academy not found");
  let contactEmail: string | null = null;
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "branding." });
    const v = entries.find((e) => e.key === "branding.email.contactEmail")?.value;
    contactEmail = typeof v === "string" && v.trim() ? v.trim() : null;
  } catch {
    contactEmail = null;
  }
  return {
    name: t.name,
    country: t.country ?? null,
    currency: t.reportingCurrency,
    contactEmail,
  };
}

/** `GET /policies` — settings.tenant.view. */
export const policies = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/policies" },
  async (): Promise<PoliciesWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.view", null);
      const [drafts, versions] = await withTenant(await getOrm(), a, async (em) => [
        await em.execute<DraftRow[]>(
          `SELECT kind, body, origin, updated_at, updated_by_name FROM policy_drafts`,
        ),
        await em.execute<VersionRow[]>(
          `SELECT DISTINCT ON (kind) kind, version, body, origin, published_at, published_by_name
             FROM policy_versions ORDER BY kind, version DESC`,
        ),
      ]);
      return {
        starterAvailable: await starterOn(a.tenantID),
        policies: POLICY_KINDS.map((kind) => {
          const d = drafts.find((r) => r.kind === kind);
          const v = versions.find((r) => r.kind === kind);
          return {
            kind,
            draft: d ? draftWire(d) : null,
            published: v ? versionWire(v) : null,
          };
        }),
      };
    }),
);

/** `GET /policies/:kind/versions` — settings.tenant.view. */
export const policyVersions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/policies/:kind/versions" },
  async ({ kind }: { kind: string }): Promise<{ versions: PolicyVersionWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.view", null);
      const k = kindOf(kind);
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<VersionRow[]>(
          `SELECT kind, version, body, origin, published_at, published_by_name
             FROM policy_versions WHERE kind = ? ORDER BY version DESC LIMIT 100`,
          [k],
        ),
      );
      return { versions: rows.map(versionWire) };
    }),
);

/** `PUT /policies/:kind/draft` — settings.tenant.edit. An empty text is a valid (empty) draft. */
export const savePolicyDraft = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/policies/:kind/draft" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    kind: string;
    body: string;
  }): Promise<PolicyDraftWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      const kind = kindOf(req.kind);
      checkBody(req.body);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `savePolicyDraft:${kind}`,
          key: req.idempotencyKey,
        },
        async () => {
          const [row] = await withTenant(await getOrm(), a, async (em) => {
            const [prev] = await em.execute<{ origin: PolicyOrigin }[]>(
              `SELECT origin FROM policy_drafts WHERE kind = ? FOR UPDATE`,
              [kind],
            );
            // A starter stays labelled as one until the academy has rewritten it; we only
            // keep the label while editing a draft that began from one.
            const origin: PolicyOrigin = prev?.origin ?? "blank";
            return em.execute<DraftRow[]>(
              `INSERT INTO policy_drafts (tenant_id, kind, body, origin, updated_by, updated_by_name, updated_at)
               VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, now())
               ON CONFLICT (tenant_id, kind) DO UPDATE
                 SET body = EXCLUDED.body, updated_by = EXCLUDED.updated_by,
                     updated_by_name = EXCLUDED.updated_by_name, updated_at = now()
               RETURNING kind, body, origin, updated_at, updated_by_name`,
              [kind, req.body, origin, a.userID, (await callerName(a)) ?? ""],
            );
          });
          return draftWire(row!);
        },
      );
    }),
);

/** `DELETE /policies/:kind/draft` — settings.tenant.edit. */
export const discardPolicyDraft = api(
  { expose: true, sensitive: true, auth: true, method: "DELETE", path: "/policies/:kind/draft" },
  async (req: { kind: string }): Promise<{ ok: true }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      const kind = kindOf(req.kind);
      await withTenant(await getOrm(), a, (em) =>
        em.execute(`DELETE FROM policy_drafts WHERE kind = ?`, [kind]),
      );
      return { ok: true };
    }),
);

/** `POST /policies/:kind/starter` — settings.tenant.edit; only while the platform flag is on. */
export const startPolicyFromStarter = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/policies/:kind/starter" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    kind: string;
  }): Promise<PolicyDraftWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      const kind = kindOf(req.kind);
      if (!(await starterOn(a.tenantID)))
        throw coded.failedPrecondition(
          "tenancy_starter_texts_are_not_available_yet",
          "Starter texts are not available yet. Write your own text and publish it.",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `policyStarter:${kind}`,
          key: req.idempotencyKey,
        },
        async () => {
          // The approved record's text for the kind (counsel's), else the code's seed.
          const body = starterText(
            kind,
            await academyFacts(a.tenantID),
            await approvedTemplate(kind),
          );
          const updatedByName = await callerName(a);
          const [row] = await withTenant(await getOrm(), a, (em) =>
            em.execute<DraftRow[]>(
              `INSERT INTO policy_drafts (tenant_id, kind, body, origin, updated_by, updated_by_name, updated_at)
               VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, 'starter', ?, ?, now())
               ON CONFLICT (tenant_id, kind) DO UPDATE
                 SET body = EXCLUDED.body, origin = 'starter', updated_by = EXCLUDED.updated_by,
                     updated_by_name = EXCLUDED.updated_by_name, updated_at = now()
               RETURNING kind, body, origin, updated_at, updated_by_name`,
              [kind, body, a.userID, updatedByName],
            ),
          );
          return draftWire(row!);
        },
      );
    }),
);

/**
 * `POST /policies/:kind/publish` — settings.tenant.edit. Publishes the draft as the next version
 * and clears the draft. An empty draft is refused. A draft that began from a starter is
 * published as written: the academy decides, and the notice line stays in the text until removed.
 */
export const publishPolicy = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/policies/:kind/publish" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    kind: string;
  }): Promise<PolicyVersionWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      const kind = kindOf(req.kind);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `publishPolicy:${kind}`,
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const [draft] = await em.execute<DraftRow[]>(
              `SELECT kind, body, origin, updated_at, updated_by_name
                 FROM policy_drafts WHERE kind = ? FOR UPDATE`,
              [kind],
            );
            if (!draft || !draft.body.trim())
              throw coded.failedPrecondition(
                "tenancy_write_policy_text_before_publishing",
                "Write the policy text before publishing it.",
              );
            const [nextRow] = await em.execute<{ next: number }[]>(
              `SELECT COALESCE(MAX(version), 0) + 1 AS next FROM policy_versions WHERE kind = ?`,
              [kind],
            );
            const next = nextRow?.next ?? 1;
            const [row] = await em.execute<VersionRow[]>(
              `INSERT INTO policy_versions
                 (tenant_id, kind, version, body, origin, published_by, published_by_name, published_at)
               VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?, now())
               RETURNING kind, version, body, origin, published_at, published_by_name`,
              [kind, Number(next), draft.body, draft.origin, a.userID, (await callerName(a)) ?? ""],
            );
            await em.execute(`DELETE FROM policy_drafts WHERE kind = ?`, [kind]);
            return { row: row!, previous: Number(next) - 1 };
          });
          // Ids and version numbers only: the audit never carries the policy text.
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
            target: { type: "settings", id: `policies:${kind}`, label: `Policy: ${kind}` },
            changes: [
              {
                field: "published_version",
                before: out.previous || null,
                after: out.row.version,
                class: "public",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return versionWire(out.row);
        },
      );
    }),
);
