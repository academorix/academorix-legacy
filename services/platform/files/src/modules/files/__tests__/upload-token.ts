/**
 * @file upload-token.ts
 * @description Purpose: the one way a test reads the single-use upload token out of a minted upload
 * URL (a file's `uploadUrl`, a video part's `url`). Boundary: test helper only, pure string work, no
 * I/O. Runtime: node (vitest under `encore test`). Governing contract: upload-url.ts (the token
 * rides the query, `<api>/file-uploads?t=<token>`, never a path segment; ACA-2952 trace leak f2).
 */

import { UPLOAD_TOKEN_PARAM } from "../actions/upload-url";

/*
 * ACA-4015: since 32c0764d58 the token is in `?t=`, and tests that still took the last path segment
 * handed `storeUpload` the string "file-uploads?t=...". That fails the token pattern, so every call
 * answered 404 before any guard ran, and a "no link can overwrite a stored object" refusal passed
 * without testing anything. This reads `t` and throws when a URL carries none, so a refusal
 * assertion can only pass on the guard it names (same shape as ACA-4006, ae2e44939d).
 */

/** The upload token of a minted upload URL; throws when the URL is missing or carries none. */
export function tokenOf(url: string | null | undefined): string {
  const token = url ? new URL(url).searchParams.get(UPLOAD_TOKEN_PARAM) : null;
  if (!token) throw new Error("expected an upload URL that carries its token");
  return token;
}
