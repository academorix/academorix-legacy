import {
  buildZatcaInvoice,
  isKsaVatNumber,
  taxRegimeFor,
  zatcaReadiness,
  ZATCA_FIRST_PIH,
  type TaxRegime,
  type ZatcaAddress,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { randomUUID } from "node:crypto";
import { tenancy } from "~encore/clients";
import { api, type Header, type Query } from "encore.dev/api";

import { guard, coded } from "#lib/errors";
import {
  zatcaProfile,
  zatcaSeller,
  type ZatcaProfileJson,
} from "../../billing/functions/billing.function";
import { InvoiceRow, OrderRow } from "../../../database/entities/entities";
import { resolveIssuer } from "../services/issuer.service";
import { tenantRoot, userActor, writeOp } from "../services/op.service";
import { withRegistryNumbering } from "../services/numbering.service";
import { loadSettings } from "../../settings/functions/settings.function";
import { holds, me, read, staff } from "../services/shared.service";
import type { ZatcaDataWire, ZatcaPreviewWire } from "../functions/wire.function";
import { credentialsSummary, loadCredentials } from "../../zatca/services/credentials.service";
import { onboard } from "../../zatca/services/einvoice.service";
import { fatoora, fatooraEnv, messagesOf } from "../../zatca/services/fatoora.service";
import { signInvoice } from "../../zatca/functions/ubl.function";
import { gate } from "../functions/gate.function";

/*
 * KSA ZATCA (FATOORA): the invoice data model + QR TLV for invoices issued by a Saudi entity,
 * the per-entity profile (national address, invoice prefix, counter, hash chain), a preview, and
 * Phase 2: CSID onboarding with the OTP the owner generates in the Fatoora portal, the
 * clearance / reporting queue (zatca/einvoice.ts) and, outside production, a sandbox check.
 * Credentials are sealed server-side (zatca/credentials.ts) and never leave it.
 */

/** `GET /commerce/admin/zatca/preview` — the stored ZATCA data for an invoice, or a fresh build. */
export const zatcaPreview = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/zatca/preview",
  },
  async (req: {
    invoiceId?: Query<"invoiceId">;
    orderId?: Query<"orderId">;
  }): Promise<ZatcaPreviewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "finance.manage");
      return read(a, async (em) => {
        let invoiceId = req.invoiceId;
        if (!invoiceId && req.orderId) {
          const o = await em.findOne(OrderRow, { id: req.orderId as never });
          invoiceId = o?.invoiceId ?? undefined;
        }
        if (!invoiceId)
          throw coded.invalidArgument(
            "commerce_give_invoice_or_order",
            "Give an invoice or an order",
          );
        fromPublicId("invoice", invoiceId);
        const inv = await em.findOne(InvoiceRow, { id: invoiceId as never });
        if (!inv) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
        const s = await loadSettings(em);
        const issuer = await resolveIssuer(userActor(a), inv.scopeId, s.currency);
        if (issuer.regime.eInvoicing !== "zatca" || !issuer.entity)
          return {
            ready: false,
            missing: ["The issuing entity isn't a Saudi (ZATCA) entity"],
            data: null,
          };
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const found = await zatcaProfile(em, tenantUuid, issuer.entity.id);
        const seller = zatcaSeller(issuer, found?.profile ?? null);
        const stored = inv.zatca as unknown as (ZatcaDataWire & { readiness?: string[] }) | null;
        const data =
          stored ??
          (buildZatcaInvoice({
            uuid: fromPublicId("invoice", inv.id),
            number: inv.number,
            kind: found?.profile.defaultKind ?? "simplified",
            typeCode: 388,
            issuedAt: inv.createdAt.toISOString(),
            icv: found?.icv ?? 1,
            previousInvoiceHash: found?.lastHash ?? ZATCA_FIRST_PIH,
            currency: inv.currency,
            seller,
            buyer: null,
            rateBps: inv.rateBps,
            lines: inv.lines.map((l) => ({
              name: l.description,
              quantity: l.quantity,
              unitMinor: l.unitMinor,
              discountMinor: l.discountMinor,
              netMinor: l.netMinor,
              taxMinor: l.taxMinor,
            })),
          }) as unknown as ZatcaDataWire);
        const missing = zatcaReadiness(seller);
        const { readiness: _r, ...clean } = data as ZatcaDataWire & { readiness?: string[] };
        return { ready: missing.length === 0, missing, data: clean };
      });
    }),
);

