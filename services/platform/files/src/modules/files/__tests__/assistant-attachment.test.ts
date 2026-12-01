import { createHash } from "node:crypto";

import { ASSISTANT_ATTACHMENT_TTL_MS } from "@academorix/domain";
import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/operations/scheduling/src/__tests__/test-world";
import { careFiles } from "../services/bucket.service";
import { purgeExpiredExports } from "../actions/exports.action";
import { getOrm } from "../../../database/orm";
import { enqueueScan, onFileUploaded } from "../actions/scan.action";

/*
 * The `assistant_attachment` slot (ACA-1513): the server's own hash, the verdict per file (as the
 * caller), the two-minute links for the engine only when every file passes, and the removal a day
 * after upload through the export purge queue.
 *
 * A file that must still be `scanning` is built without the `file-uploaded` publish
 * (`scanningUpload`): `encore test` delivers that event to the real `files-virus-scan`
 * subscription, which scans the file clean on its own, so a file left to `completeUpload` is clean
 * or not depending on which side of the race the test reads it (ACA-2180).
 */

let w: OpsWorld;
const PDF = Buffer.from("%PDF-1.7\n% attachment slot test\n%%EOF\n");

beforeAll(async () => {
  w = await opsWorld("fileattach");
});

const keyOf = (fileId: string) =>
  `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", fileId)}`;

/** A small valid PDF whose bytes (so whose hash) differ per `tag`. */
const pdfOf = (tag: string) => Buffer.from(`%PDF-1.7\n% ${tag}\n%%EOF\n`);

async function upload(
  by: AuthData,
  o: { claimedSha?: string; bytes?: Buffer; purpose?: string } = {},
) {
  const bytes = o.bytes ?? PDF;
  const purpose = o.purpose ?? "assistant_attachment";
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose,
      name: "plan.pdf",
      mime: "application/pdf",
      sizeBytes: bytes.length,
      ...(o.claimedSha ? { sha256: o.claimedSha } : {}),
    },
    { authData: by },
  );
  await careFiles.upload(keyOf(up.file.id), bytes, { contentType: "application/pdf" });
  const done = await files.completeUpload(
    { idempotencyKey: idem(), fileId: up.file.id },
    { authData: by },
  );
  await onFileUploaded({
    version: 1,
    dedupeKey: up.file.id,
    tenantId: w.tenantId,
    fileId: up.file.id,
    purpose,
    ownerId: null,
    mime: "application/pdf",
    sizeBytes: bytes.length,
    occurredAt: new Date().toISOString(),
  });
  return { id: up.file.id, completed: done };
}

/**
 * An assistant attachment still `scanning`: the row (with the server's own hash), queue entry and
 * object that `completeUpload` leaves, without the `file-uploaded` publish, so no subscription can
 * decide it before the test reads it.
 */
async function scanningUpload(by: AuthData, bytes: Buffer = PDF) {
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "assistant_attachment",
      name: "plan.pdf",
      mime: "application/pdf",
      sizeBytes: bytes.length,
    },
    { authData: by },
  );
  const [held] = await withTenant(await getOrm(), by, (em) =>
    em.execute<{ object_key: string; status: string }[]>(
      `UPDATE files SET status = 'scanning', sha256 = ?, uploaded_at = now()
        WHERE id = ?::uuid RETURNING object_key, status`,
      [createHash("sha256").update(bytes).digest("hex"), fromPublicId("file", up.file.id)],
    ),
  );
  if (!held) throw new Error("the attachment row is missing");
  expect(held.status).toBe("scanning");
  await careFiles.upload(held.object_key, bytes, { contentType: "application/pdf" });
  await enqueueScan(w.tenantId, up.file.id, held.object_key);
  return { id: up.file.id };
}

