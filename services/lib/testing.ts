import { readFileSync } from "node:fs";

import type { ModuleKey } from "@academorix/api";
import { newPublicId } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";

import { authAs } from "./synthetic-auth";

/*
 * Test helpers. Endpoint tests call services through `~encore/clients` with an explicit
 * `authData` — the same object the authHandler would produce — so isolation tests exercise
 * the real handlers, RLS and filters without any credential or secret.
 */
export { authAs, grant } from "./synthetic-auth";

/** A unique, valid slug / ltree label for a test tenant. */
export function testSlug(prefix = "t"): string {
  return `${prefix}${Math.random().toString(36).slice(2, 10)}`;
}

export const idem = () => `test-${newPublicId("event")}`;

// --- module gates (ACA-2583, services/lib/module-gate.ts) ---------------------------------------
// Switch a module for one academy as a platform operator would, read a refusal's stable code, and
// list a file's exposed endpoints so a gate test notices a new endpoint that skips the gate.

/** A platform operator with a second factor: the only caller that may set a flag override. */
export const gateTestOperator = {
  ...authAs({ tenantID: null, operator: true }),
  secondFactor: "totp" as const,
};

/**
 * The override request that turns `key` on (true), off (false) or back to the catalogue default
 * (null) for one academy at the tenant layer. The test sends it with its own `config` client (a
 * lib module can't make the call: Encore attributes it to a service) and then resets its gate.
 */
export const moduleOverride = (tenantId: string, key: ModuleKey, value: boolean | null) => ({
  idempotencyKey: idem(),
  layer: "tenant" as const,
  tenantId,
  key,
  value,
  reason: "module gate test",
});

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** A refusal's stable code (`details.fields[{ field: "code" }]`), else its transport code. */
export function refusalCode(e: unknown): string {
  if (!isRecord(e)) return String(e);
  const details = e.details;
  const fields: unknown[] =
    isRecord(details) && Array.isArray(details.fields) ? details.fields : [];
  for (const f of fields)
    if (isRecord(f) && f.field === ERROR_CODE_FIELD && typeof f.message === "string")
      return f.message;
  return typeof e.code === "string" ? e.code : String(e);
}

/** `ok` for an answer, else the refusal's stable code (`refusalCode`). */
export async function outcomeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return refusalCode(e);
  }
}

/** One `export const <name> = api(...)` of a file: its name, whether it is exposed, its text. */
export interface DeclaredEndpoint {
  name: string;
  exposed: boolean;
  body: string;
}

/** Every endpoint declared in `file` (an absolute path), in file order. */
export function declaredEndpoints(file: string): DeclaredEndpoint[] {
  const parts = readFileSync(file, "utf8").split(/\nexport const (\w+) = api\b/);
  const out: DeclaredEndpoint[] = [];
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const name = parts[i];
    const body = parts[i + 1];
    if (name === undefined || body === undefined) continue;
    // The options object comes first and holds no nested braces.
    const options = body.slice(0, body.indexOf("}") + 1);
    out.push({ name, exposed: /expose:\s*true/.test(options), body });
  }
  return out;
}

/** The names of the exposed endpoints declared in `files`, sorted. */
export function exposedEndpoints(files: readonly string[]): string[] {
  return files
    .flatMap((f) => declaredEndpoints(f))
    .filter((e) => e.exposed)
    .map((e) => e.name)
    .sort();
}

/** The exposed endpoints in `files` whose handler calls the module gate for `key`, sorted. */
export function endpointsGatedAs(files: readonly string[], key: ModuleKey): string[] {
  const call = new RegExp(`\\brequireModule(?:ForAcademy)?\\(\\s*"${key}"`);
  return files
    .flatMap((f) => declaredEndpoints(f))
    .filter((e) => e.exposed && call.test(e.body))
    .map((e) => e.name)
    .sort();
}