interface ZatcaProfileRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  entityId: string;
  enabled: boolean;
  defaultKind: "simplified" | "standard";
  address: ZatcaAddress;
  invoicePrefix: string;
  onboarding: "not_started" | "compliance_csid" | "production_csid";
}

/** `PUT /commerce/admin/zatca/profiles/:entityId` — tax.manage. The counter + hash chain are server-owned. */
export const updateZatcaProfile = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/admin/zatca/profiles/:entityId",
  },
  async (
    req: ZatcaProfileRequest,
  ): Promise<{ entityId: string; profile: ZatcaProfileJson; nextIcv: number; missing: string[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "tax.manage");
      fromPublicId("entity", req.entityId);
      if (!/^[A-Z0-9]{2,6}$/.test(req.invoicePrefix))
        throw coded.invalidArgument(
          "commerce_invoice_prefix_2_6_capital_letters",
          "Invoice prefix: 2–6 capital letters or digits",
        );
      if (req.address.country !== "SA")
        throw coded.invalidArgument(
          "commerce_saudi_national_address_is_required",
          "A Saudi national address is required",
        );
      const ent = (await tenancy.invoicingMap()).entities.find((e) => e.id === req.entityId);
      if (!ent)
        throw coded.notFound("commerce_business_entity_not_found", "business entity not found");
      if (taxRegimeFor(ent.country).eInvoicing !== "zatca")
        throw coded.failedPrecondition(
          "commerce_zatca_applies_to_saudi_entities_only",
          "ZATCA applies to Saudi entities only",
        );
      return writeOp(
        userActor(a),
        { op: "updateZatcaProfile", key: req.idempotencyKey, request: req },
        async (tx) => {
          const tenantUuid = fromPublicId("tenant", tx.tenantID);
          const before = await zatcaProfile(tx.em, tenantUuid, req.entityId);
          const profile: ZatcaProfileJson = {
            enabled: req.enabled,
            defaultKind: req.defaultKind,
            address: req.address,
            invoicePrefix: req.invoicePrefix,
            // Server-owned since Phase 2: only onboarding (the OTP flow) moves it.
            onboarding: before?.profile.onboarding ?? "not_started",
          };
          await tx.em.execute(
            `INSERT INTO zatca_profiles (tenant_id, entity_id, profile, icv, last_hash, updated_at)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, 1, ?, now())
           ON CONFLICT (tenant_id, entity_id) DO UPDATE SET profile = EXCLUDED.profile, updated_at = now()`,
            [fromPublicId("entity", req.entityId), JSON.stringify(profile), ZATCA_FIRST_PIH],
          );
          const found = await zatcaProfile(tx.em, tenantUuid, req.entityId);
          await tx.audit({
            action: "settings.updated",
            scopePath: await tenantRoot(tx),
            target: { type: "settings", id: req.entityId, label: "ZATCA profile" },
            changes: [{ field: "enabled", after: req.enabled, class: "public" }],
          });
          return {
            entityId: req.entityId,
            profile,
            nextIcv: found?.icv ?? 1,
            missing: zatcaReadiness({
              name: "x",
              vatNumber: "300000000000003",
              crNumber: "x",
              address: req.address,
            }),
          };
        },
      );
    }),
);

// --- Invoicing & tax settings ---------------------------------------------------------------------

export interface ZatcaProfileViewWire {
  entityId: string;
  enabled: boolean;
  defaultKind: "simplified" | "standard";
  address: ZatcaAddress;
  invoicePrefix: string;
  nextIcv: number;
  onboarding: "not_started" | "compliance_csid" | "production_csid";
}

export interface InvoicingEntityViewWire {
  entity: {
    id: string;
    legalName: string;
    country: string;
    type: string;
    status: string;
    assignedScopeIds: string[];
  };
  vatNumberMasked: string;
  crNumberMasked: string;
  regime: TaxRegime;
  missing: string[];
  zatca: ZatcaProfileViewWire | null;
  zatcaMissing: string[];
  /** Phase 2 CSID for this deployment's Fatoora environment (stage facts only, no secrets). */
  zatcaCsid: ZatcaCsidViewWire | null;
}

