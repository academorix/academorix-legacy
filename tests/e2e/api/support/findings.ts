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
  response: { status: number; code?: string; body: string };
  traceId?: string;
  source?: string;
}

export const REPORT_DIR = fileURLToPath(new URL("../report", import.meta.url));
export const FINDINGS_DIR = join(REPORT_DIR, ".findings");

const SECRET_KEY = /pass(word)?|secret|token|authorization|cookie|api[-_]?key|csrf|signature/i;

/** Deep copy with secret-looking keys and bearer values blanked, strings capped. */
export function redact(v: unknown, depth = 0): unknown {
  if (typeof v === "string") return v.length > 300 ? `${v.slice(0, 300)}…(${v.length} chars)` : v;
  if (v === null || typeof v !== "object" || depth > 6) return v;
  if (Array.isArray(v)) return v.slice(0, 10).map((x) => redact(x, depth + 1));
  return Object.fromEntries(
    Object.entries(v).map(([k, x]) => [
      k,
      SECRET_KEY.test(k) ? "[redacted]" : redact(x, depth + 1),
    ]),
  );
}

export function record(f: Omit<Finding, "response" | "traceId"> & { res: ApiResponse }): Finding {
  const { res, ...rest } = f;
  const finding: Finding = {
    ...rest,
    request: redact(rest.request) as Finding["request"],
    response: {
      status: res.status,
      ...(res.code ? { code: res.code } : {}),
      body: String(redact(res.text.replace(/Bearer\s+[\w.~+/=-]+/g, "Bearer [redacted]"))),
    },
    ...(res.traceId ? { traceId: res.traceId } : {}),
  };
  mkdirSync(FINDINGS_DIR, { recursive: true });
  appendFileSync(join(FINDINGS_DIR, `${process.pid}.jsonl`), `${JSON.stringify(finding)}\n`);
  return finding;
}

export const findingsPath = (name: string): string => join(dirname(FINDINGS_DIR), name);
