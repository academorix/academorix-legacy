import { fromPublicId, withGlobal } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import { api } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { files } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { systemAuditMessage } from "#lib/system-audit";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { TenantRow, type Tenant } from "../../../database/entities/entities";
import {
  certificateKeptUntil,
  certificateModel,
  type CertificateReceipt,
} from "../functions/erasure-certificate-model.function";
import { renderErasureCertificatePdf } from "../functions/erasure-certificate-pdf.function";
import { erasureCertificateIssued } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * The certificate of erasure (ACA-854, apps/academorix/docs/src/internal/policies/tenant-erasure.md). Once every service has
 * reported and the academy is `erased`, tenancy makes one factual PDF (erasure-certificate-model.ts:
 * academy name, stage dates, per-service receipt dates, the carve-outs that remain; no person
 * data, no warranty wording), stores it through platform/files (private bucket, signed URLs
 * only), records its id on the tenant row, audits `erasure_certificate.issued` and
 * publishes `tenancy.erasure-certificate-issued`, on which identity emails the owner a signed link
 * (never an attachment). Issuing is idempotent: the academy's row holds one certificate id, and
 * files keeps one certificate per academy.
 *
 * The owner is the user who held the owner role when closing started (`closure_owner_user_id`,
 * recorded by `beginClosing`); every read of the certificate is checked against that id, not
 * against a grant (the academy's grants are erased with it).
 *
 * The certificate is kept for the academy's snapshotted `retention.audit.years` after the erasure;
 * the daily `tenancy-erasure-certificate-sweep` then deletes it (audited
 * `erasure_certificate.deleted`).
 */

const EXPECTED_SYSTEM = "Tenant erasure";

const AUDIT_FLOOR_YEARS = 7;

async function receiptsOf(tenantId: string): Promise<CertificateReceipt[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ service: string; handled_at: Date | string; retained: string[] | null }[]>(
      `SELECT service, handled_at, retained FROM tenant_erasure_receipts
        WHERE tenant_id = ?::uuid ORDER BY service`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  return rows.map((r) => ({
    service: r.service,
    handledAt: new Date(r.handled_at).toISOString(),
    retained: r.retained ?? [],
  }));
}

export { receiptsOf as erasureReceiptsOf };

const auditYearsOf = (t: Pick<Tenant, "retentionAuditYears">) =>
  Math.max(AUDIT_FLOOR_YEARS, t.retentionAuditYears ?? 0);

/**
 * Issue the certificate of an erased academy. Returns its file id, or null when the academy is
 * not erased or its certificate already reached the end of its retention. Safe to repeat.
 */
export async function issueErasureCertificate(tenantId: string): Promise<string | null> {
  const orm = await getOrm();
  const t = await withGlobal(orm, (em) => em.findOne(TenantRow, { id: tenantId as never }));
  if (!t || t.status !== "erased" || !t.erasedAt || t.erasureCertificateDeletedAt) return null;
  if (t.erasureCertificateFileId) return t.erasureCertificateFileId as string;

  const issuedAt = new Date();
  const model = certificateModel({
    academyName: t.name,
    closingAt: t.closingAt?.toISOString() ?? null,
    erasingAt: t.eraseAfter?.toISOString() ?? null,
    erasedAt: t.erasedAt.toISOString(),
    issuedAt: issuedAt.toISOString(),
    financialYears: Math.max(5, t.retentionFinancialYears ?? 0),
    safeguardingYears: Math.max(7, t.retentionSafeguardingYears ?? 0),
    auditYears: auditYearsOf(t),
    receipts: await receiptsOf(tenantId),
  });
  const pdf = await renderErasureCertificatePdf(model);
  // Files keeps one certificate per academy, so a repeat after a lost write returns the same id.
  const { fileId } = await files.storeErasureCertificate({
    tenantId,
    base64: Buffer.from(pdf).toString("base64"),
  });

  const changed = await withGlobal(orm, async (em) => {
    const row = await em.findOne(
      TenantRow,
      { id: tenantId as never },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    if (!row || row.erasureCertificateFileId) return false;
    row.erasureCertificateFileId = fileId as never;
    row.erasureCertificateIssuedAt = issuedAt;
    await em.flush();
    return true;
  });
  if (!changed) return fileId;

  await auditRecorded.publish(
    systemAuditMessage(tenantId, EXPECTED_SYSTEM, {
      action: "erasure_certificate.issued",
      scopePath: "root",
      target: { type: "settings", id: `${tenantId}:closure`, label: "Certificate of erasure" },
      changes: [
        { field: "erasureCertificate", before: null, after: "issued", class: "public" },
        { field: "keptUntil", before: null, after: model.keptUntil.slice(0, 10), class: "public" },
      ],
      reason: "Every service reported its erasure",
      dedupeKey: `erasure:${tenantId}:certificate-issued`,
    }),
  );
  if (t.closureOwnerUserId)
    await erasureCertificateIssued.publish({
      version: 1,
      dedupeKey: `erasure:${tenantId}:certificate-issued`,
      tenantId,
      ownerUserId: t.closureOwnerUserId as string,
      fileId,
      keptUntil: model.keptUntil,
      occurredAt: issuedAt.toISOString(),
    });
  info("tenant-erasure: certificate issued", { tenantId, receipts: model.receipts.length });
  return fileId;
}

/** Issue the certificate of every erased academy that has none yet (a lost run). */
export async function issueMissingCertificates(): Promise<number> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.find(TenantRow, {
      status: "erased",
      erasureCertificateFileId: null,
      erasureCertificateDeletedAt: null,
    }),
  );
  let issued = 0;
  for (const t of rows) {
    try {
      if (await issueErasureCertificate(t.id as string)) issued++;
    } catch (e) {
      warn("tenant-erasure: certificate not issued, retried next run", {
        tenantId: t.id as string,
        error: e instanceof Error ? e.constructor.name : "error",
      });
    }
  }
  return issued;
}