export interface ZatcaCsidViewWire {
  /** fake (local / test) · sandbox (non-prod) · production. */
  environment: string;
  issuedAt: string;
  expiresAt: string;
  checks: { document: string; status: string }[];
}

export interface InvoicingSettingsViewWire {
  entities: InvoicingEntityViewWire[];
  scopes: {
    scopeId: string;
    name: string;
    kind: string;
    depth: number;
    entityId: string | null;
    inheritedFrom: string | null;
    regime: TaxRegime | null;
  }[];
  numbering: { invoicePrefix: string; creditNotePrefix: string; orderPrefix: string };
  /** The Fatoora environment onboarding talks to here. */
  zatcaEnvironment: string;
  /** Clearance / reporting queue counts by status. */
  zatcaSubmissions: Record<string, number>;
  can: { edit: boolean };
}

/**
 * `GET /commerce/admin/invoicing` — Settings › Invoicing & tax: each business entity (tenancy;
 * tax numbers masked there) with its regime and ZATCA profile (here), the entity each
 * organization / branch invoices through, and the numbering. Console staff with
 * `finance.manage`; `can.edit` = `tax.manage`.
 */
export const invoicingSettings = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/invoicing" },
  async (): Promise<InvoicingSettingsViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "finance.manage");
      return invoicingView(a);
    }),
);

async function invoicingView(a: ReturnType<typeof me>): Promise<InvoicingSettingsViewWire> {
  const map = await tenancy.invoicingMap();
  const { profiles, legacy, csids, queue } = await read(a, async (em) => {
    const tenantUuid = fromPublicId("tenant", a.tenantID);
    const counts = await em.execute<{ status: string; n: string }[]>(
      `SELECT status, count(*)::text AS n FROM zatca_submissions WHERE tenant_id = ?::uuid GROUP BY status`,
      [tenantUuid],
    );
    const sums = new Map<string, ZatcaCsidViewWire>();
    for (const e of map.entities) {
      const c = await credentialsSummary(em, e.id);
      if (c && c.environment === fatooraEnv()) sums.set(e.id, c);
    }
    const rows = await em.execute<{ entity_id: string; profile: ZatcaProfileJson; icv: string }[]>(
      `SELECT entity_id::text AS entity_id, profile, icv::text AS icv FROM zatca_profiles WHERE tenant_id = ?::uuid`,
      [tenantUuid],
    );
    return {
      profiles: new Map(
        rows.map((r) => [
          toPublicId("entity", r.entity_id),
          { ...r.profile, nextIcv: Number(r.icv) },
        ]),
      ),
      legacy: await loadSettings(em),
      csids: sums,
      queue: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])),
    };
  });
  const { numbering } = await withRegistryNumbering(userActor(a), legacy);
  const regimeOf = new Map(map.entities.map((e) => [e.id, taxRegimeFor(e.country)]));
  return {
    entities: map.entities.map((e) => {
      const regime = regimeOf.get(e.id) ?? taxRegimeFor(e.country);
      const p = profiles.get(e.id);
      return {
        entity: {
          id: e.id,
          legalName: e.legalName,
          country: e.country,
          type: e.type,
          status: e.status,
          assignedScopeIds: e.assignedScopeIds,
        },
        vatNumberMasked: e.vatNumberMasked,
        crNumberMasked: e.crNumberMasked,
        regime,
        missing: e.missing,
        zatca: p
          ? {
              entityId: e.id,
              enabled: p.enabled,
              defaultKind: p.defaultKind,
              address: p.address,
              invoicePrefix: p.invoicePrefix,
              nextIcv: p.nextIcv,
              onboarding: csids.has(e.id) ? "production_csid" : "not_started",
            }
          : null,
        zatcaCsid: csids.get(e.id) ?? null,
        zatcaMissing:
          regime.eInvoicing === "zatca"
            ? [...e.zatcaIdentityMissing, ...addressMissing(p?.address ?? null)]
            : [],
      };
    }),
    scopes: map.scopes.map((s) => ({
      ...s,
      regime: s.entityId ? (regimeOf.get(s.entityId) ?? null) : null,
    })),
    numbering: { ...numbering },
    zatcaEnvironment: fatooraEnv(),
    zatcaSubmissions: queue,
    can: { edit: holds(a, "tax.manage") },
  };
}

