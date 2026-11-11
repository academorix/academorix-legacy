import { createHash } from "node:crypto";

/*
 * M11: an identical re-upload reuses the earlier one instead of uploading and scanning it again.
 * Only the caller's OWN earlier upload, inside the same academy (RLS), is ever a source, so a
 * fingerprint can't be used to reach someone else's file; and the server re-hashes the stored
 * bytes before trusting the client's fingerprint. The verdict is reused for REUSE_WINDOW_MS from
 * the original scan (the copy keeps that scan time, so reuse never extends the window).
 */

/** How long a clean verdict may be reused for an identical file (from the original scan). */
export const REUSE_WINDOW_MS = 24 * 60 * 60 * 1000;

const HEX64 = /^[0-9a-f]{64}$/;

/** A fingerprint the server will look up: 64 lowercase hex characters, else none. */
export function reuseFingerprint(sha256: string | null | undefined): string | null {
  const s = sha256?.trim().toLowerCase() ?? "";
  return HEX64.test(s) ? s : null;
}

export interface ReuseCandidate {
  uploadedBy: string;
  sha256: string | null;
  sizeBytes: number;
  mime: string;
  status: string;
  scannedAt: Date | null;
}

/** Whether `c` may stand in for the requested upload (the lookup query applies the same rule). */
export function isReusable(
  c: ReuseCandidate,
  want: { userId: string; sha256: string; sizeBytes: number; mime: string },
  now: Date,
): boolean {
  return (
    c.uploadedBy === want.userId &&
    c.sha256 === want.sha256 &&
    c.sizeBytes === want.sizeBytes &&
    c.mime === want.mime &&
    c.status === "clean" &&
    c.scannedAt !== null &&
    now.getTime() - c.scannedAt.getTime() <= REUSE_WINDOW_MS
  );
}

/** The oldest scan time a reusable source may have. */
export const reuseSince = (now: Date): Date => new Date(now.getTime() - REUSE_WINDOW_MS);

/** Hex SHA-256 of stored bytes: the server's own check of the client's fingerprint. */
export const sha256Of = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
