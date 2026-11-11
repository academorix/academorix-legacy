import {
  isValidIban,
  maskIban,
  missingTaxDetails,
  normalizeIban,
  normaliseVatNumber,
  vatNumberValid,
  vatRegistrable,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import type { EntityManager } from "@mikro-orm/postgresql";
import { files } from "~encore/clients";

import { recordAudit } from "./audit-publish";
import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import {
  AccountMemberRow,
  AccountRow,
  BusinessEntityRow,
  TenantRow,
  type BusinessEntity,
} from "./entities";
import { getOrm } from "./orm";
import { academyWire, tenantById } from "./tree";
import type {
  AccountAcademyWire,
  AccountWire,
  BusinessEntityWire,
  EntityDocumentWire,
} from "../../lib/contracts/tenancy";

/*
 * The account above the active academy and its business entities (Settings → Organization).
 * Owners / admins only (`settings.tenant.view` / `settings.tenant.edit`).
 */

function entityWire(e: BusinessEntity): BusinessEntityWire {
  return {
    id: e.id,
    accountId: e.accountId,
    legalName: e.legalName,
    country: e.country,
    type: e.type,
    vatNumber: e.vatNumber ?? null,
    crNumber: e.crNumber ?? null,
    address: e.address,
    bankName: e.bankName ?? null,
    bankAccountName: e.bankAccountName ?? null,
    ibanMasked: e.iban ? maskIban(e.iban) : null,
    documents: [...(e.documents ?? [])],
    verificationStatus: e.verificationStatus,
    status: e.status,
    assignedScopeIds: [...e.assignedScopeIds],
  };
}

/** Most legal documents one entity holds. */
const MAX_ENTITY_DOCUMENTS = 10;

/**
 * The entity's documents after an edit that sends `ids` (the whole list, in order). Files new to
 * the entity must be the caller's own `entity_document` uploads; platform/files then attaches
 * them to the entity, which lets `settings.tenant.view` download them. Answers the metadata kept
 * on the entity row.
 * A document dropped from the list is removed from platform/files after the save
 * (`dropEntityDocuments`).
 * shortcut: files are tenant-owned, so a sibling academy of the same account sees the list but
 * can't download a file uploaded from another academy; move entity files to an account-level
 * owner when platform/files gets one.
 */
async function entityDocuments(
  prev: readonly EntityDocumentWire[],
  ids: readonly string[],
  entityId: string,
): Promise<EntityDocumentWire[]> {
  const wanted = [...new Set(ids)];
  if (wanted.length > MAX_ENTITY_DOCUMENTS)
    throw APIError.invalidArgument(`an entity holds at most ${MAX_ENTITY_DOCUMENTS} documents`);
  const known = new Map(prev.map((d) => [d.id, d]));
  const fresh = wanted.filter((id) => !known.has(id));
  if (fresh.length) {
    const { files: info } = await files.fileInfo({ fileIds: fresh });
    if (info.length !== fresh.length || info.some((f) => f.purpose !== "entity_document"))
      throw APIError.invalidArgument("documents must be uploaded entity documents");
    const { files: attached } = await files.attachFiles({
      fileIds: fresh,
      ownerId: entityId,
      readers: [],
    });
    for (const f of attached)
      known.set(f.id, { id: f.id, name: f.name, mime: f.mime, sizeBytes: f.sizeBytes });
  }
  return wanted.map((id) => known.get(id)!);
}

/** Delete the files of documents an edit dropped; a failure leaves an unlisted file, never data loss. */
async function dropEntityDocuments(
  prev: readonly EntityDocumentWire[],
  next: readonly EntityDocumentWire[],
  entityId: string,
): Promise<void> {
  const kept = new Set(next.map((d) => d.id));
  const fileIds = prev.map((d) => d.id).filter((id) => !kept.has(id));
  if (!fileIds.length) return;
  await files
    .removeOwnedFiles({ ownerId: entityId, purpose: "entity_document", fileIds })
    .catch((e) => warn("tenancy: entity document removal failed", { entityId, error: String(e) }));
}

async function accountOf(em: EntityManager, tenantId: string) {
  const t = await tenantById(em, tenantId);
  const acc = await em.findOne(AccountRow, { id: t.accountId as never });
  if (!acc) throw APIError.notFound("account not found");
  return acc;
}

/** `GET /account` — the account that owns the active academy. */
export const account = api(
  { expose: true, auth: true, method: "GET", path: "/account" },
  async (): Promise<AccountWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.view", null);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const acc = await accountOf(em, a.tenantID);
        const tenants = await em.find(
          TenantRow,
          { accountId: acc.id as never },
          { fields: ["id"] },
        );
        return { id: acc.id, name: acc.name, tenantIds: tenants.map((t) => t.id as string) };
      });
    }),
);