/** The national-address part of ZATCA readiness (the seller identity part is tenancy's). */
const addressMissing = (address: ZatcaAddress | null) =>
  zatcaReadiness({ name: "-", vatNumber: KSA_VAT_SAMPLE, crNumber: "-", address });
/** A well-formed KSA VAT number — stands in for the seller's so only address gaps are reported. */
const KSA_VAT_SAMPLE = "300000000000003";

// --- Phase 2: onboarding, queue, sandbox check --------------------------------------------------

/** The entity's seller identity (full VAT / CR from tenancy, address from the profile). */
async function sellerOf(a: ReturnType<typeof me>, entityId: string) {
  fromPublicId("entity", entityId);
  const ent = (await tenancy.invoicingMap()).entities.find((e) => e.id === entityId);
  if (!ent) throw coded.notFound("commerce_business_entity_not_found", "business entity not found");
  if (taxRegimeFor(ent.country).eInvoicing !== "zatca")
    throw coded.failedPrecondition(
      "commerce_zatca_applies_to_saudi_entities_only",
      "ZATCA applies to Saudi entities only",
    );
  const scopeId = ent.assignedScopeIds[0];
  if (!scopeId)
    throw coded.failedPrecondition(
      "commerce_assign_entity_to_organization",
      "Assign the entity to an organization or branch first",
    );
  const issuer = await resolveIssuer(userActor(a), scopeId, "SAR");
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const found = await read(a, (em) => zatcaProfile(em, tenantUuid, entityId));
  const seller = zatcaSeller(issuer, found?.profile ?? null);
  return { ent, seller, profile: found };
}

interface OnboardZatcaRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  entityId: string;
  /** The 6-digit OTP from the Fatoora portal (single use, short-lived). Never stored or logged. */
  otp: string;
}

/**
 * `POST /commerce/admin/zatca/onboarding/:entityId` — tax.manage. Onboards the entity's EGS unit:
 * key + CSR → compliance CSID (the OTP) → the compliance sample checks → production CSID, sealed
 * at rest. Answers the Invoicing & tax view. A repeated Idempotency-Key answers without calling
 * ZATCA again; a new run (renewal) replaces the credentials.
 */
export const onboardZatca = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/zatca/onboarding/:entityId",
    tags: ["financial"],
    sensitive: true,
  },
  async (req: OnboardZatcaRequest): Promise<InvoicingSettingsViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "tax.manage");
      if (!req.idempotencyKey)
        throw coded.invalidArgument(
          "idempotency_key_required",
          "Idempotency-Key header is required",
        );
      const done = await read(a, (em) =>
        em.execute<{ key: string }[]>(
          `SELECT key FROM financial_idempotency
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND op = 'onboardZatca' AND key = ?`,
          [req.idempotencyKey],
        ),
      );
      if (done.length) return invoicingView(a);
      const { ent, seller } = await sellerOf(a, req.entityId);
      const missing = zatcaReadiness(seller);
      if (!isKsaVatNumber(seller.vatNumber) || missing.length)
        throw coded.failedPrecondition(
          "commerce_complete_zatca_details_first",
          `Complete the ZATCA details first: ${missing.join(", ")}`,
        );
      await onboard(
        {
          tenantId: a.tenantID,
          entityId: req.entityId,
          otp: req.otp,
          seller,
          unitName: ent.legalName,
          industry: "Sports academy",
          onboardedByUserId: a.userID,
        },
        (persist) =>
          writeOp(
            userActor(a),
            { op: "onboardZatca", key: req.idempotencyKey, request: { entityId: req.entityId } },
            async (tx) => {
              await persist(tx.em);
              await tx.audit({
                action: "settings.updated",
                scopePath: await tenantRoot(tx),
                target: { type: "settings", id: req.entityId, label: "ZATCA onboarding" },
                changes: [
                  { field: "zatcaCsid", after: "production", class: "public" },
                  { field: "environment", after: fatooraEnv(), class: "public" },
                ],
              });
              return true;
            },
          ).then(() => undefined),
      );
      return invoicingView(a);
    }),
);

