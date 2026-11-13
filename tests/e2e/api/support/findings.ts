import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { ApiResponse } from "./api-client";

/*
 * Findings are appended as JSON lines, one file per worker process (no write races), under
 * report/.findings/. The reporter (findings-reporter.ts) merges them into findings.json and
 * FINDINGS.md at the end of the run.
 */
export type Severity = "5xx" | "wrong-status" | "schema-gap" | "isolation";

export interface Finding {
  severity: Severity;
  /** Which sweep or scenario produced it: auth | malformed | valid | cross-tenant | scenario. */
  check: string;
  service: string;
  endpoint: string;
  method: string;
  path: string;
  persona: string;
  /** Why this is a finding, in one line. */
  summary: string;
  request: { query?: unknown; body?: unknown; headers?: Record<string, string> };
  response: { status: number; code?: string; errorCode?: string; body: string };
  /** A 4xx without a stable code: its baseline key (error-code.ts `gapKey`). */
  gap?: string;
  /** The gap is listed in the committed baseline (reported, not failed). */
  known?: boolean;
  traceId?: string;
  source?: string;
}

export const REPORT_DIR = fileURLToPath(new URL("../report", import.meta.url));
export const FINDINGS_DIR = join(REPORT_DIR, ".findings");
/** Known 4xx-without-a-stable-code gaps (committed; rewrite with API_SWEEP_BASELINE=write). */
export const BASELINE_PATH = fileURLToPath(
  new URL("../stable-code-baseline.json", import.meta.url),
);

/**
 * Keys whose value is a credential wherever they appear: session / access / refresh tokens,
 * passwords, the TOTP secret and its `otpauth://` URI, backup codes, one-time codes, keys.
 */
const SECRET_KEY =
  /pass(word)?|secret|token|authorization|cookie|api[-_]?key|csrf|signature|totp|otp|backup|recovery|verifier|challenge/i;
/** An error code (`not_found`, `identity_step_up_no_factor`, `INVALID_ORIGIN`) is kept; any other `code` is a credential. */
const ERROR_CODE = /^(?:[a-z]+(?:_[a-z0-9]+)*|[A-Z]+(?:_[A-Z0-9]+)*)$/;

/** A string with every credential-shaped part blanked: link tokens, bearers, JWTs, OTP URIs, cookies. */
export function scrub(s: string): string {
  return s
    .replace(/otpauth:\/\/[^\s"'`]+/gi, "otpauth://[redacted]")
    .replace(/\bBearer\s+[\w.~+/=-]+/gi, "Bearer [redacted]")
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[jwt]")
    .replace(
      /((?:^|[?&#\s;,])(?:token|code|secret|otp|key|password|access_token|refresh_token|id_token|state)=)[^&\s"'`#]+/gi,
      "$1[redacted]",
    )
    .replace(
      /((?:session_token|session_data|two_factor|trust_device)=)[^;\s"'`]+/gi,
      "$1[redacted]",
    );
}

/** A path with its query string and fragment dropped (a magic link's `?token=` is a credential). */
export const safePath = (path: string): string => path.replace(/[?#].*$/, "");

/** Deep copy with secret-looking keys and credential-shaped strings blanked, strings capped. */
export function redact(v: unknown, depth = 0): unknown {
  if (typeof v === "string") {
    const s = scrub(v);
    return s.length > 300 ? `${s.slice(0, 300)}…(${s.length} chars)` : s;
  }
  if (v === null || typeof v !== "object" || depth > 6) return v;
  if (Array.isArray(v)) return v.slice(0, 10).map((x) => redact(x, depth + 1));
  return Object.fromEntries(
    Object.entries(v).map(([k, x]) => [
      k,
      SECRET_KEY.test(k) ||
      (/^code$/i.test(k) && !(typeof x === "string" && ERROR_CODE.test(x)) && x !== undefined)
        ? "[redacted]"
        : redact(x, depth + 1),
    ]),
  );
}

/** A response body safe to write anywhere: parsed and redacted when JSON, scrubbed otherwise. */
export function safeBody(text: string, max = 2000): string {
  let out: string;
  try {
    out = JSON.stringify(redact(JSON.parse(text)));
  } catch {
    out = scrub(text);
  }
  return out.length > max ? `${out.slice(0, max)}…(${out.length} chars)` : out;
}

export function record(f: Omit<Finding, "response" | "traceId"> & { res: ApiResponse }): Finding {
  const { res, ...rest } = f;
  const finding: Finding = {
    ...rest,
    path: safePath(rest.path),
    summary: scrub(rest.summary),
    request: redact(rest.request) as Finding["request"],
    response: {
      status: res.status,
      ...(res.code ? { code: res.code } : {}),
      ...(res.errorCode ? { errorCode: res.errorCode } : {}),
      body: safeBody(res.text, 300),
    },
    ...(res.traceId ? { traceId: res.traceId } : {}),
  };
  mkdirSync(FINDINGS_DIR, { recursive: true });
  appendFileSync(join(FINDINGS_DIR, `${process.pid}.jsonl`), `${JSON.stringify(finding)}\n`);
  return finding;
}

export const findingsPath = (name: string): string => join(dirname(FINDINGS_DIR), name);