/** `GET /account/academies` — every academy under the caller's account. */
export const accountAcademies = api(
  { expose: true, auth: true, method: "GET", path: "/account/academies" },
  async (): Promise<{ academies: AccountAcademyWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.view", null);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const acc = await accountOf(em, a.tenantID);
        const tenants = await em.find(
          TenantRow,
          { accountId: acc.id as never },
          { orderBy: { name: "asc" } },
        );
        return { academies: tenants.map(academyWire) };
      });
    }),
);

/** `GET /account/entities` — every business entity of the account, archived included. */
export const businessEntities = api(
  { expose: true, auth: true, method: "GET", path: "/account/entities" },
  async (): Promise<{ entities: BusinessEntityWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.view", null);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => ({
        entities: (await em.find(BusinessEntityRow, {}, { orderBy: { legalName: "asc" } })).map(
          entityWire,
        ),
      }));
    }),
);

/** R8: what a VAT number looks like per country, said to the person who typed it. */
const VAT_FORMAT_HINT: Readonly<Record<string, string>> = {
  AE: "A UAE tax registration number (TRN) has 15 digits and starts with 100",
  SA: "A Saudi VAT number has 15 digits, starting and ending with 3",
  BH: "A Bahrain VAT number has 15 digits",
  EG: "An Egyptian tax registration number has 9 digits",
  OM: "An Omani VAT number is OM followed by 10 digits",
};

/**
 * Backlog R8: a VAT number is checked against its country's format on the server too (the same
 * rule the console shows, `vatNumberValid` in @academorix/domain) and stored normalised (no spaces
 * or dashes, upper case). Empty means none. A country without a VAT format keeps the value as typed.
 */
export function checkedVatNumber(country: string, raw: string | null | undefined): string | null {
  const v = raw?.trim();
  if (!v) return null;
  if (!vatRegistrable(country)) return v;
  if (!vatNumberValid(country, v))
    throw APIError.invalidArgument(
      VAT_FORMAT_HINT[country] ?? "The VAT number is not valid",
    ).withDetails({
      fields: [{ field: "vatNumber", message: VAT_FORMAT_HINT[country] ?? "not valid" }],
    });
  return normaliseVatNumber(v);
}

interface CreateEntityRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  legalName: string;
  country: string;
  type: "company" | "individual";
  vatNumber: string | null;
  crNumber: string | null;
  address: string;
}

/** `POST /account/entities` */
export const createBusinessEntity = api(
  { expose: true, auth: true, method: "POST", path: "/account/entities" },
  async (req: CreateEntityRequest): Promise<BusinessEntityWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      if (!req.legalName.trim()) throw APIError.invalidArgument("legal name is required");
      if (!/^[A-Z]{2}$/.test(req.country))
        throw APIError.invalidArgument("country must be ISO 3166-1 alpha-2");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "createBusinessEntity", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const e = await withTenant(orm, a, async (em) => {
            const acc = await accountOf(em, a.tenantID);
            const now = new Date();
            const row = em.create(BusinessEntityRow, {
              id: newPublicId("entity"),
              tenantId: a.tenantID as never,
              accountId: acc.id as never,
              legalName: req.legalName.trim(),
              country: req.country,
              type: req.type,
              vatNumber: checkedVatNumber(req.country, req.vatNumber),
              crNumber: req.crNumber?.trim() || null,
              address: req.address.trim(),
              status: "active",
              assignedScopeIds: [],
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return row;
          });
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: a.grantedPaths[0] ?? "root",
            target: { type: "settings", id: e.id, label: e.legalName },
            changes: [{ field: "legalName", after: e.legalName, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return entityWire(e);
        },
      );
    }),
);

interface UpdateEntityRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  patch: {
    legalName?: string;
    country?: string;
    type?: "company" | "individual";
    vatNumber?: string | null;
    crNumber?: string | null;
    address?: string;
    bankName?: string | null;
    bankAccountName?: string | null;
    /** Write-only; null clears it. */
    iban?: string | null;
    /** The whole document list (`fil_…`, the caller's `entity_document` uploads); omit to keep it. */
    documentIds?: string[];
    status?: "active" | "archived";
    assignedScopeIds?: string[];
  };
}

