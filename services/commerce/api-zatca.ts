import {
  buildZatcaInvoice,
  taxRegimeFor,
  zatcaReadiness,
  ZATCA_FIRST_PIH,
  type TaxRegime,
  type ZatcaAddress,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { tenancy } from "~encore/clients";
import { api, APIError, type Header, type Query } from "encore.dev/api";

import { guard } from "../lib/errors";
import { zatcaProfile, zatcaSeller, type ZatcaProfileJson } from "./billing";
import { InvoiceRow, OrderRow } from "./entities";
import { resolveIssuer } from "./issuer";
import { tenantRoot, userActor, writeOp } from "./op";
import { loadSettings } from "./settings";
import { holds, me, read, staff } from "./shared";
import type { ZatcaDataWire, ZatcaPreviewWire } from "./wire";

/*
 * KSA ZATCA (FATOORA): the invoice data model + QR TLV (tags 1–5) for invoices issued by a Saudi
 * entity, the per-entity profile (national address, invoice prefix, counter, hash chain) and a
 * preview. Phase 2 signing + clearance need a CSID certificate — an application secret a human
 * onboards; not built here.
 */

/** `GET /commerce/admin/zatca/preview` — the stored ZATCA data for an invoice, or a fresh build. */
export const zatcaPreview = api(
  { expose: true, auth: true, method: "GET", path: "/commerce/admin/zatca/preview" },
  async (req: {
    invoiceId?: Query<"invoiceId">;
    orderId?: Query<"orderId">;
  }): Promise<ZatcaPreviewWire> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      return read(a, async (em) => {
        let invoiceId = req.invoiceId;
        if (!invoiceId && req.orderId) {
          const o = await em.findOne(OrderRow, { id: req.orderId as never });
          invoiceId = o?.invoiceId ?? undefined;
        }
        if (!invoiceId) throw APIError.invalidArgument("Give an invoice or an order");
        fromPublicId("invoice", invoiceId);
        const inv = await em.findOne(InvoiceRow, { id: invoiceId as never });
        if (!inv) throw APIError.notFound("invoice not found");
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
  { expose: true, auth: true, method: "PUT", path: "/commerce/admin/zatca/profiles/:entityId" },
  async (
    req: ZatcaProfileRequest,
  ): Promise<{ entityId: string; profile: ZatcaProfileJson; nextIcv: number; missing: string[] }> =>
    guard(async () => {
      const a = me();
      staff(a, "tax.manage");
      fromPublicId("entity", req.entityId);
      if (!/^[A-Z0-9]{2,6}$/.test(req.invoicePrefix))
        throw APIError.invalidArgument("Invoice prefix: 2–6 capital letters or digits");
      if (req.address.country !== "SA")
        throw APIError.invalidArgument("A Saudi national address is required");
      const ent = (await tenancy.invoicingMap()).entities.find((e) => e.id === req.entityId);
      if (!ent) throw APIError.notFound("business entity not found");
      if (taxRegimeFor(ent.country).eInvoicing !== "zatca")
        throw APIError.failedPrecondition("ZATCA applies to Saudi entities only");
      return writeOp(
        userActor(a),
        { op: "updateZatcaProfile", key: req.idempotencyKey, request: req },
        async (tx) => {
          const profile: ZatcaProfileJson = {
            enabled: req.enabled,
            defaultKind: req.defaultKind,
            address: req.address,
            invoicePrefix: req.invoicePrefix,
            onboarding: req.onboarding,
          };
          await tx.em.execute(
            `INSERT INTO zatca_profiles (tenant_id, entity_id, profile, icv, last_hash, updated_at)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, 1, ?, now())
           ON CONFLICT (tenant_id, entity_id) DO UPDATE SET profile = EXCLUDED.profile, updated_at = now()`,
            [fromPublicId("entity", req.entityId), JSON.stringify(profile), ZATCA_FIRST_PIH],
          );
          const tenantUuid = fromPublicId("tenant", tx.tenantID);
          const found = await zatcaProfile(tx.em, tenantUuid, req.entityId);
          await tx.audit({
            action: "settings.updated",
            scopePath: await tenantRoot(tx),
            target: { type: "settings", id: req.entityId, label: "ZATCA profile" },
            changes: [
              { field: "enabled", after: req.enabled, class: "public" },
              { field: "onboarding", after: req.onboarding, class: "public" },
            ],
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
  can: { edit: boolean };
}

/**
 * `GET /commerce/admin/invoicing` — Settings › Invoicing & tax: each business entity (tenancy;
 * tax numbers masked there) with its regime and ZATCA profile (here), the entity each
 * organization / branch invoices through, and the numbering. Console staff with
 * `finance.manage`; `can.edit` = `tax.manage`.
 */
export const invoicingSettings = api(
  { expose: true, auth: true, method: "GET", path: "/commerce/admin/invoicing" },
  async (): Promise<InvoicingSettingsViewWire> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      return invoicingView(a);
    }),
);

async function invoicingView(a: ReturnType<typeof me>): Promise<InvoicingSettingsViewWire> {
  const map = await tenancy.invoicingMap();
  const { profiles, numbering } = await read(a, async (em) => {
    const tenantUuid = fromPublicId("tenant", a.tenantID);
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
      numbering: (await loadSettings(em)).numbering,
    };
  });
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
              onboarding: p.onboarding,
            }
          : null,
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
    can: { edit: holds(a, "tax.manage") },
  };
}

/** The national-address part of ZATCA readiness (the seller identity part is tenancy's). */
const addressMissing = (address: ZatcaAddress | null) =>
  zatcaReadiness({ name: "-", vatNumber: KSA_VAT_SAMPLE, crNumber: "-", address });
/** A well-formed KSA VAT number — stands in for the seller's so only address gaps are reported. */
const KSA_VAT_SAMPLE = "300000000000003";
