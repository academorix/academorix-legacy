/**
 * @file upload-url.ts
 * @description Purpose: the upload URL's shape: the single-use upload token rides the QUERY of the
 * sensitive raw endpoint `PUT /file-uploads`, never a path segment (ACA-2952 trace leak f2).
 * Boundary: pure string work, no I/O. Runtime: node (services). Governing contract:
 * apps/academorix/docs/src/internal/standards/security.md ("A token never rides a URL path").
 */

/*
 * Encore records the URL PATH of every request, sensitive or not (trace/protocol.rs:228), so the
 * token left the path. The uploader PUTs the URL it was given, exactly like a presigned bucket URL,
 * so the query is the one place every client already sends: no client changes. On a sensitive
 * endpoint Encore keeps no query (the recorded path is `uri.path()`, api/endpoint.rs:724, and the
 * payload is written as '<redacted>', protocol.rs:262; `path_and_query` is never written).
 */

/** The query parameter that carries the upload token. */
export const UPLOAD_TOKEN_PARAM = "t";

/** The upload URL for one minted token: `<api>/file-uploads?t=<token>`. */
export function uploadUrlFor(apiBaseUrl: string, token: string): string {
  return `${apiBaseUrl.replace(/\/$/, "")}/file-uploads?${UPLOAD_TOKEN_PARAM}=${encodeURIComponent(token)}`;
}

/**
 * The token of a `PUT /file-uploads?t=<token>` request URL (`req.url`, path and query), or "" when
 * it carries none. A token anywhere else (a path segment) is not read.
 */
export function uploadTokenOf(requestUrl: string | undefined): string {
  const url = new URL(requestUrl ?? "", "http://upload.invalid");
  if (url.pathname.replace(/\/$/, "") !== "/file-uploads") return "";
  return url.searchParams.get(UPLOAD_TOKEN_PARAM) ?? "";
}