/** `PATCH /account/entities/:id` — also archives / restores through `status`. */
export const updateBusinessEntity = api(
  { expose: true, auth: true, method: "PATCH", path: "/account/entities/:id" },
  async (req: UpdateEntityRequest): Promise<BusinessEntityWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      // The create rules hold for an edit too (api-e2e, ACA-482: a patch stored country "xx").
      const { legalName, country } = req.patch;
      if (legalName !== undefined && !legalName.trim())
        throw APIError.invalidArgument("legal name is required");
      if (country !== undefined && !/^[A-Z]{2}$/.test(country))
        throw APIError.invalidArgument("country must be ISO 3166-1 alpha-2");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "updateBusinessEntity", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const { iban, documentIds, ...rest } = req.patch;
          // Attached before the save (files is another service); a failed save leaves the files
          // owned by the entity but unlisted, which reads nothing new.
          const prevDocs =
            documentIds === undefined
              ? []
              : await withTenant(orm, a, async (em) => {
                  const e = await em.findOne(BusinessEntityRow, { id: req.id as never });
                  if (!e) throw APIError.notFound("business entity not found");
                  return e.documents ?? [];
                });
          const documents =
            documentIds === undefined
              ? undefined
              : await entityDocuments(prevDocs, documentIds, req.id);
          const saved = await withTenant(orm, a, async (em) => {
            const e = await em.findOne(BusinessEntityRow, { id: req.id as never });
            if (!e) throw APIError.notFound("business entity not found");
            const docsChanged =
              documents !== undefined &&
              documents.map((d) => d.id).join() !== (e.documents ?? []).map((d) => d.id).join();
            const next = iban === undefined ? undefined : iban ? normalizeIban(iban) : null;
            if (next && !isValidIban(next)) throw APIError.invalidArgument("invalid IBAN");
            // A pending / verified / rejected entity whose legal or bank details actually change
            // must be re-checked. Compared before the assign: the console's edit drawer sends the
            // whole form, so a save that changes nothing keeps the status.
            const legal = [
              "legalName",
              "country",
              "type",
              "vatNumber",
              "crNumber",
              "address",
              "bankName",
              "bankAccountName",
            ] as const;
            const changed =
              docsChanged ||
              (next !== undefined && next !== (e.iban ?? null)) ||
              legal.some((k) => req.patch[k] !== undefined && req.patch[k] !== (e[k] ?? null));
            // R8: a VAT number that is set or changed must fit the entity's country; a stored one
            // that is not touched is never re-judged.
            if (rest.vatNumber !== undefined && (rest.vatNumber ?? null) !== (e.vatNumber ?? null))
              rest.vatNumber = checkedVatNumber(rest.country ?? e.country, rest.vatNumber);
            em.assign(e, {
              ...rest,
              ...(next === undefined ? {} : { iban: next }),
              ...(documents === undefined ? {} : { documents }),
              updatedAt: new Date(),
            });
            if (e.verificationStatus !== "unverified" && changed)
              e.verificationStatus = "unverified";
            if (
              e.status === "active" &&
              missingTaxDetails(e as Parameters<typeof missingTaxDetails>[0]).length &&
              req.patch.status === "active"
            )
              throw APIError.failedPrecondition(
                `missing ${missingTaxDetails(e as Parameters<typeof missingTaxDetails>[0]).join(", ")}`,
              );
            await em.flush();
            return entityWire(e);
          });
          if (documents) await dropEntityDocuments(prevDocs, documents, req.id);
          return saved;
        },
      );
    }),
);

interface EntityStatusRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  status: "active" | "archived";
}

/** `PUT /account/entities/:id/status` — idempotent state transition. */
export const setBusinessEntityStatus = api(
  { expose: true, auth: true, method: "PUT", path: "/account/entities/:id/status" },
  async (req: EntityStatusRequest): Promise<BusinessEntityWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const e = await em.findOne(BusinessEntityRow, { id: req.id as never });
        if (!e) throw APIError.notFound("business entity not found");
        if (e.status !== req.status) {
          e.status = req.status;
          e.updatedAt = new Date();
          await em.flush();
        }
        return entityWire(e);
      });
    }),
);

interface EntityVerificationRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
}

