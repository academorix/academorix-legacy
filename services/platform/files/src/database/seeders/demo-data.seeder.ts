import { validateFile } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "#lib/seed/tenant-data";
import { FileRow } from "../entities/entities";
import { getOrm } from "../orm";
import { storeUpload } from "../../modules/files/actions/upload.action";
import { coded } from "#lib/errors";

/*
 * Demo-world bookkeeping on this service's own database (services/platform/service-kit/seed/tenant-data.ts):
 * row counts per tenant-owned table for the seed coverage check. Private; only where the seed policy allows
 * demo data (local, development, staging — never production). Counts only, never content.
 */

export const demoCoverage = api(
  { expose: false, method: "POST", path: "/internal/files/demo/coverage" },
  async (req: DemoCoverageRequest): Promise<DemoCoverageResponse> => {
    assertDemoSeedAllowed();
    return { service: "files", tables: await countTenantRows(await getOrm(), req.tenantIds) };
  },
);

// --- demo writer -------------------------------------------------------------------------------

export interface DemoFileSlot {
  /** document | message | signature | pickup_photo | template | card_photo */
  purpose: string;
  name: string;
  mime: string;
  sizeBytes: number;
  /** The uploader (`usr_…`). */
  uploadedBy: string;
}

export interface DemoFilesRequest {
  /** Public tenant id (`ten_…`) of a demo tenant (server-built by the demo-world run). */
  tenantId: string;
  files: DemoFileSlot[];
}

/**
 * File slots for the demo world: metadata only, exactly what `requestUpload` records before the
 * browser sends the bytes (status `pending`, a private object key, no URL). No bytes are ever
 * written and nothing is public. Idempotent per (uploader, name). Demo environments only.
 */
export const seedDemoFiles = api(
  { expose: false, method: "POST", path: "/internal/files/demo/slots" },
  async (req: DemoFilesRequest): Promise<{ fileIds: string[]; created: number }> => {
    assertDemoSeedAllowed();
    const purposes = ["document", "message", "signature", "pickup_photo", "template", "card_photo"];
    for (const f of req.files) {
      if (!purposes.includes(f.purpose))
        throw coded.invalidArgument("files_unknown_purpose", "unknown purpose");
      fromPublicId("user", f.uploadedBy);
      const why = validateFile({
        name: f.name,
        mime: f.mime,
        sizeBytes: f.sizeBytes,
        sha256: null,
      });
      if (why) throw coded.invalidArgument("files_invalid_argument", why);
    }
    return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
      const fileIds: string[] = [];
      let created = 0;
      for (const f of req.files) {
        const have = await em.findOne(FileRow, {
          uploadedBy: f.uploadedBy as never,
          name: f.name.trim(),
        });
        if (have) {
          fileIds.push(have.id);
          continue;
        }
        const id = newPublicId("file");
        em.create(FileRow, {
          id: id as never,
          tenantId: req.tenantId as never,
          purpose: f.purpose,
          ownerId: null,
          name: f.name.trim(),
          mime: f.mime,
          sizeBytes: f.sizeBytes,
          sha256: null,
          objectKey: `${fromPublicId("tenant", req.tenantId)}/${fromPublicId("file", id)}`,
          status: "pending",
          uploadedBy: f.uploadedBy as never,
          readers: [],
          variants: [],
          createdAt: new Date(),
          uploadedAt: null,
          scannedAt: null,
        });
        fileIds.push(id);
        created++;
      }
      await em.flush();
      return { fileIds, created };
    });
  },
);

/**
 * The demo seed's bytes for a pending slot from `requestUpload`: the same checks as
 * `PUT /file-uploads?t=<token>` (single-use token, declared type and size), without an HTTP round
 * trip to the public API host, which a test run doesn't serve (the seed got HTTP 404 there).
 * Demo environments only.
 */
export const seedDemoUpload = api(
  { expose: false, method: "POST", path: "/internal/files/demo/upload", sensitive: true },
  async (req: { uploadUrl: string; mime: string; base64: string }): Promise<{ ok: true }> => {
    assertDemoSeedAllowed();
    const token = req.uploadUrl.split("?")[0]!.split("/").pop() ?? "";
    const out = await storeUpload(token, req.mime, Buffer.from(req.base64, "base64"));
    if (out.status !== 200)
      throw coded.failedPrecondition("files_failed_precondition", out.message ?? "upload refused");
    return { ok: true };
  },
);
