import { ATTESTATION_KEYS } from "@academorix/api";
import { pgArrayLiteral } from "@academorix/db";

/*
 * How config reads the attestation ledger (ACA-2587) into the flag layering, free of Encore so it
 * is tested as plain code (ACA-2630, 22d round 4b).
 *
 * The bug this file closes: the ledger query bound a JavaScript array to `ANY(?::text[])`.
 * MikroORM's `em.execute` writes an array parameter into the SQL as a comma list, so Postgres got
 * `ANY('a', 'b'::text[])` and answered 42601 `syntax error at or near ","`. While any attestation
 * flag was switched on for the platform, every flag read failed with it and config served the
 * catalogue only (`source: "defaults"`): an academy's stored module OFF stopped refusing, the AI
 * kill switch read off, and the Ops console's attestation list answered an internal error. The
 * query now binds one Postgres array literal (`pgArrayLiteral` from @academorix/db), a single text
 * parameter.
 *
 * And so that a ledger that can't be read never takes every other flag with it: the store's
 * answer still stands, with each attestation flag back at its catalogue default (off everywhere;
 * attestationCatalogueProblems in @academorix/api checks it). An attestation that can't be shown
 * to hold never reads on, and an academy's override OFF keeps refusing.
 */

/** The newest ledger row per attestation key: one row per key, newest first by time then id. */
export const LATEST_ATTESTATIONS_SQL = `SELECT DISTINCT ON (key) id::text AS id, key, state, version, actor::text AS actor, at
         FROM flag_attestations
        WHERE key = ANY(?::text[])
        ORDER BY key, at DESC, id DESC`;

/** The parameters of LATEST_ATTESTATIONS_SQL: the attestation keys as one array literal. */
export const latestAttestationsParams = (): [string] => [pgArrayLiteral(ATTESTATION_KEYS)];

/**
 * The global overrides with every attestation flag removed, for a read whose ledger could not be
 * read: each attestation flag then reads its catalogue default (off), every other override stands.
 * Pure; the input is not changed.
 */
export function withoutAttestationFlags(
  global: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...global };
  for (const key of ATTESTATION_KEYS) delete out[key];
  return out;
}
