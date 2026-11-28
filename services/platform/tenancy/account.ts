import {
  isValidIban,
  maskIban,
  missingTaxDetails,
  normalizeIban,
  normaliseVatNumber,
  vatNumberValid,
  localDateIn,
  timezoneForCountry,
  vatRegistrable,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, APIError, ErrCode, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import type { EntityManager } from "@mikro-orm/postgresql";
import { files, settings } from "~encore/clients";

import { recordAudit } from "./audit-publish";
import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard, withCode } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import { AccountRow, BusinessEntityRow, TenantRow, type BusinessEntity } from "./entities";
import { legacySettingsDeleteOn } from "../../lib/legacy-settings";
import { getOrm } from "./orm";
import { pageSettingKey, SETTINGS_PAGES, type SettingsPage } from "./settings";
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
    vatStatus: (e.vatStatus ?? "unconfirmed") as "unconfirmed",
    vatEffectiveFrom: e.vatEffectiveFrom ? String(e.vatEffectiveFrom).slice(0, 10) : null,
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
    throw coded.invalidArgument(
      "tenancy_entity_holds_at_most_documents",
      `an entity holds at most ${MAX_ENTITY_DOCUMENTS} documents`,
    );
  const known = new Map(prev.map((d) => [d.id, d]));
  const fresh = wanted.filter((id) => !known.has(id));
  if (fresh.length) {
    const { files: info } = await files.fileInfo({ fileIds: fresh });
    if (info.length !== fresh.length || info.some((f) => f.purpose !== "entity_document"))
      throw coded.invalidArgument(
        "tenancy_documents_must_be_uploaded_entity_documents",
        "documents must be uploaded entity documents",
      );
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
  if (!acc) throw coded.notFound("tenancy_account_not_found", "account not found");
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
    // The field detail first, then the stable code (withCode keeps the fields already there).
    throw withCode(
      APIError.invalidArgument(
        VAT_FORMAT_HINT[country] ?? "The VAT number is not valid",
      ).withDetails({
        fields: [{ field: "vatNumber", message: VAT_FORMAT_HINT[country] ?? "not valid" }],
      }),
      "tenancy_vat_number_not_valid",
    );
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
  { expose: true, auth: true, method: "POST", path: "/account/entities", tags: ["financial"] },
  async (req: CreateEntityRequest): Promise<BusinessEntityWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      if (!req.legalName.trim())
        throw coded.invalidArgument("tenancy_legal_name_is_required", "legal name is required");
      if (!/^[A-Z]{2}$/.test(req.country))
        throw coded.invalidArgument(
          "tenancy_country_must_be_iso_3166_1",
          "country must be ISO 3166-1 alpha-2",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createBusinessEntity",
          key: req.idempotencyKey,
        },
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
              // A number given at creation is a registered entity (no effective date: always); no
              // number = unconfirmed until the owner answers (PUT /account/entities/:id/vat-status).
              vatStatus: checkedVatNumber(req.country, req.vatNumber)
                ? "registered"
                : "unconfirmed",
              vatEffectiveFrom: null,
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

interface SetVatStatusRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  status: "not_registered" | "registered";
  /** `registered` only: the tax number (valid for the country). Omit to keep the stored one. */
  vatNumber?: string | null;
  /** `registered` only: VAT applies to invoices issued on or after this day. Default: today in the academy's zone. */
  effectiveFrom?: string | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const maskTail = (n: string | null | undefined) => (n ? `…${n.slice(-4)}` : null);

/**
 * `PUT /account/entities/:id/vat-status` — the owner's answer to "Is this business registered for
 * VAT?" (`settings.tenant.edit`). `not_registered` ("Not registered yet") is a valid answer; `registered`
 * needs a valid number and takes an effective date (default today). Audited with who / when / before /
 * after; the tax number only as its last 4. Issued invoices never change.
 */
export const setEntityVatStatus = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/account/entities/:id/vat-status",
    tags: ["financial"],
  },
  async (req: SetVatStatusRequest): Promise<BusinessEntityWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      if (req.status !== "not_registered" && req.status !== "registered")
        throw coded.invalidArgument(
          "tenancy_status_is_not_registered_or_registered",
          "status is not_registered or registered",
        );
      if (req.effectiveFrom && !ISO.test(req.effectiveFrom))
        throw coded.invalidArgument(
          "tenancy_effective_date_must_be_yyyy_mm_dd",
          "The effective date must be YYYY-MM-DD",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setEntityVatStatus",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const e = await em.findOne(BusinessEntityRow, { id: req.id as never });
            if (!e)
              throw coded.notFound(
                "tenancy_business_entity_not_found",
                "business entity not found",
              );
            const before = {
              status: e.vatStatus ?? "unconfirmed",
              from: e.vatEffectiveFrom ? String(e.vatEffectiveFrom).slice(0, 10) : null,
              number: e.vatNumber ?? null,
            };
            if (req.status === "registered") {
              const number = checkedVatNumber(
                e.country,
                req.vatNumber !== undefined ? req.vatNumber : e.vatNumber,
              );
              if (!number)
                throw withCode(
                  APIError.invalidArgument("Add the tax number to register for VAT").withDetails({
                    fields: [{ field: "vatNumber", message: "required" }],
                  }),
                  "tenancy_add_tax_number_to_register_for_vat",
                );
              e.vatNumber = number;
              e.vatStatus = "registered";
              e.vatEffectiveFrom = (req.effectiveFrom ??
                localDateIn(new Date(), timezoneForCountry(e.country))) as never;
            } else {
              e.vatStatus = "not_registered";
              e.vatEffectiveFrom = null;
            }
            e.updatedAt = new Date();
            await em.flush();
            return { e, before };
          });
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: a.grantedPaths[0] ?? "root",
            target: { type: "settings", id: out.e.id, label: out.e.legalName },
            changes: [
              {
                field: "vatStatus",
                before: out.before.status,
                after: out.e.vatStatus,
                class: "public",
              },
              {
                field: "vatEffectiveFrom",
                before: out.before.from,
                after: out.e.vatEffectiveFrom ? String(out.e.vatEffectiveFrom).slice(0, 10) : null,
                class: "public",
              },
              {
                field: "vatNumber",
                before: maskTail(out.before.number),
                after: maskTail(out.e.vatNumber),
                class: "internal",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return entityWire(out.e);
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
    /** With a new tax number: VAT applies to invoices issued on or after this day (default today). */
    vatEffectiveFrom?: string | null;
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
  {
    expose: true,
    auth: true,
    method: "PATCH",
    path: "/account/entities/:id",
    tags: ["financial"],
  },
  async (req: UpdateEntityRequest): Promise<BusinessEntityWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      // The create rules hold for an edit too (api-e2e, ACA-482: a patch stored country "xx").
      const { legalName, country } = req.patch;
      if (legalName !== undefined && !legalName.trim())
        throw coded.invalidArgument("tenancy_legal_name_is_required", "legal name is required");
      if (country !== undefined && !/^[A-Z]{2}$/.test(country))
        throw coded.invalidArgument(
          "tenancy_country_must_be_iso_3166_1",
          "country must be ISO 3166-1 alpha-2",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateBusinessEntity",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const orm = await getOrm();
          const { iban, documentIds, vatEffectiveFrom, ...rest } = req.patch;
          // Attached before the save (files is another service); a failed save leaves the files
          // owned by the entity but unlisted, which reads nothing new.
          const prevDocs =
            documentIds === undefined
              ? []
              : await withTenant(orm, a, async (em) => {
                  const e = await em.findOne(BusinessEntityRow, { id: req.id as never });
                  if (!e)
                    throw coded.notFound(
                      "tenancy_business_entity_not_found",
                      "business entity not found",
                    );
                  return e.documents ?? [];
                });
          const documents =
            documentIds === undefined
              ? undefined
              : await entityDocuments(prevDocs, documentIds, req.id);
          const saved = await withTenant(orm, a, async (em) => {
            const e = await em.findOne(BusinessEntityRow, { id: req.id as never });
            if (!e)
              throw coded.notFound(
                "tenancy_business_entity_not_found",
                "business entity not found",
              );
            const docsChanged =
              documents !== undefined &&
              documents.map((d) => d.id).join() !== (e.documents ?? []).map((d) => d.id).join();
            const next = iban === undefined ? undefined : iban ? normalizeIban(iban) : null;
            if (next && !isValidIban(next))
              throw coded.invalidArgument("tenancy_invalid_iban", "invalid IBAN");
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
            const numberBefore = e.vatNumber ?? null;
            em.assign(e, {
              ...rest,
              ...(next === undefined ? {} : { iban: next }),
              ...(documents === undefined ? {} : { documents }),
              updatedAt: new Date(),
            });
            // A tax number added or changed later is a registration, never a silent 0%: it makes the
            // entity registered from the given day (default today in the academy's zone). Clearing
            // the number of a registered entity makes it not registered.
            if ((e.vatNumber ?? null) !== numberBefore) {
              if (e.vatNumber && e.vatStatus !== "registered") {
                if (vatEffectiveFrom && !ISO.test(vatEffectiveFrom))
                  throw coded.invalidArgument(
                    "tenancy_effective_date_must_be_yyyy_mm_dd",
                    "The effective date must be YYYY-MM-DD",
                  );
                e.vatStatus = "registered";
                e.vatEffectiveFrom = (vatEffectiveFrom ??
                  localDateIn(new Date(), timezoneForCountry(e.country))) as never;
              } else if (!e.vatNumber && e.vatStatus === "registered") {
                e.vatStatus = "not_registered";
                e.vatEffectiveFrom = null;
              }
            }
            if (e.verificationStatus !== "unverified" && changed)
              e.verificationStatus = "unverified";
            if (
              e.status === "active" &&
              missingTaxDetails(e as Parameters<typeof missingTaxDetails>[0]).length &&
              req.patch.status === "active"
            )
              throw coded.failedPrecondition(
                "tenancy_missing",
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
        if (!e)
          throw coded.notFound("tenancy_business_entity_not_found", "business entity not found");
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
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "requestEntityVerification",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const orm = await getOrm();
          return withTenant(orm, a, async (em) => {
            const e = await em.findOne(BusinessEntityRow, { id: req.id as never });
            if (!e)
              throw coded.notFound(
                "tenancy_business_entity_not_found",
                "business entity not found",
              );
            const missing = missingTaxDetails(e as Parameters<typeof missingTaxDetails>[0]);
            if (!e.iban) missing.push("IBAN");
            if (!e.documents?.length) missing.push("Legal document");
            if (missing.length)
              throw coded.failedPrecondition("tenancy_missing", `missing ${missing.join(", ")}`);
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
        throw coded.invalidArgument(
          "tenancy_give_account_name_up_to_120",
          "give the account a name (up to 120 characters)",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "renameAccount",
          key: req.idempotencyKey,
        },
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

interface PageTarget {
  /** The Setting Key (`pages.<page>`). */
  settingKey: string;
  /** `tenant` | `node:<scp_…>` — where in the Settings Service the page document lives. */
  selector: string;
}

/** `<scopeId|tenant>:<page>` → the Setting Key and the scope it is stored at. */
function pageTarget(key: string): PageTarget {
  if (!SETTINGS_KEY.test(key))
    throw coded.invalidArgument(
      "tenancy_key_is_scopeid_tenant_page",
      "key is <scopeId|tenant>:<page>",
    );
  const [scopeId = "", page = ""] = key.split(":");
  if (!(SETTINGS_PAGES as readonly string[]).includes(page))
    throw coded.invalidArgument("tenancy_is_not_settings_page", `"${page}" is not a settings page`);
  const settingKey = pageSettingKey(page as SettingsPage);
  if (scopeId === "tenant") return { settingKey, selector: "tenant" };
  try {
    fromPublicId("scope", scopeId);
  } catch {
    throw coded.invalidArgument(
      "tenancy_key_is_scopeid_tenant_page",
      "key is <scopeId|tenant>:<page>",
    );
  }
  return { settingKey, selector: `node:${scopeId}` };
}

/** Tenants whose legacy rows are known to be moved (this process; the move is idempotent). */
const movedTenants = new Set<string>();

/**
 * The data move (row 2.8d): an academy's former `scope_settings` rows are copied into Setting
 * Values (`pages.<page>` at the academy or the node) on its first read or write, then deleted.
 * The copy leaves an equal value alone, so two requests racing move it once. A row of a page
 * that is not a coded settings page, of an unreadable scope id, or (while the delete is off) of a
 * node whose chain can't be read (archived, or gone) is dropped with a log line.
 */
async function moveLegacyPages(a: ReturnType<typeof tenantCaller>): Promise<void> {
  if (movedTenants.has(a.tenantID)) return;
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const orm = await getOrm();
  const rows = await withTenant(orm, a, (em) =>
    em.execute<{ key: string; values: Record<string, SettingsValue> }[]>(
      `SELECT key, values FROM scope_settings WHERE tenant_id = ?::uuid`,
      [tenantUuid],
    ),
  );
  if (rows.length) {
    const imports: {
      layer: "tenant" | "node";
      tenantId: string;
      nodeId?: string;
      key: string;
      value: Record<string, SettingsValue>;
    }[] = [];
    let dropped = 0;
    for (const r of rows) {
      try {
        const t = pageTarget(r.key);
        imports.push(
          t.selector === "tenant"
            ? { layer: "tenant", tenantId: a.tenantID, key: t.settingKey, value: r.values }
            : {
                layer: "node",
                tenantId: a.tenantID,
                nodeId: t.selector.slice("node:".length),
                key: t.settingKey,
                value: r.values,
              },
        );
      } catch {
        dropped++;
      }
    }
    // Launch batch G: the delete is off until the owner turns it on
    // (`platform.legacySettings.delete.enabled`). While it is off the rows stay, so only a page
    // nothing has been saved for yet (row version 0 at its own scope) is copied.
    const drop = await legacySettingsDeleteOn(
      (req) => settings.tenantValuesInternal(req),
      a.tenantID,
    );
    let copy = imports;
    if (!drop) {
      copy = [];
      for (const row of imports) {
        const selector = row.layer === "node" ? `node:${row.nodeId}` : "tenant";
        let saved: Awaited<ReturnType<typeof readPage>>;
        try {
          saved = await readPage({ settingKey: row.key, selector });
        } catch (e) {
          // A node that is archived (or under an archived ancestor) or gone has no chain to read:
          // its row is not copied, and the academy's other rows still move.
          if (
            e instanceof APIError &&
            (e.code === ErrCode.NotFound || e.code === ErrCode.InvalidArgument)
          ) {
            dropped++;
            continue;
          }
          throw e;
        }
        if (saved.version === 0) copy.push(row);
      }
    }
    if (copy.length) await settings.importLegacyOverrides({ rows: copy, actor: a.userID });
    if (dropped)
      warn("tenancy: legacy settings rows without a page or a readable scope were not moved", {
        dropped,
      });
    // Its own committed step: the import is already committed in settings, so a later rollback
    // must not bring the rows back (a re-read would import them over a value saved since).
    if (drop)
      await withTenant(orm, a, (em) =>
        em.execute(`DELETE FROM scope_settings WHERE tenant_id = ?::uuid`, [tenantUuid]),
      );
  }
  movedTenants.add(a.tenantID);
}

/**
 * The page document stored at exactly this scope (`{}` until saved) and its row version. A member's
 * own read (`withinGrants`) goes through the public read, which names a node only inside the
 * member's grants and answers not_found for any other (AGENTS.md rule 10, ACA-2645); the legacy
 * move and a save read as before (a save at a node outside the grants is refused by the write).
 */
async function readPage(target: PageTarget, opts: { withinGrants?: boolean } = {}) {
  const set = opts.withinGrants
    ? await settings.effective({ scope: target.selector })
    : await settings.effectiveInternal({ scope: target.selector });
  const entry = set.entries.find((e) => e.key === target.settingKey);
  const stored =
    entry?.overridden === true && entry.value !== null && typeof entry.value === "object";
  return {
    values: (stored ? entry.value : {}) as Record<string, SettingsValue>,
    version: entry?.rowVersion ?? 0,
  };
}

/** `GET /settings/:key` — a settings page's stored values (`{}` until saved). `settings.tenant.view`. */
export const scopeSettings = api(
  { expose: true, auth: true, method: "GET", path: "/settings/:key" },
  async ({ key }: { key: string }): Promise<ScopeSettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.view", null);
      const target = pageTarget(key);
      await moveLegacyPages(a);
      return { key, values: (await readPage(target, { withinGrants: true })).values };
    }),
);

/**
 * `PATCH /settings/:key` — merge `values` into the stored ones. `settings.tenant.edit`. The page
 * document is one Setting Value (`pages.<page>`): the Settings Service validates, audits and
 * publishes `settings-changed`; a concurrent save answers `aborted` (reload and retry).
 */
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
      const target = pageTarget(req.key);
      if (Object.keys(req.values).length > 200)
        throw coded.invalidArgument(
          "tenancy_too_many_settings_in_one_save",
          "too many settings in one save",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveScopeSettings",
          key: req.idempotencyKey,
        },
        async () => {
          await moveLegacyPages(a);
          const before = await readPage(target);
          const next = { ...before.values, ...req.values };
          await settings.putValue({
            idempotencyKey: req.idempotencyKey,
            scope: target.selector,
            key: target.settingKey,
            value: next,
            expectedVersion: before.version,
          });
          return { key: req.key, values: next };
        },
      );
    }),
);
