import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import {
  documentsInForce,
  isAcceptanceAuthority,
  isAcceptanceMethod,
  isAgreementKind,
  isLegalLocale,
  type LegalLocale,
  type RequirementStatus,
  type ReviewKey,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { commerce, safety, settings, verification } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { coded } from "#lib/errors";
import { ScopeRow, TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { planOf } from "../../tenancy/actions/plans.action";
import {
  foundingAgreementDoc,
  type AcceptanceRecord,
  type FoundingAgreementDoc,
  type ItemRecord,
  type PayFactsLite,
  type RegisterRowLite,
  type RequirementsInput,
  type SafetyFactsLite,
  registerRecords,
  signerNameProblem,
} from "../functions/requirements-view.function";

/*
 * Reading and writing the requirements tables (ACA-2165, migration 49). Raw SQL on the tenant's own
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

/** The academy's root scope path (the audit's scope), or "root" when it has none yet. */
export async function rootPathOf(em: EntityManager): Promise<string> {
  return (await em.findOne(ScopeRow, { parentId: null }))?.path ?? "root";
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

/**
 * The academy's current rows of the one requirements register (ACA-2586), as the caller; null when the
 * register can't answer. Null keeps the gate shut: no rows read means nothing is approved.
 */
export async function registerOf(): Promise<RegisterRowLite[] | null> {
  try {
    return (await verification.registerItems()).items;
  } catch (e) {
    warn("tenancy: the requirements register is not available", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
    return null;
  }
}

/**
 * How many of the academy's old ACA-2165 items are still here, waiting to be handed to the register
 * (requirements-adopt.ts). While there are any, the register does not hold everything the academy sent:
 * a read of it must not decide "verified", or a verified academy would lose its badge for hours.
 */
export async function legacyItemCount(a: AuthData & { tenantID: string }): Promise<number> {
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const [r] = await withTenant(await getOrm(), a, (em) =>
    em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM requirement_items WHERE tenant_id = ?::uuid`,
      [tenantUuid],
    ),
  );
  return Number(r?.n ?? 0);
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
  id: string;
  kind: string;
  version: string;
  locale: string;
  document_sha256: string;
  signer_user_id: string;
  signer_name: string;
  signer_role: string;
  method: string;
  authority: string;
  supersedes_version: string | null;
  accepted_at: Date;
  order_form: boolean;
}

/** The columns of `agreement_acceptances` as `AcceptanceDbRow` reads them (uuids as text). */
const ACCEPTANCE_COLUMNS = `id::text AS id, kind, version, locale, document_sha256,
  signer_user_id::text AS signer_user_id, signer_name, signer_role, method, authority,
  supersedes_version, accepted_at, order_form`;

/**
 * A stored acceptance with public ids and a UTC ISO time. The table's CHECKs allow only known words;
 * a row with any other is reported and left out rather than shown as something it is not.
 */
function toAcceptanceRecord(r: AcceptanceDbRow): AcceptanceRecord | null {
  if (
    !isAgreementKind(r.kind) ||
    !isLegalLocale(r.locale) ||
    !isAcceptanceMethod(r.method) ||
    !isAcceptanceAuthority(r.authority)
  ) {
    warn("tenancy: an agreement acceptance has an unknown word", { id: r.id });
    return null;
  }
  return {
    id: toPublicId("agreementAcceptance", r.id),
    kind: r.kind,
    version: r.version,
    locale: r.locale,
    documentSha256: r.document_sha256,
    signerUserId: toPublicId("user", r.signer_user_id),
    signerName: r.signer_name,
    signerRole: r.signer_role,
    method: r.method,
    authority: r.authority,
    supersedesVersion: r.supersedes_version,
    acceptedAt: new Date(r.accepted_at).toISOString(),
    orderForm: r.order_form,
  };
}

/**
 * Every acceptance the academy recorded, oldest first (the archive keeps older versions: the table is
 * append-only). Runs on the caller's tenant transaction (RLS) and names the academy too.
 */
export async function acceptancesOf(
  em: EntityManager,
  tenantUuid: string,
): Promise<AcceptanceRecord[]> {
  const rows = await em.execute<AcceptanceDbRow[]>(
    `SELECT ${ACCEPTANCE_COLUMNS} FROM agreement_acceptances
      WHERE tenant_id = ?::uuid ORDER BY accepted_at, id`,
    [tenantUuid],
  );
  return rows.map(toAcceptanceRecord).filter((r): r is AcceptanceRecord => r !== null);
}

/**
 * The founder's DPA acceptance at sign-up (T16, method `sign_up`), written in the founding transaction:
 * the DPA version in force, the text in the language the sign-up page showed (English when that
 * language has none), the founder, the name on their account and their role. Returns what was recorded,
 * or null when nothing was (a name that can't be a signer's, or a replayed sign-up); the academy record
 * keeps the version, time and founder either way (migration 65).
 */
export async function insertSignUpDpaAcceptance(
  em: EntityManager,
  input: {
    tenantId: string;
    userId: string;
    signerName: string;
    signerRole: string;
    locale: LegalLocale;
  },
): Promise<{ id: string; version: string; locale: LegalLocale; sha256: string } | null> {
  const cur = documentsInForce("dpa");
  const doc =
    cur?.documents.find((d) => d.locale === input.locale) ??
    cur?.documents.find((d) => d.locale === "en");
  const name = input.signerName.trim();
  if (!cur || !doc || signerNameProblem(name)) return null;
  const id = newPublicId("agreementAcceptance");
  const rows = await em.execute<{ id: string }[]>(
    `INSERT INTO agreement_acceptances
       (id, tenant_id, kind, version, locale, document_sha256, signer_user_id, signer_name, signer_role,
        order_form, method, authority, supersedes_version)
     VALUES (?::uuid, ?::uuid, 'dpa', ?, ?, ?, ?::uuid, ?, ?, false, 'sign_up', 'console_role', NULL)
     ON CONFLICT (tenant_id, kind, version) DO NOTHING
     RETURNING id::text AS id`,
    [
      fromPublicId("agreementAcceptance", id),
      fromPublicId("tenant", input.tenantId),
      cur.version,
      doc.locale,
      doc.sha256,
      fromPublicId("user", input.userId),
      name,
      input.signerRole,
    ],
  );
  return rows.length ? { id, version: cur.version, locale: doc.locale, sha256: doc.sha256 } : null;
}

/** One acceptance by its uuid, or null when the caller's academy has none with it (RLS + the academy). */
export async function acceptanceOf(
  em: EntityManager,
  tenantUuid: string,
  id: string,
): Promise<AcceptanceRecord | null> {
  const [row] = await em.execute<AcceptanceDbRow[]>(
    `SELECT ${ACCEPTANCE_COLUMNS} FROM agreement_acceptances
      WHERE tenant_id = ?::uuid AND id = ?::uuid`,
    [tenantUuid, id],
  );
  return row ? toAcceptanceRecord(row) : null;
}

/**
 * Everything the requirements page and the go-live gate need for the caller's academy, gathered once:
 * the recorded acceptances (under the tenant's RLS), the plan's founding offer, the academy kind, the
 * register's current rows (one read of the one register, ACA-2586) and the facts other services answer
 * as the caller. `pay` may be passed by a caller that has it already (readiness): `undefined` asks
 * commerce, `null` is "commerce could not answer". `light` reads only what "verified" needs (the kind,
 * the card-payments fact and the register): the verified badge is recomputed from it after a decision.
 */
export async function loadRequirementsInput(
  a: AuthData & { tenantID: string },
  pay?: PayFactsLite | null,
  light = false,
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
    acceptances: await acceptancesOf(em, tenantUuid),
  }));
  const [register, legacyLeft, payFacts, safetyFacts, founding] = await Promise.all([
    registerOf(),
    legacyItemCount(a),
    light ? Promise.resolve(null) : pay === undefined ? payFactsOf() : Promise.resolve(pay),
    light ? Promise.resolve(null) : safetyFactsOf(),
    light ? Promise.resolve(null) : foundingAgreementOf(a.tenantID),
  ]);
  const records = registerRecords(register ?? []);
  return {
    businessType: tenant.businessType,
    // Only an explicit false (set when an academy is founded) switches card payments off (readiness.ts).
    cardPayments: tenant.flags?.onlinePayments !== false,
    foundingOffer: local.offer != null,
    items: records.items,
    requests: records.requests,
    business: records.business,
    // Unknown while the academy still has old items: the register is not whole yet.
    registerKnown: register !== null && legacyLeft === 0,
    acceptances: local.acceptances,
    founding,
    pay: payFacts,
    safety: safetyFacts,
    verifiedAt: tenant.verifiedAt ? new Date(tenant.verifiedAt).toISOString() : null,
  };
}