describe("assistant attachments in the files service", () => {
  it("keeps the server's own hash of the stored bytes, never the client's claim", async () => {
    const f = await upload(w.coach, { claimedSha: "0".repeat(64) });
    expect(f.completed.sha256).toBe(createHash("sha256").update(PDF).digest("hex"));
  });

  it("answers a verdict per file as the caller, and signs links only when all pass", async () => {
    const mine = await upload(w.coach);
    const scanning = await scanningUpload(w.coach);
    const theirs = await upload(w.headCoach);
    const check = await files.assistantAttachmentCheck(
      { fileIds: [mine.id, scanning.id, theirs.id] },
      { authData: w.coach },
    );
    expect(check.files).toEqual([
      { id: mine.id, refusal: null, mime: "application/pdf", sizeBytes: PDF.length },
      { id: scanning.id, refusal: "assistant_attachment_not_ready", mime: null, sizeBytes: null },
      { id: theirs.id, refusal: "assistant_attachment_not_found", mime: null, sizeBytes: null },
    ]);
    const links = await files.assistantAttachmentUrls(
      { fileIds: [mine.id] },
      { authData: w.coach },
    );
    expect(links.files).toHaveLength(1);
    expect(links.files[0]!.mime).toBe("application/pdf");
    expect(links.files[0]!.url).toMatch(/^https?:\/\//);
    await expect(
      files.assistantAttachmentUrls({ fileIds: [mine.id, scanning.id] }, { authData: w.coach }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("checks several files in one call: every id and every restricted hash is bound as an array", async () => {
    // Two academy files of a restricted purpose, each with its own bytes (so its own hash).
    const medicalBytes = pdfOf("several-hashes medical copy 6e21");
    const careBytes = pdfOf("several-hashes care document 91c4");
    // Only an assistant attachment is hashed server-side; for any other purpose the stored hash
    // is the client's claim, so these two carry the real hash of their bytes.
    const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    await upload(w.owner, {
      purpose: "medical_media",
      bytes: medicalBytes,
      claimedSha: sha(medicalBytes),
    });
    const careDoc = await upload(w.coach, {
      purpose: "document",
      bytes: careBytes,
      claimedSha: sha(careBytes),
    });
    // The caller's attachments: the same bytes as each restricted file, and two clean ones.
    const medicalCopy = await upload(w.coach, { bytes: medicalBytes });
    const cleanBytes = pdfOf("several-hashes clean one 3a07");
    const clean = await upload(w.coach, { bytes: cleanBytes });
    const careCopy = await upload(w.coach, { bytes: careBytes });
    const cleanToo = await upload(w.coach, { bytes: pdfOf("several-hashes clean two b85d") });

    const check = await files.assistantAttachmentCheck(
      { fileIds: [medicalCopy.id, clean.id, careCopy.id, careDoc.id, "fil_not_an_id"] },
      { authData: w.coach },
    );
    expect(check.files.map((f) => [f.id, f.refusal])).toEqual([
      [medicalCopy.id, "assistant_attachment_restricted"],
      [clean.id, null],
      [careCopy.id, "assistant_attachment_restricted"],
      [careDoc.id, "assistant_attachment_restricted"],
      ["fil_not_an_id", "assistant_attachment_not_found"],
    ]);
    expect(check.files[1]).toMatchObject({ mime: "application/pdf", sizeBytes: cleanBytes.length });

    // Several clean files get one link each, in the order named.
    const links = await files.assistantAttachmentUrls(
      { fileIds: [clean.id, cleanToo.id] },
      { authData: w.coach },
    );
    const urls = links.files.map((f) => f.url);
    expect(urls).toHaveLength(2);
    expect(urls.every((u) => /^https?:\/\//.test(u))).toBe(true);
    expect(new Set(urls).size).toBe(2);

    // One copy of a restricted file refuses the whole step: no link is signed.
    await expect(
      files.assistantAttachmentUrls(
        { fileIds: [clean.id, medicalCopy.id, cleanToo.id] },
        { authData: w.coach },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("is removed a day after upload (object, row and queue entry)", async () => {
    const f = await upload(w.coach);
    const [queued] = await withGlobal(await getOrm(), (em) =>
      em.execute<{ expires_at: Date }[]>(
        "SELECT expires_at FROM export_expiry WHERE object_key = ?",
        [keyOf(f.id)],
      ),
    );
    const due = new Date(queued!.expires_at).getTime() - Date.now();
    expect(due).toBeGreaterThan(ASSISTANT_ATTACHMENT_TTL_MS - 60_000);
    expect(due).toBeLessThanOrEqual(ASSISTANT_ATTACHMENT_TTL_MS);
    // Due now (only this entry is moved: other files' entries keep their own time).
    await withGlobal(await getOrm(), (em) =>
      em.execute(
        "UPDATE export_expiry SET expires_at = now() - interval '1 minute' WHERE object_key = ?",
        [keyOf(f.id)],
      ),
    );
    await purgeExpiredExports();
    expect(await careFiles.exists(keyOf(f.id))).toBe(false);
    const [row] = await withTenant(await getOrm(), w.coach, (em) =>
      em.execute<{ n: string }[]>("SELECT count(*)::text AS n FROM files WHERE id = ?::uuid", [
        fromPublicId("file", f.id),
      ]),
    );
    expect(row?.n).toBe("0");
  });
});