/**
 * `GET /tenancy/close/certificate`: a five-minute download link for the certificate, for the
 * owner recorded at closing only. Anyone else, or an academy with no certificate, gets not found.
 */
export const closureCertificate = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/close/certificate", sensitive: true },
  async (): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      const t = await withGlobal(await getOrm(), (em) =>
        em.findOne(TenantRow, { id: a.tenantID as never }),
      );
      if (
        !t?.erasureCertificateFileId ||
        !t.closureOwnerUserId ||
        (t.closureOwnerUserId as string) !== a.userID
      )
        throw coded.notFound("tenancy_certificate_not_found", "certificate not found");
      return files.erasureCertificateUrl({
        tenantId: a.tenantID,
        fileId: t.erasureCertificateFileId as string,
        use: "console",
      });
    }),
);

/**
 * Internal, for the Support Service's Operator Console (ACA-2110): the written deletion
 * confirmation of an erased academy, for an operator to send on when the academy asks. It is the
 * certificate of erasure (academy name, the request, erasing and completion dates, each service's
 * receipt and the carve-outs; no person data), issued here if a lost run never made it. A
 * five-minute link; an academy that is not erased, or whose certificate reached the end of its
 * retention, is not found. Support checks the roster and writes the operator trail.
 */
export const erasureConfirmationLink = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/tenancy/erasure/confirmation",
    sensitive: true,
  },
  async (req: { tenantId: string }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const fileId = await issueErasureCertificate(req.tenantId);
      if (!fileId) throw coded.notFound("tenancy_certificate_not_found", "certificate not found");
      return files.erasureCertificateUrl({ tenantId: req.tenantId, fileId, use: "console" });
    }),
);

/**
 * Internal, for identity's email: a seven-day link to the certificate, only for the owner recorded
 * at closing (`ownerUserId` must match), else not found.
 */
export const certificateLinkForOwner = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/tenancy/erasure/certificate-link",
    sensitive: true,
  },
  async (req: {
    tenantId: string;
    ownerUserId: string;
  }): Promise<{ url: string; expiresAt: string; academyName: string }> =>
    guard(async () => {
      fromPublicId("user", req.ownerUserId);
      const t = await withGlobal(await getOrm(), (em) =>
        em.findOne(TenantRow, { id: req.tenantId as never }),
      );
      if (
        !t?.erasureCertificateFileId ||
        (t.closureOwnerUserId as string | null) !== req.ownerUserId
      )
        throw coded.notFound("tenancy_certificate_not_found", "certificate not found");
      const link = await files.erasureCertificateUrl({
        tenantId: req.tenantId,
        fileId: t.erasureCertificateFileId as string,
        use: "email",
      });
      return { ...link, academyName: t.name };
    }),
);

/**
 * Cron (jobs.ts, daily): issue any certificate a lost run missed, and delete every certificate
 * whose academy's `retention.audit.years` since the erasure have passed. A failed delete leaves
 * the row for the next day. Counts only are logged.
 */
export const erasureCertificateSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/certificate-sweep" },
  async (): Promise<{ issued: number; deleted: number }> =>
    guard(async () => {
      const issued = await issueMissingCertificates();
      const now = new Date();
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(TenantRow, { status: "erased", erasureCertificateFileId: { $ne: null } }),
      );
      let deleted = 0;
      for (const t of rows) {
        if (!t.erasedAt || certificateKeptUntil(t.erasedAt, auditYearsOf(t)) > now) continue;
        try {
          if (await deleteCertificate(t.id as string)) deleted++;
        } catch (e) {
          warn("tenant-erasure: certificate not deleted, retried next run", {
            tenantId: t.id as string,
            error: e instanceof Error ? e.constructor.name : "error",
          });
        }
      }
      return { issued, deleted };
    }),
);

async function deleteCertificate(tenantId: string): Promise<boolean> {
  const orm = await getOrm();
  const t = await withGlobal(orm, (em) => em.findOne(TenantRow, { id: tenantId as never }));
  const fileId = t?.erasureCertificateFileId as string | null | undefined;
  if (!fileId) return false;
  // The object and its row in files first (retried there); then the tenant row forgets it.
  await files.removeErasureCertificate({ tenantId, fileId });
  const changed = await withGlobal(orm, async (em) => {
    const row = await em.findOne(
      TenantRow,
      { id: tenantId as never },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    if (!row?.erasureCertificateFileId) return false;
    row.erasureCertificateFileId = null;
    row.erasureCertificateDeletedAt = new Date();
    await em.flush();
    return true;
  });
  if (changed)
    await auditRecorded.publish(
      systemAuditMessage(tenantId, EXPECTED_SYSTEM, {
        action: "erasure_certificate.deleted",
        scopePath: "root",
        target: { type: "settings", id: `${tenantId}:closure`, label: "Certificate of erasure" },
        changes: [
          { field: "erasureCertificate", before: "issued", after: "deleted", class: "public" },
        ],
        reason: "The audit retention period ended",
        dedupeKey: `erasure:${tenantId}:certificate-deleted`,
      }),
    );
  return changed;
}