/** `PUT /account/entities/:id/verification` — submit for review; needs an IBAN, complete tax details and a legal document. */
export const requestEntityVerification = api(
  { expose: true, auth: true, method: "PUT", path: "/account/entities/:id/verification" },
  async (req: EntityVerificationRequest): Promise<BusinessEntityWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "requestEntityVerification", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          return withTenant(orm, a, async (em) => {
            const e = await em.findOne(BusinessEntityRow, { id: req.id as never });
            if (!e) throw APIError.notFound("business entity not found");
            const missing = missingTaxDetails(e as Parameters<typeof missingTaxDetails>[0]);
            if (!e.iban) missing.push("IBAN");
            if (!e.documents?.length) missing.push("Legal document");
            if (missing.length) throw APIError.failedPrecondition(`missing ${missing.join(", ")}`);
            if (e.verificationStatus === "unverified" || e.verificationStatus === "rejected") {
              e.verificationStatus = "pending";
              e.updatedAt = new Date();
              await em.flush();
            }
            return entityWire(e);
          });
        },
      );
    }),
);

// --- account rename + settings pages (agent-wiring, 2026-09-29) --------------------------------------

/** `PATCH /account` — rename the account above the active academy. `settings.tenant.edit`. */
export const renameAccount = api(
  { expose: true, auth: true, method: "PATCH", path: "/account" },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; name: string }): Promise<AccountWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      const name = req.name.trim();
      if (!name || name.length > 120)
        throw APIError.invalidArgument("give the account a name (up to 120 characters)");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "renameAccount", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const acc = await accountOf(em, a.tenantID);
            const before = acc.name;
            acc.name = name;
            await em.flush();
            const tenants = await em.find(
              TenantRow,
              { accountId: acc.id as never },
              { fields: ["id"] },
            );
            return { acc, before, tenantIds: tenants.map((t) => t.id as string) };
          });
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
            target: { type: "settings", id: out.acc.id, label: "Account name" },
            changes: [{ field: "name", before: out.before, after: name, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return { id: out.acc.id, name: out.acc.name, tenantIds: out.tenantIds };
        },
      );
    }),
);

export type SettingsValue = string | number | boolean | string[] | null;

export interface ScopeSettingsWire {
  key: string;
  values: Record<string, SettingsValue>;
}

const SETTINGS_KEY = /^[A-Za-z0-9_.-]{1,64}:[A-Za-z0-9_.-]{1,64}$/;

function checkKey(key: string) {
  if (!SETTINGS_KEY.test(key)) throw APIError.invalidArgument("key is <scopeId|tenant>:<page>");
}

/** `GET /settings/:key` — a settings page's stored values (`{}` until saved). `settings.tenant.view`. */
export const scopeSettings = api(
  { expose: true, auth: true, method: "GET", path: "/settings/:key" },
  async ({ key }: { key: string }): Promise<ScopeSettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.view", null);
      checkKey(key);
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ values: Record<string, SettingsValue> }[]>(
          `SELECT values FROM scope_settings WHERE tenant_id = ?::uuid AND key = ?`,
          [tenantUuid, key],
        ),
      );
      return { key, values: rows[0]?.values ?? {} };
    }),
);

/** `PATCH /settings/:key` — merge `values` into the stored ones. `settings.tenant.edit`. */
export const saveScopeSettings = api(
  { expose: true, auth: true, method: "PATCH", path: "/settings/:key" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    key: string;
    values: Record<string, SettingsValue>;
  }): Promise<ScopeSettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      checkKey(req.key);
      if (Object.keys(req.values).length > 200)
        throw APIError.invalidArgument("too many settings in one save");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "saveScopeSettings", key: req.idempotencyKey },
        async () => {
          const tenantUuid = fromPublicId("tenant", a.tenantID);
          const out = await withTenant(await getOrm(), a, async (em) => {
            const [prev] = await em.execute<{ values: Record<string, SettingsValue> }[]>(
              `SELECT values FROM scope_settings WHERE tenant_id = ?::uuid AND key = ? FOR UPDATE`,
              [tenantUuid, req.key],
            );
            const before = prev?.values ?? {};
            const next = { ...before, ...req.values };
            await em.execute(
              `INSERT INTO scope_settings (tenant_id, key, values, updated_at)
             VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, now())
             ON CONFLICT (tenant_id, key) DO UPDATE SET values = EXCLUDED.values, updated_at = now()`,
              [req.key, JSON.stringify(next)],
            );
            return { before, next };
          });
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
            target: { type: "settings", id: req.key, label: req.key },
            changes: Object.keys(req.values).map((k) => ({
              field: k,
              before: (out.before[k] ?? null) as never,
              after: (out.next[k] ?? null) as never,
              class: "public" as const,
            })),
            idempotencyKey: req.idempotencyKey,
          });
          return { key: req.key, values: out.next };
        },
      );
    }),
);
