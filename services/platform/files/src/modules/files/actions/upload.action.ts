import { randomBytes } from "node:crypto";

import { appMeta } from "encore.dev";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { careFiles } from "../../../infra/buckets";
import {
  CONTENT_MISMATCH_MESSAGE,
  contentMatchesType,
} from "../../images/functions/content-sniff.function";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { uploadSlots, type UploadSlot } from "../../../infra/cache";
import { careUploadsOpen, SCANNING_UNAVAILABLE_MESSAGE } from "./scan.action";
import { svgRenders } from "../../images/functions/svg-raster.function";
import { uploadTokenOf, uploadUrlFor } from "./upload-url";
import {
  sanitizeSvg,
  SVG_MIME,
  SVG_REFUSAL_MESSAGE,
} from "../../images/functions/svg-sanitize.function";

/*
 * Row 20.2: a browser can't PUT to a signed GCS URL — the Encore-managed bucket has no CORS rule
 * for our origins (Encore exposes none), so the preflight fails and only server-side uploads ever
 * worked (prod traces: `requestUpload` answered, `completeUpload` never came). The bytes come to
 * our own API host instead, whose gateway already answers CORS, authorised by a single-use
 * 32-byte token that `requestUpload` mints for that one object key.
 */

const MAX_BYTES = 10 * 1024 * 1024;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Mint the upload URL for one pending file (15 minutes, single use). */
export async function issueUploadUrl(slot: UploadSlot): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await uploadSlots.set({ token }, slot);
  return uploadUrlFor(appMeta().apiBaseUrl, token);
}

export interface UploadResult {
  status: number;
  message?: string;
  /** A stable code the client maps to its own words (`files_scanning_unavailable`). */
  code?: string;
}

/** The core of `PUT /file-uploads?t=<token>` (exported for tests). */
export async function storeUpload(
  token: string,
  contentType: string | undefined,
  body: Buffer | null,
): Promise<UploadResult> {
  const slot = TOKEN.test(token) ? await uploadSlots.get({ token }) : undefined;
  const expired = { status: 404, message: "This upload link has expired — try again" };
  if (!slot) return expired;
  // No scanner here (ACA-2192), or care-files writes refused by the flag (ACA-3142): a link
  // issued before stores nothing (`requestUpload` refuses first).
  if (!(await careUploadsOpen()))
    return {
      status: 503,
      message: SCANNING_UNAVAILABLE_MESSAGE,
      code: "files_scanning_unavailable",
    };
  if (slot.fileId && slot.tenantId) {
    // The row must still be waiting for its bytes. A completed (or removed, or foreign) file
    // answers exactly like an unknown token: nothing says whether the file exists.
    const row = await withTenant(await getOrm(), { tenantID: slot.tenantId }, (em) =>
      em.findOne(FileRow, { id: slot.fileId as never }),
    );
    if (
      !row ||
      row.status !== "pending" ||
      !(slot.objectKey === row.objectKey || slot.objectKey.startsWith(`${row.objectKey}/p/`))
    ) {
      await uploadSlots.delete({ token });
      return expired;
    }
  }
  if ((contentType ?? "").split(";")[0]!.trim().toLowerCase() !== slot.mime)
    return { status: 415, message: "The file type doesn't match what was declared" };
  if (!body || body.length !== slot.sizeBytes)
    return { status: 400, message: "The uploaded file doesn't match what was declared" };
  // ACA-2218 (F-15): the declared type is a claim; the magic bytes must agree (content-sniff.ts).
  // A refusal stores nothing and keeps the token, like the type and size checks above.
  if (!contentMatchesType(slot.mime, body))
    return { status: 415, message: CONTENT_MISMATCH_MESSAGE };
  let bytes = body;
  if (slot.mime === SVG_MIME) {
    // Backlog V10: an SVG is never stored as sent. What lands in the bucket is the sanitiser's
    // rebuilt copy; a file it refuses, or one the renderer cannot draw, stores nothing.
    const clean = sanitizeSvg(body);
    if (!clean.ok) return { status: 422, message: SVG_REFUSAL_MESSAGE[clean.reason] };
    if (!(await svgRenders(clean.svg)))
      return { status: 422, message: SVG_REFUSAL_MESSAGE.malformed };
    bytes = clean.svg;
  }
  await careFiles.upload(slot.objectKey, bytes, { contentType: slot.mime });
  await uploadSlots.delete({ token });
  return { status: 200 };
}

/** The request body, or null as soon as it passes `max` bytes (never buffers more). */
export async function readCapped(
  chunks: AsyncIterable<Buffer | string>,
  max: number,
): Promise<Buffer | null> {
  const parts: Buffer[] = [];
  let n = 0;
  for await (const c of chunks) {
    const b = typeof c === "string" ? Buffer.from(c) : c;
    n += b.length;
    if (n > max) return null;
    parts.push(b);
  }
  return Buffer.concat(parts);
}

/**
 * `PUT /file-uploads?t=<token>` — PUBLIC by design: the token is the authorisation (single use,
 * 15 minutes, one object key), exactly like the signed bucket URL it replaces. No cookie is read.
 * The token rides the QUERY, never the path (ACA-2952 trace leak f2: Encore records the path of a
 * sensitive endpoint, not its query; upload-url.ts). The old `PUT /file-uploads/:token` is gone with
 * no window: a URL is minted per upload and lives 15 minutes, so no client holds the path form.
 */
export const uploadContent = api.raw(
  { expose: true, auth: false, method: "PUT", path: "/file-uploads", sensitive: true },
  async (req, resp) => {
    const token = uploadTokenOf(req.url);
    let out: UploadResult;
    try {
      out = await storeUpload(token, req.headers["content-type"], await readCapped(req, MAX_BYTES));
    } catch (e) {
      warn("files: upload body failed", { error: e instanceof Error ? e.message : "unknown" });
      out = { status: 503, message: "The upload didn't go through — try again" };
    }
    resp.statusCode = out.status;
    resp.setHeader("content-type", "application/json");
    resp.end(
      JSON.stringify(
        out.message
          ? { message: out.message, ...(out.code ? { code: out.code } : {}) }
          : { ok: true },
      ),
    );
  },
);
