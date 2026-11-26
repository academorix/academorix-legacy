import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { RequirementStatus, ReviewKey } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { commerce, safety, settings } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { coded } from "../../lib/errors";
import { ScopeRow, TenantRow } from "./entities";
import { getOrm } from "./orm";
import { planOf } from "./plans";
import {
  foundingAgreementDoc,
  type AcceptanceRecord,
  type FoundingAgreementDoc,
  type ItemRecord,
  type PayFactsLite,
  type RequirementsInput,
  type SafetyFactsLite,
} from "./requirements-view";

/*
 * Reading and writing the requirements tables (ACA-2165, migration 46). Raw SQL on the tenant's own
 * transaction (`withTenant`: RLS ENABLE + FORCE confines every statement, and each one also names the
 * academy); the reviewer's cross-academy reads are in requirements-ops.ts. Public ids leave this file:
 * `rqi_…` for an item, `fil_…` for a document. Nothing here reads a document's bytes or an identity
 * number beyond its last four characters.
 */

export const REQUIREMENT_DOCUMENT_PURPOSE = "requirement_document";
/** Most documents one item holds (also the table's CHECK). */
export const MAX_REQUIREMENT_FILES = 5;

export interface ItemDbRow {
  id: string;
  key: string;
  status: string;
  file_ids: string[] | null;
  number_last4: string | null;
  text: string | null;
  submitted_by: string | null;
  submitted_at: Date | null;
  decided_by: string | null;
  decided_at: Date | null;
  decision_reason: string | null;
  attempt: number;
}

/** The columns of `requirement_items` as `ItemDbRow` reads them (uuids as text). */
export const ITEM_COLUMNS = `id::text AS id, key, status, file_ids::text[] AS file_ids, number_last4, text,
  submitted_by::text AS submitted_by, submitted_at, decided_by::text AS decided_by, decided_at,
  decision_reason, attempt`;

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

export function toItemRecord(r: ItemDbRow): ItemRecord {
  return {
    itemId: toPublicId("requirementItem", r.id),
    key: r.key as ReviewKey,
    status: r.status as RequirementStatus,
    fileIds: (r.file_ids ?? []).map((u) => toPublicId("file", u)),
    numberLast4: r.number_last4,
    text: r.text,
    submittedAt: iso(r.submitted_at),
    decidedAt: iso(r.decided_at),
    decisionReason: r.decision_reason,
    attempt: Number(r.attempt),
  };
}

/** A Postgres uuid[] literal of public file ids. */
export const fileUuids = (ids: readonly string[]): string =>
  `{${ids.map((id) => fromPublicId("file", id)).join(",")}}`;

/** The academy's root scope path (the audit's scope), or "root" when it has none yet. */
export async function rootPathOf(em: EntityManager): Promise<string> {
  return (await em.findOne(ScopeRow, { parentId: null }))?.path ?? "root";
}

/**
 * The item row for (academy, key), created as `todo` on first use. Returns its uuid. Two racing
 * calls both end with the one row (`ON CONFLICT DO NOTHING`, then a read).
 */
export async function ensureItem(
  em: EntityManager,
  tenantUuid: string,
  key: ReviewKey,
): Promise<string> {
  const id = fromPublicId("requirementItem", newPublicId("requirementItem"));
  await em.execute(
    `INSERT INTO requirement_items (id, tenant_id, key) VALUES (?::uuid, ?::uuid, ?)
     ON CONFLICT (tenant_id, key) DO NOTHING`,
    [id, tenantUuid, key],
  );
  const [row] = await em.execute<{ id: string }[]>(
    `SELECT id::text AS id FROM requirement_items WHERE tenant_id = ?::uuid AND key = ?`,
    [tenantUuid, key],
  );
  return row!.id;
}

/** The founding agreement as the three platform settings say it; null while any is missing (fails closed). */
export async function foundingAgreementOf(tenantId: string): Promise<FoundingAgreementDoc | null> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "legal." });
    const value = (k: string) => entries.find((e) => e.key === k)?.value;
    return foundingAgreementDoc({
      version: value("legal.foundingAgreement.version"),
      sha256: value("legal.foundingAgreement.sha256"),
      path: value("legal.foundingAgreement.path"),
    });
  } catch {
    return null;
  }
}

/** Stripe's account state as the caller's academy has it; null when commerce can't answer. */
export async function payFactsOf(): Promise<PayFactsLite | null> {
  try {
    const p = await commerce.connectStatus();
    return { state: p.state, payoutsEnabled: p.payoutsEnabled, dueCount: p.currentlyDue.length };
  } catch {
    return null;
  }
}

/** Lead count and background checks from safety, as the caller; null when safety can't answer. */
export async function safetyFactsOf(): Promise<SafetyFactsLite | null> {
  try {
    return await safety.requirementFacts();
  } catch (e) {
    warn("tenancy: safety requirement facts not available", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
    return null;
  }
}

interface AcceptanceDbRow {
  kind: string;
  version: string;
  locale: string;
  document_sha256: string;
  signer_name: string;
  signer_role: string;
  accepted_at: Date;
  order_form: boolean;
}

/**
 * Everything the requirements page and the go-live gate need for the caller's academy, gathered once:
 * the stored items and acceptances (under the tenant's RLS), the plan's founding offer, the academy
 * kind, and the facts other services answer as the caller. `pay` may be passed by a caller that has
 * it already (readiness): `undefined` asks commerce, `null` is "commerce could not answer".
 */
export async function loadRequirementsInput(
  a: AuthData & { tenantID: string },
  pay?: PayFactsLite | null,
): Promise<RequirementsInput> {
  const orm = await getOrm();
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const tenant = await withGlobal(orm, async (em) => {
    const row = await em.findOne(TenantRow, { id: a.tenantID as never });
    if (!row) throw coded.notFound("tenancy_academy_not_found", "academy not found");
    return row;
  });
  const local = await withTenant(orm, a, async (em) => ({
    offer: (await planOf(em))?.offer ?? null,
    items: await em.execute<ItemDbRow[]>(
      `SELECT ${ITEM_COLUMNS} FROM requirement_items WHERE tenant_id = ?::uuid ORDER BY key`,
      [tenantUuid],
    ),
    acceptances: await em.execute<AcceptanceDbRow[]>(
      `SELECT kind, version, locale, document_sha256, signer_name, signer_role, accepted_at, order_form
         FROM agreement_acceptances WHERE tenant_id = ?::uuid ORDER BY accepted_at`,
      [tenantUuid],
    ),
  }));
  const [payFacts, safetyFacts, founding] = await Promise.all([
    pay === undefined ? payFactsOf() : Promise.resolve(pay),
    safetyFactsOf(),
    foundingAgreementOf(a.tenantID),
  ]);
  return {
    businessType: tenant.businessType,
    // Only an explicit false (set when an academy is founded) switches card payments off (readiness.ts).
    cardPayments: tenant.flags?.onlinePayments !== false,
    foundingOffer: local.offer != null,
    items: local.items.map(toItemRecord),
    acceptances: local.acceptances.map((r): AcceptanceRecord => ({
      kind: r.kind as AcceptanceRecord["kind"],
      version: r.version,
      locale: r.locale as AcceptanceRecord["locale"],
      documentSha256: r.document_sha256,
      signerName: r.signer_name,
      signerRole: r.signer_role,
      acceptedAt: new Date(r.accepted_at).toISOString(),
      orderForm: r.order_form,
    })),
    founding,
    pay: payFacts,
    safety: safetyFacts,
    verifiedAt: tenant.verifiedAt ? new Date(tenant.verifiedAt).toISOString() : null,
  };
}
