import { typeAllows } from "@academorix/api";

/*
 * The business-type gate's answer, free of Encore so it is tested as plain code (CTO ruling 2 and
 * the FIG-88 ruling of 28 Nov, ACA-2583). makeTypeGate (./module-gate.ts) and config's moduleFlag
 * both decide through it.
 *
 * No type known (no academy row, or tenancy unreachable) narrows nothing: the type decides what an
 * academy shows, not who may see it, and each endpoint's own permission checks still apply. That
 * fail-open is never silent: every decision taken without a type writes one structured warn line
 * (code `module_type_unknown`, the module key, the reason `no_row` | `tenancy_error` and the
 * academy id; never a name), counted by module and reason from the logs
 * (apps/academorix/docs/src/internal/runbooks/incident.md). The sink is passed in, so a test can watch it.
 */

/** How long an academy's type is kept, and how many academies at most (as the flag gates). */
export const TTL_MS = 30_000;
export const MAX_ENTRIES = 5000;

/** One academy's business type and the modules an operator added to it for the academy. */
export interface AcademyType {
  businessType: string;
  added: readonly string[];
}

/**
 * One academy's business type, as the service's own `tenancy` client answers it
 * (`tenancy.typeModules`); null when there is no academy row.
 */
export type TypeRead = (tenantId: string) => Promise<AcademyType | null>;

/** Why the type is unknown: no academy row, or tenancy could not be read. */
export type TypeUnknownReason = "no_row" | "tenancy_error";

/** A read's outcome: the type, or why it is unknown (with the error's name, never its message). */
export type TypeAnswer =
  | { known: true; type: AcademyType }
  | { known: false; reason: "no_row" }
  | { known: false; reason: "tenancy_error"; error: string };

/** The stable code of the fail-open log line. */
export const TYPE_UNKNOWN_CODE = "module_type_unknown";

/** The fail-open log line's fields: ids and keys only. */
export type TypeUnknownLine = {
  code: typeof TYPE_UNKNOWN_CODE;
  module: string;
  reason: TypeUnknownReason;
  tenantId: string;
  error?: string;
};

/** Where a fail-open decision is reported: one log line per decision. */
export interface FailOpenSink {
  log(line: TypeUnknownLine): void;
}

/** Reads the academy's type, telling "no academy row" apart from "tenancy unreachable". */
export async function readType(read: TypeRead, tenantId: string): Promise<TypeAnswer> {
  try {
    const type = await read(tenantId);
    return type ? { known: true, type } : { known: false, reason: "no_row" };
  } catch (e) {
    return {
      known: false,
      reason: "tenancy_error",
      error: e instanceof Error ? e.name : "unknown",
    };
  }
}

/**
 * Does the answer let the academy have `key`? A known type decides by its rule (`typeAllows`). An
 * unknown one lets it in and reports the fail-open to `sink`: one log line.
 */
export function typeVerdict(
  answer: TypeAnswer,
  key: string,
  tenantId: string,
  sink: FailOpenSink,
): boolean {
  if (answer.known) return typeAllows(answer.type.businessType, key, answer.type.added);
  sink.log(
    answer.reason === "tenancy_error"
      ? {
          code: TYPE_UNKNOWN_CODE,
          module: key,
          reason: answer.reason,
          tenantId,
          error: answer.error,
        }
      : { code: TYPE_UNKNOWN_CODE, module: key, reason: answer.reason, tenantId },
  );
  return true;
}

/**
 * The type gate's cached answer: one read per academy kept TTL_MS. "No academy row" is kept like a
 * type; an unreadable tenancy is not, so the next call asks again. Every decision without a type
 * is reported to `sink`, cached or not.
 */
export function typeAnswers(read: TypeRead, sink: FailOpenSink) {
  const cache = new Map<string, { answer: TypeAnswer; at: number }>();

  async function typeOf(tenantId: string): Promise<TypeAnswer> {
    const hit = cache.get(tenantId);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.answer;
    const answer = await readType(read, tenantId);
    if (!answer.known && answer.reason === "tenancy_error") return answer;
    cache.set(tenantId, { answer, at: Date.now() });
    if (cache.size > MAX_ENTRIES) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    return answer;
  }

  return {
    /** Does the academy's type (plus its added modules) let it have the module? */
    async moduleOn(key: string, tenantId: string): Promise<boolean> {
      return typeVerdict(await typeOf(tenantId), key, tenantId, sink);
    },

    /** Drop the cached answers (an operator's addition changes them). */
    reset: () => cache.clear(),
  };
}
