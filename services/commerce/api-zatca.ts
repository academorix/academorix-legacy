import {
  buildZatcaInvoice,
  zatcaReadiness,
  ZATCA_FIRST_PIH,
  type ZatcaAddress,
} from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import { api, APIError, type Header, type Query } from "encore.dev/api";

import { guard } from "../lib/errors";
import { zatcaProfile, zatcaSeller, type ZatcaProfileJson } from "./billing";
import { InvoiceRow, OrderRow } from "./entities";
import { resolveIssuer } from "./issuer";
import { tenantRoot, userActor, writeOp } from "./op";
import { loadSettings } from "./settings";
import { me, read, staff } from "./shared";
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
        const found = await zatcaProfile(em, issuer.entity.id);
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
          const found = await zatcaProfile(tx.em, req.entityId);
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
