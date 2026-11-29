import { expect } from "@playwright/test";

import type { ApiResponse } from "./api-client";

/*
 * Assertions for scenario authors. They return the response so a test can keep going, and carry
 * the status, Encore code and trace id in the failure message.
 */
const why = (r: ApiResponse): string =>
  `${r.method} ${r.path} -> ${r.status} ${r.code ?? ""} ${r.message ?? r.text.slice(0, 200)}${r.traceId ? ` (trace ${r.traceId})` : ""}`;

/** The call succeeded (2xx). */
export function expectAllowed(r: ApiResponse, what = "allowed"): ApiResponse {
  expect(r.status, `${what}: ${why(r)}`).toBeGreaterThanOrEqual(200);
  expect(r.status, `${what}: ${why(r)}`).toBeLessThan(300);
  return r;
}

/**
 * The call was refused. Default accepts 401, 403 or 404 (a cross-tenant miss is 404, never a
 * permission hint); pass `status` to pin one. Never a 5xx, never 2xx.
 */
export function expectDenied(
  r: ApiResponse,
  status: number | readonly number[] = [401, 403, 404],
  what = "denied",
): ApiResponse {
  const ok = Array.isArray(status) ? status : [status];
  expect(ok, `${what}: ${why(r)}`).toContain(r.status);
  return r;
}

/** Any 4xx with a stable Encore error code. */
export function expectClientError(r: ApiResponse, code?: string): ApiResponse {
  expect(r.status, why(r)).toBeGreaterThanOrEqual(400);
  expect(r.status, why(r)).toBeLessThan(500);
  expect(r.code, `error code: ${why(r)}`).toBeTruthy();
  if (code) expect(r.code, why(r)).toBe(code);
  return r;
}

/** Not a server error. */
export function expectNo5xx(r: ApiResponse, what = "no server error"): ApiResponse {
  expect(r.status, `${what}: ${why(r)}`).toBeLessThan(500);
  return r;
}
