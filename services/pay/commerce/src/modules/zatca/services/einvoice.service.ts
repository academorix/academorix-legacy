import { coded } from "#lib/errors";
import {
  buildZatcaInvoice,
  ZATCA_FIRST_PIH,
  type ZatcaInvoiceData,
  type ZatcaParty,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { randomUUID } from "node:crypto";

import { getOrm } from "../../../database/orm";
import {
  buildCsr,
  csrForFatoora,
  newEgsKey,
  type loadKey,
  certFacts,
  certFromToken,
} from "../functions/crypto.function";
import { loadCredentials, storeCredentials, type EgsCredentials } from "./credentials.service";
import { fatoora, fatooraEnv, messagesOf, type Csid, type FatooraDoc } from "./fatoora.service";
import { signInvoice, type SignedInvoice } from "../functions/ubl.function";

/*
 * ZATCA Phase 2 flows over the pieces in this folder:
 *
 *  onboard   OTP (from the Fatoora portal) → key + CSR → compliance CSID → the six compliance
 *            sample documents (standard / simplified × invoice / credit / debit) → production
 *            CSID → credentials sealed. The hash chain restarts at the first-invoice PIH.
 *  stamp     at issue time, when the entity is onboarded and enabled: sign the document, put
 *            the Phase 2 QR (tags 1–9) on it, queue it for clearance (standard, B2B) or
 *            reporting (simplified, B2C).
 *  submit    the queue (cron): clearance / reporting with retries and backoff; 400 = rejected
 *            (terminal, shown in the console), 5xx / 429 / network = retried, then failed.
 */

const env = () => fatooraEnv();
const docOf = (s: {
  invoice_uuid: string;
  invoice_hash: string;
  signed_xml: string;
}): FatooraDoc => ({
  invoiceHash: s.invoice_hash,
  uuid: s.invoice_uuid,
  invoice: Buffer.from(s.signed_xml, "utf8").toString("base64"),
});

// --- onboarding ---------------------------------------------------------------------------------

export interface OnboardInput {
  tenantId: string;
  entityId: string;
  otp: string;
  seller: ZatcaParty;
  /** Branch / unit name for the CSR (OU) and the EGS common name. */
  unitName: string;
  industry: string;
  onboardedByUserId: string | null;
}

const SAMPLE_BUYER: ZatcaParty = {
  name: "Compliance Sample Buyer",
  vatNumber: "399999999900003",
  crNumber: null,
  address: {
    street: "Prince Sultan",
    buildingNumber: "2322",
    district: "Al-Murabba",
    city: "Riyadh",
    postalCode: "23333",
    country: "SA",
  },
};

/** The six documents ZATCA's compliance step needs, signed with the compliance certificate. */
function complianceSamples(
  seller: ZatcaParty,
  signer: { key: ReturnType<typeof loadKey>; cert: ReturnType<typeof certFacts> },
) {
  const out: { document: string; doc: FatooraDoc }[] = [];
  let pih = ZATCA_FIRST_PIH;
  let icv = 1;
  for (const kind of ["standard", "simplified"] as const)
    for (const typeCode of [388, 381, 383] as const) {
      const data = buildZatcaInvoice({
        uuid: randomUUID(),
        number: `CMP-${icv}`,
        kind,
        typeCode,
        issuedAt: new Date().toISOString(),
        icv,
        previousInvoiceHash: pih,
        currency: "SAR",
        seller,
        buyer: kind === "standard" ? SAMPLE_BUYER : null,
        billingReference:
          typeCode === 388 ? null : { invoiceNumber: "CMP-1", reason: "Compliance sample" },
        rateBps: 1500,
        lines: [{ name: "Training session", quantity: 1, unitMinor: 10_000, discountMinor: 0 }],
      });
      const s = signInvoice(data, { buyer: data.buyer }, signer);
      out.push({
        document: `${kind}_${typeCode}`,
        doc: {
          invoiceHash: s.invoiceHash,
          uuid: data.uuid,
          invoice: Buffer.from(s.xml).toString("base64"),
        },
      });
      pih = s.invoiceHash;
      icv += 1;
    }
  return out;
}

const csidOf = (body: { binarySecurityToken?: string; secret?: string }): Csid | null =>
  body.binarySecurityToken && body.secret
    ? { token: body.binarySecurityToken, secret: body.secret }
    : null;

/** Run onboarding against Fatoora, then store the credentials (in the caller's tenant tx `store`). */
export async function onboard(
  input: OnboardInput,
  store: (fn: (em: EntityManager) => Promise<void>) => Promise<void>,
): Promise<{
  checks: { document: string; status: string }[];
  expiresAt: string;
  environment: string;
}> {
  if (!/^\d{6}$/.test(input.otp))
    throw coded.invalidArgument(
      "commerce_enter_6_digit_otp",
      "Enter the 6-digit OTP from the Fatoora portal",
    );
  if (!input.seller.vatNumber)
    throw coded.failedPrecondition(
      "commerce_entity_needs_its_vat_number_first",
      "The entity needs its VAT number first",
    );
  const api = fatoora();
  const e = env();
  const { key, privateKeyPem } = newEgsKey();
  const egsSerial = `1-Academorix|2-Console|3-${randomUUID()}`;
  const csr = buildCsr(
    key,
    {
      commonName: `EGS-${input.entityId}`.slice(0, 64),
      organization: input.seller.name.slice(0, 64),
      organizationUnit: input.unitName.slice(0, 64) || input.seller.name.slice(0, 64),
      egsSerial,
      vatNumber: input.seller.vatNumber,
      invoiceTypes: "1100",
      location: input.seller.address
        ? `${input.seller.address.buildingNumber} ${input.seller.address.street}, ${input.seller.address.city}`
        : "SA",
      industry: input.industry,
    },
    e === "fake" ? "sandbox" : e,
  );
  const compliance = await api.complianceCsid(csrForFatoora(csr), input.otp);
  const cCsid = csidOf(compliance.body);
  if (compliance.status !== 200 || !cCsid || !compliance.body.requestID)
    throw coded.failedPrecondition(
      "commerce_zatca_onboarding_refused",
      `ZATCA refused the onboarding request: ${messagesOf(compliance.body).join("; ") || `HTTP ${compliance.status}`}`,
    );
  const signer = { key, cert: certFacts(certFromToken(cCsid.token)) };
  const checks: { document: string; status: string }[] = [];
  for (const s of complianceSamples(input.seller, signer)) {
    const r = await api.complianceInvoice(cCsid, s.doc);
    const status = r.body.validationResults?.status ?? (r.status === 200 ? "PASS" : "ERROR");
    checks.push({ document: s.document, status });
    if (status === "ERROR" || r.status >= 400)
      throw coded.failedPrecondition(
        "commerce_zatca_compliance_check_failed",
        `ZATCA compliance check failed (${s.document}): ${messagesOf(r.body).join("; ") || `HTTP ${r.status}`}`,
      );
  }
  const prod = await api.productionCsid(cCsid, String(compliance.body.requestID));
  const pCsid = csidOf(prod.body);
  if (prod.status !== 200 || !pCsid)
    throw coded.failedPrecondition(
      "commerce_zatca_production_csid_refused",
      `ZATCA didn't issue the production CSID: ${messagesOf(prod.body).join("; ") || `HTTP ${prod.status}`}`,
    );
  let expiresAt = "";
  await store(async (em) => {
    const tenantUuid = fromPublicId("tenant", input.tenantId);
    const facts = await storeCredentials(em, tenantUuid, input.entityId, {
      environment: e,
      privateKeyPem,
      production: pCsid,
      complianceRequestId: String(compliance.body.requestID),
      checks,
      onboardedByUserId: input.onboardedByUserId,
    });
    expiresAt = facts.notAfter.toISOString();
    // A new EGS unit: its chain starts again at the first-invoice PIH (ICV keeps rising).
    await em.execute(
      `UPDATE zatca_profiles SET last_hash = ?, profile = jsonb_set(profile, '{onboarding}', '"production_csid"'), updated_at = now()
        WHERE tenant_id = ?::uuid AND entity_id = ?`,
      [ZATCA_FIRST_PIH, tenantUuid, fromPublicId("entity", input.entityId)],
    );
  });
  return { checks, expiresAt, environment: e };
}

// --- stamping at issue --------------------------------------------------------------------------

export interface StampInput {
  entityId: string;
  documentId: string;
  documentKind: "invoice" | "credit_note";
  data: ZatcaInvoiceData;
  buyer?: ZatcaParty | null;
}

/**
 * Sign + queue when the entity is onboarded here and e-invoicing is enabled; null otherwise
 * (Phase 1 data only). Runs in the issuing transaction, so the queue row commits with the document.
 */
export async function stamp(
  em: EntityManager,
  tenantUuid: string,
  enabled: boolean,
  input: StampInput,
): Promise<SignedInvoice | null> {
  if (!enabled) return null;
  const creds = await loadCredentials(em, tenantUuid, input.entityId, env());
  if (!creds) return null;
  const signed = signInvoice(input.data, { buyer: input.buyer ?? input.data.buyer }, creds);
  await em.execute(
    `INSERT INTO zatca_submissions
       (tenant_id, document_id, document_kind, entity_id, mode, status, invoice_uuid, invoice_hash,
        signed_xml, attempts, next_attempt_at, messages, created_at, updated_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, 'pending', ?, ?, ?, 0, now(), '[]', now(), now())
     ON CONFLICT (tenant_id, document_id) DO NOTHING`,
    [
      fromPublicId(input.documentKind === "invoice" ? "invoice" : "creditNote", input.documentId),
      input.documentKind,
      fromPublicId("entity", input.entityId),
      input.data.kind === "standard" ? "clearance" : "reporting",
      input.data.uuid,
      signed.invoiceHash,
      signed.xml,
    ],
  );
  return signed;
}

// --- the queue ------------------------------------------------------------------------------------

export const MAX_ATTEMPTS = 12;
/** 1, 2, 4 … minutes, capped at 6 hours (reporting is due within 24 hours). */
export const backoffMs = (attempts: number) => Math.min(2 ** attempts * 60_000, 6 * 3_600_000);

interface DueRow {
  document_id: string;
  document_kind: "invoice" | "credit_note";
  entity_id: string;
  mode: "clearance" | "reporting";
  attempts: number;
  invoice_uuid: string;
  invoice_hash: string;
  signed_xml: string;
}

export interface SubmitOutcome {
  submitted: number;
  done: number;
  rejected: number;
  retrying: number;
}

/** Clear / report what is due for one tenant. Network calls run outside any transaction. */
export async function submitDue(
  tenantId: string,
  now = new Date(),
  limit = 50,
): Promise<SubmitOutcome> {
  const orm = await getOrm();
  const tenantUuid = fromPublicId("tenant", tenantId);
  const inTenant = <T>(fn: (em: EntityManager) => Promise<T>) =>
    withTenant(orm, { tenantID: tenantId }, fn);
  // Lease the batch (bump next_attempt_at) so an overlapping run skips it.
  const due = await inTenant((em) =>
    em.execute<DueRow[]>(
      `UPDATE zatca_submissions s SET next_attempt_at = ?::timestamptz + interval '10 minutes', updated_at = now()
        WHERE (s.tenant_id, s.document_id) IN (
          SELECT tenant_id, document_id FROM zatca_submissions
           WHERE tenant_id = ?::uuid AND status = 'pending' AND next_attempt_at <= ?::timestamptz
           ORDER BY next_attempt_at LIMIT ? FOR UPDATE SKIP LOCKED)
        RETURNING s.document_id::text AS document_id, s.document_kind, s.entity_id::text AS entity_id,
                  s.mode, s.attempts, s.invoice_uuid, s.invoice_hash, s.signed_xml`,
      [now.toISOString(), tenantUuid, now.toISOString(), limit],
    ),
  );
  const out: SubmitOutcome = { submitted: due.length, done: 0, rejected: 0, retrying: 0 };
  const creds = new Map<string, EgsCredentials | null>();
  const api = fatoora();
  for (const s of due) {
    const entityId = toPublicId("entity", s.entity_id);
    if (!creds.has(entityId))
      creds.set(entityId, await inTenant((em) => loadCredentials(em, tenantUuid, entityId, env())));
    const c = creds.get(entityId);
    let status = 0;
    let body: Awaited<ReturnType<typeof api.reporting>>["body"] = {};
    try {
      if (!c) throw new Error("not onboarded in this environment");
      const r =
        s.mode === "clearance"
          ? await api.clearance(c.csid, docOf(s))
          : await api.reporting(c.csid, docOf(s));
      status = r.status;
      body = r.body;
    } catch (e) {
      warn("zatca submission failed", {
        documentId: s.document_id,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
    const messages = JSON.stringify(messagesOf(body));
    const accepted =
      (status === 200 || status === 202) &&
      (body.clearanceStatus === "CLEARED" || body.reportingStatus === "REPORTED");
    await inTenant(async (em) => {
      if (accepted || status === 409) {
        out.done++;
        const final = s.mode === "clearance" ? "cleared" : "reported";
        const cleared = body.clearedInvoice
          ? Buffer.from(body.clearedInvoice, "base64").toString("utf8")
          : null;
        await em.execute(
          `UPDATE zatca_submissions SET status = ?, cleared_xml = ?, messages = ?::jsonb, attempts = attempts + 1, updated_at = now()
            WHERE tenant_id = ?::uuid AND document_id = ?::uuid`,
          [final, cleared, messages, tenantUuid, s.document_id],
        );
        await markDocument(em, s, final, cleared);
      } else if (status === 303 && s.mode === "clearance") {
        // Clearance switched off by ZATCA: report it instead, right away.
        await em.execute(
          `UPDATE zatca_submissions SET mode = 'reporting', next_attempt_at = now(), updated_at = now()
            WHERE tenant_id = ?::uuid AND document_id = ?::uuid`,
          [tenantUuid, s.document_id],
        );
        out.retrying++;
      } else if (status === 400) {
        out.rejected++;
        await em.execute(
          `UPDATE zatca_submissions SET status = 'rejected', messages = ?::jsonb, attempts = attempts + 1, updated_at = now()
            WHERE tenant_id = ?::uuid AND document_id = ?::uuid`,
          [messages, tenantUuid, s.document_id],
        );
        await markDocument(em, s, "rejected", null);
      } else {
        const attempts = s.attempts + 1;
        const failed = attempts >= MAX_ATTEMPTS;
        if (!failed) out.retrying++;
        await em.execute(
          `UPDATE zatca_submissions SET status = ?, attempts = ?, next_attempt_at = ?::timestamptz,
                  messages = ?::jsonb, updated_at = now()
            WHERE tenant_id = ?::uuid AND document_id = ?::uuid`,
          [
            failed ? "failed" : "pending",
            attempts,
            new Date(now.getTime() + backoffMs(attempts)).toISOString(),
            JSON.stringify([
              ...messagesOf(body),
              ...(status ? [`HTTP ${status}`] : ["network error"]),
            ]),
            tenantUuid,
            s.document_id,
          ],
        );
        if (failed) await markDocument(em, s, "failed", null);
      }
    });
  }
  return out;
}

/** Mirror the outcome onto the document's ZATCA data (status; the cleared QR for B2B). */
async function markDocument(
  em: EntityManager,
  s: DueRow,
  status: string,
  clearedXml: string | null,
) {
  const qr = clearedXml
    ? (/<cbc:ID>QR<\/cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject[^>]*>([^<]+)</.exec(
        clearedXml.replace(/>\s+</g, "><"),
      )?.[1] ?? null)
    : null;
  const table = s.document_kind === "invoice" ? "invoices" : "credit_notes";
  await em.execute(
    `UPDATE ${table} SET zatca = COALESCE(zatca, '{}'::jsonb) || jsonb_build_object('submission', ?::text)
            || CASE WHEN ?::text IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('qr', ?::text) END
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND id = ?::uuid`,
    [status, qr, qr, s.document_id],
  );
}
