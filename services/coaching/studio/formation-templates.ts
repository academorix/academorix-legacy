import { isFormatKey, validateFormationSlots } from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, APIError, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { FormationTemplateRow, type FormationTemplate } from "./entities";
import { getOrm } from "./orm";
import { isAcademyEditor, requireStaff } from "./shared";
import type { FormationSlotWire, StudioFormationTemplateWire } from "./wire";

/*
 * Formation templates (X.79): the saved shapes a coach picks next to the built-in library.
 *
 *   GET  /studio/formations                  live templates the caller can read (one format)
 *   POST /studio/formations                  create (no id) or update (id + version)
 *   PUT  /studio/formations/:id/archive      archive (never deleted)
 *
 *   own       read + edit: the owner; console editors (`studio.academy.edit`) may read
 *   academy   read: every Coach Studio user; edit: `studio.academy.edit`
 *
 * A board never depends on a template staying: applying one copies its slots into the board's
 * formation object, so editing or archiving a template leaves every board as it was.
 */

const AREAS = ["full", "own_half"] as const;
const PHASES = ["shape", "attack", "defence", "rotation"] as const;
const SOURCES = ["own", "academy"] as const;

const canReadTemplate = (a: AuthData, t: FormationTemplate) =>
  t.source === "academy" || t.ownerUserId === a.userID || isAcademyEditor(a);

const canEditTemplate = (a: AuthData, t: FormationTemplate) =>
  t.source === "own" ? t.ownerUserId === a.userID : isAcademyEditor(a);

function templateView(a: AuthData, t: FormationTemplate): StudioFormationTemplateWire {
  return {
    id: t.id,
    source: t.source,
    format: t.format,
    name: t.name,
    area: t.area,
    phase: t.phase,
    slots: t.slots.map((s) => ({ ...s })),
    ownerUserId: t.ownerUserId ?? null,
    version: t.version,
    updatedAt: t.updatedAt.toISOString(),
    canEdit: canEditTemplate(a, t),
  };
}

export const studioFormationTemplates = api(
  { expose: true, auth: true, method: "GET", path: "/studio/formations" },
  async (q: { format?: Query<"format"> }): Promise<{ templates: StudioFormationTemplateWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      if (q.format && !isFormatKey(q.format)) throw APIError.invalidArgument("unknown format");
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const rows = await em.find(
          FormationTemplateRow,
          { archivedAt: null, ...(q.format ? { format: q.format } : {}) },
          { orderBy: { name: "asc" }, limit: 500 },
        );
        return {
          templates: rows.filter((t) => canReadTemplate(a, t)).map((t) => templateView(a, t)),
        };
      });
    }),
);

interface SaveTemplateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  /** own (default) | academy (`studio.academy.edit`). Fixed once created. */
  source?: string;
  format: string;
  name: string;
  area: string;
  phase?: string;
  slots: FormationSlotWire[];
  version?: number;
}

export const saveStudioFormationTemplate = api(
  { expose: true, auth: true, method: "POST", path: "/studio/formations" },
  async (req: SaveTemplateRequest): Promise<StudioFormationTemplateWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      const name = (req.name ?? "").trim();
      if (name.length < 1 || name.length > 40)
        throw APIError.invalidArgument("give the formation a name (up to 40 characters)");
      if (!isFormatKey(req.format)) throw APIError.invalidArgument("unknown format");
      if (!(AREAS as readonly string[]).includes(req.area))
        throw APIError.invalidArgument("area is full | own_half");
      const phase = req.phase ?? "shape";
      if (!(PHASES as readonly string[]).includes(phase))
        throw APIError.invalidArgument("phase is shape | attack | defence | rotation");
      const v = validateFormationSlots(req.slots ?? []);
      if (!v.ok) throw APIError.invalidArgument(v.error);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "saveStudioFormationTemplate", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const now = new Date();
          const t = await withTenant(orm, a, async (em) => {
            if (req.id) {
              const t = await em
                .findOne(FormationTemplateRow, { id: req.id as never, archivedAt: null })
                .catch(() => null);
              if (!t || !canReadTemplate(a, t)) throw APIError.notFound("formation not found");
              if (!canEditTemplate(a, t))
                throw APIError.permissionDenied("you can't edit this formation");
              if (req.version === undefined)
                throw APIError.invalidArgument("a formation update needs its version");
              if (req.version !== t.version)
                throw APIError.aborted(
                  "this formation was changed by someone else — reload to see their changes",
                );
              if (req.format !== t.format)
                throw APIError.invalidArgument("a formation keeps its format — save a new one");
              Object.assign(t, {
                name,
                area: req.area,
                phase,
                slots: v.slots,
                version: t.version + 1,
                updatedAt: now,
              });
              await em.flush();
              return t;
            }
            const source = req.source ?? "own";
            if (!(SOURCES as readonly string[]).includes(source))
              throw APIError.invalidArgument("source is own | academy");
            if (source === "academy" && !isAcademyEditor(a))
              throw APIError.permissionDenied("only owners and admins edit the academy library");
            const t = em.create(FormationTemplateRow, {
              id: newPublicId("formationTemplate"),
              tenantId: a.tenantID as never,
              source,
              ownerUserId: source === "own" ? a.userID : null,
              format: req.format,
              name,
              area: req.area,
              phase,
              slots: v.slots,
              version: 1,
              updatedAt: now,
              archivedAt: null,
            });
            await em.flush();
            return t;
          });
          await recordAudit(a, a.tenantID, {
            action: "formation_template.saved",
            scopePath: a.grantedPaths[0] ?? "root",
            target: { type: "formation_template", id: t.id, label: t.name },
            changes: [
              { field: "source", after: t.source, class: "public" },
              { field: "format", after: t.format, class: "public" },
              { field: "slots", after: t.slots.length, class: "public" },
              { field: "version", after: t.version, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return templateView(a, t);
        },
      );
    }),
);

export const archiveStudioFormationTemplate = api(
  { expose: true, auth: true, method: "PUT", path: "/studio/formations/:id/archive" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ archived: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "archiveStudioFormationTemplate", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const t = await withTenant(orm, a, async (em) => {
            const t = await em
              .findOne(FormationTemplateRow, { id: req.id as never, archivedAt: null })
              .catch(() => null);
            if (!t || !canReadTemplate(a, t)) throw APIError.notFound("formation not found");
            if (!canEditTemplate(a, t))
              throw APIError.permissionDenied("you can't archive this formation");
            t.archivedAt = new Date();
            t.updatedAt = t.archivedAt;
            await em.flush();
            return t;
          });
          await recordAudit(a, a.tenantID, {
            action: "formation_template.archived",
            scopePath: a.grantedPaths[0] ?? "root",
            target: { type: "formation_template", id: t.id, label: t.name },
            idempotencyKey: req.idempotencyKey,
          });
          return { archived: true };
        },
      );
    }),
);