export interface ZatcaSubmissionWire {
  documentId: string;
  documentKind: string;
  number: string;
  mode: string;
  status: string;
  attempts: number;
  nextAttemptAt: string;
  messages: string[];
  updatedAt: string;
}

/** `GET /commerce/admin/zatca/submissions` — finance.manage: the clearance / reporting queue (newest first). */
export const zatcaSubmissions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/zatca/submissions",
  },
  async (req: { status?: Query<"status"> }): Promise<{ submissions: ZatcaSubmissionWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "finance.manage");
      const rows = await read(a, (em) =>
        em.execute<
          {
            document_id: string;
            document_kind: string;
            number: string | null;
            mode: string;
            status: string;
            attempts: number;
            next_attempt_at: Date;
            messages: string[];
            updated_at: Date;
          }[]
        >(
          `SELECT s.document_id::text AS document_id, s.document_kind, COALESCE(i.number, c.number) AS number,
                  s.mode, s.status, s.attempts, s.next_attempt_at, s.messages, s.updated_at
             FROM zatca_submissions s
             LEFT JOIN invoices i ON i.tenant_id = s.tenant_id AND i.id = s.document_id
             LEFT JOIN credit_notes c ON c.tenant_id = s.tenant_id AND c.id = s.document_id
            WHERE s.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND (?::text IS NULL OR s.status = ?)
            ORDER BY s.updated_at DESC LIMIT 100`,
          [req.status ?? null, req.status ?? null],
        ),
      );
      return {
        submissions: rows.map((r) => ({
          documentId: toPublicId(
            r.document_kind === "invoice" ? "invoice" : "creditNote",
            r.document_id,
          ),
          documentKind: r.document_kind,
          number: r.number ?? "",
          mode: r.mode,
          status: r.status,
          attempts: r.attempts,
          nextAttemptAt: new Date(r.next_attempt_at).toISOString(),
          messages: r.messages,
          updatedAt: new Date(r.updated_at).toISOString(),
        })),
      };
    }),
);

/**
 * `POST /commerce/admin/zatca/sandbox/:entityId` — tax.manage, NOT in production: sign a sample
 * simplified invoice with the entity's credentials and report it to the Fatoora sandbox (the
 * offline fake locally). Nothing is queued, numbered or chained.
 */
export const zatcaSandboxCheck = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/zatca/sandbox/:entityId",
  },
  async (req: {
    entityId: string;
  }): Promise<{ status: string; httpStatus: number; messages: string[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "tax.manage");
      if (fatooraEnv() === "production")
        throw coded.failedPrecondition(
          "commerce_sandbox_check_is_not_available",
          "The sandbox check isn't available in production",
        );
      const { seller } = await sellerOf(a, req.entityId);
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const creds = await read(a, (em) =>
        loadCredentials(em, tenantUuid, req.entityId, fatooraEnv()),
      );
      if (!creds)
        throw coded.failedPrecondition(
          "commerce_onboard_entity_with_zatca_first",
          "Onboard the entity with ZATCA first",
        );
      const data = buildZatcaInvoice({
        uuid: randomUUID(),
        number: "SANDBOX-1",
        kind: "simplified",
        typeCode: 388,
        issuedAt: new Date().toISOString(),
        icv: 1,
        previousInvoiceHash: ZATCA_FIRST_PIH,
        currency: "SAR",
        seller,
        buyer: null,
        rateBps: 1500,
        lines: [{ name: "Sandbox sample", quantity: 1, unitMinor: 10_000, discountMinor: 0 }],
      });
      const signed = signInvoice(data, {}, creds);
      const r = await fatoora().reporting(creds.csid, {
        invoiceHash: signed.invoiceHash,
        uuid: data.uuid,
        invoice: Buffer.from(signed.xml).toString("base64"),
      });
      return {
        status: r.body.reportingStatus ?? r.body.validationResults?.status ?? "UNKNOWN",
        httpStatus: r.status,
        messages: messagesOf(r.body),
      };
    }),
);
