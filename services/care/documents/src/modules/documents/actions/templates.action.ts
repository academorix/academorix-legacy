// Academorix file contract:
// Purpose: templates action, part of the documents module.
// Boundary: what templates.action declares and nothing the rest of the documents module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { validateTemplate } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import type { ActionContext } from "#lib/kit/action";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  RequestRow,
  TemplateRow,
  VersionRow,
  type Template,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { iso, rememberTenant, templateWire, versionOf } from "../services/views.service";
import type { TemplateVersionWire, TemplateWire } from "../functions/wire.function";
import { gate } from "../functions/gate.function";
import { callerName } from "./caller-name";

/*
 * The template library. `documentTemplates` and `documentTemplateVersions` are generated;
 * `saveDocumentTemplate` is written by hand: its audit line is published INSIDE the transaction
 * (a template version must not exist without its line) and the live notice follows the replay.
 */

export async function documentTemplatesHandler(
  { a, em }: ActionContext,
  q: { includeArchived?: boolean },
): Promise<{ templates: TemplateWire[] }> {
  const rows = await em.find(TemplateRow, q.includeArchived ? {} : { status: "active" }, {
    orderBy: { updatedAt: "desc" },
  });
  const out = [];
  for (const t of rows)
    out.push(await templateWire(em, a, t, await versionOf(em, t, t.currentVersion)));
  return { templates: out };
}

/** The id check that ran after the permission check and before the connection; returns the id it checked. */
export function prepareTemplateId(req: { id: string }): string {
  fromPublicId("documentTemplate", req.id);
  return req.id;
}

export async function templateVersionsHandler(
  { em }: ActionContext,
  _req: { id: string },
  id: string,
): Promise<{ versions: TemplateVersionWire[] }> {
  const t = await em.findOne(TemplateRow, { id: id as never });
  if (!t) throw coded.notFound("documents_template_not_found", "template not found");
  const versions = await em.find(
    VersionRow,
    { templateId: t.id as never },
    { orderBy: { version: "desc" } },
  );
  const reqs = await em.find(RequestRow, { templateId: t.id as never });
  return {
    versions: versions.map((v) => {
      const mine = reqs.filter((r) => r.templateVersion === v.version);
      return {
        version: v.version,
        title: v.title,
        body: v.body,
        validForMonths: v.validForMonths ?? null,
        requiredForRegistration: v.requiredForRegistration,
        createdAt: iso(v.createdAt)!,
        sent: mine.length,
        signed: mine.filter((r) => r.status === "signed").length,
      };
    }),
  };
}

export const saveDocumentTemplate = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/documents/templates" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    templateId?: string;
    kind: string;
    title: string;
    body: string;
    validForMonths: number | null;
    requiredForRegistration: boolean;
    status?: string;
  }): Promise<TemplateWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
      requirePermission(a, "documents.templates.manage", null);
      const why = validateTemplate(req as never);
      if (why) throw coded.invalidArgument("documents_invalid_argument", why);
      if (req.status && req.status !== "active" && req.status !== "archived")
        throw coded.invalidArgument("documents_unknown_status", "unknown status");
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveDocumentTemplate",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            await rememberTenant(em, a.tenantID);
            let t: Template | null = null;
            if (req.templateId) {
              fromPublicId("documentTemplate", req.templateId);
              t = await em.findOne(TemplateRow, { id: req.templateId as never });
              if (!t) throw coded.notFound("documents_template_not_found", "template not found");
            }
            const now = new Date();
            const prev = t ? await versionOf(em, t, t.currentVersion) : null;
            const changed =
              !prev ||
              prev.title !== req.title.trim() ||
              prev.body !== req.body ||
              (prev.validForMonths ?? null) !== req.validForMonths ||
              prev.requiredForRegistration !== req.requiredForRegistration;
            if (!t)
              t = em.create(TemplateRow, {
                id: newPublicId("documentTemplate") as never,
                tenantId: a.tenantID as never,
                kind: req.kind,
                status: req.status ?? "active",
                currentVersion: 1,
                updatedBy: a.userID as never,
                updatedByName: await callerName(a),
                updatedAt: now,
              });
            else {
              if (changed) t.currentVersion += 1;
              Object.assign(t, {
                kind: req.kind,
                status: req.status ?? t.status,
                updatedBy: a.userID,
                updatedByName: await callerName(a),
                updatedAt: now,
              });
            }
            // Text changes make a NEW version; requests already sent keep theirs.
            const v = changed
              ? em.create(VersionRow, {
                  templateId: t.id as never,
                  version: t.currentVersion,
                  tenantId: a.tenantID as never,
                  title: req.title.trim(),
                  body: req.body,
                  validForMonths: req.validForMonths,
                  requiredForRegistration: req.requiredForRegistration,
                  createdBy: a.userID as never,
                  createdAt: now,
                })
              : prev!;
            await em.flush();
            await recordAudit(a, a.tenantID, {
              action: "document_template.saved",
              scopePath: a.grantedPaths[0] ?? "",
              target: { type: "document_template", id: t.id, label: v.title },
              changes: [
                {
                  field: "version",
                  before: prev ? prev.version : null,
                  after: t.currentVersion,
                  class: "public",
                },
                { field: "status", after: t.status, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return templateWire(em, a, t, v);
          }),
      );
      // Templates are tenant-wide: the notice goes to the tenant root, after the commit.
      await announce(
        recordChanged.publish(
          recordChange(
            a.tenantID,
            a.grantedPaths[0]?.split(".")[0] ?? "",
            "document_template",
            out.id,
            req.templateId ? "update" : "create",
          ),
        ),
      );
      return out;
    }),
);

/**
 * Internal (ACA-2584, paper consent forms): does this academy have this consent form version — a
 * template of kind `consent` and a version it has? Safety and people check the form a guardian
 * signed on paper before staff put it on file. Answers the title only, never the body; a template
 * of another kind, an unknown id or version answers `found: false`.
 */
export const consentFormVersion = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/documents/consent-form-version",
  },
  async (req: {
    templateId: string;
    version: number;
  }): Promise<{ found: boolean; title: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("documentTemplate", req.templateId);
      if (!Number.isInteger(req.version) || req.version < 1) return { found: false, title: null };
      return withTenant(await getOrm(), a, async (em) => {
        const t = await em.findOne(TemplateRow, { id: req.templateId });
        if (!t || t.kind !== "consent") return { found: false, title: null };
        const v = await em.findOne(VersionRow, { templateId: t.id, version: req.version });
        return { found: v !== null, title: v?.title ?? null };
      });
    }),
);
