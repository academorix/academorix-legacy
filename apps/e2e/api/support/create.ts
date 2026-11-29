import { randomUUID } from "node:crypto";

import { asRecord, type ApiClient, type ApiResponse } from "./api-client";
import { expectAllowed } from "./expect";

/*
 * Create helpers and cleanup for scenarios. Writes persist in the local database, so a scenario
 * names what it makes with `unique()` and registers an undo with a `Cleanup`; run it in
 * `test.afterEach`. Most of Academorix archives rather than deletes, so an undo is usually an
 * archive call, not a DELETE.
 */

/** A name no other run uses ("e2e-<topic>-<8 hex>"), for display names and slugs. */
export const unique = (topic: string): string => `e2e-${topic}-${randomUUID().slice(0, 8)}`;

/** The first string found at one of `keys` in a response body (e.g. `id`, `athlete.id`). */
export function idFrom(r: ApiResponse, ...keys: string[]): string {
  const body = asRecord(r.json);
  for (const k of keys.length ? keys : ["id"]) {
    let cur: unknown = body;
    for (const part of k.split(".")) cur = asRecord(cur)[part];
    if (typeof cur === "string") return cur;
  }
  throw new Error(
    `no ${keys.join("|") || "id"} in ${r.method} ${r.path} response: ${r.text.slice(0, 200)}`,
  );
}

export class Cleanup {
  private readonly undo: { what: string; run: () => Promise<unknown> }[] = [];

  /** Register an undo; runs last-in-first-out in `run()`. */
  add(what: string, run: () => Promise<unknown>): void {
    this.undo.push({ what, run });
  }

  /** Run every undo, collecting failures instead of throwing on the first. */
  async run(): Promise<string[]> {
    const failures: string[] = [];
    for (const u of this.undo.reverse()) {
      try {
        await u.run();
      } catch (err) {
        failures.push(`${u.what}: ${String(err)}`);
      }
    }
    this.undo.length = 0;
    return failures;
  }
}

/**
 * Create a record with a POST and register `undo` to remove it. Returns the new id.
 *   const id = await createRecord(owner, "/people/athletes", body, cleanup, "athlete.id",
 *     (id) => owner.patch(`/people/athletes/${id}`, { patch: { status: "archived" } }));
 */
export async function createRecord(
  client: ApiClient,
  path: string,
  body: unknown,
  cleanup: Cleanup,
  idKey: string,
  undo?: (id: string) => Promise<unknown>,
): Promise<string> {
  const res = expectAllowed(await client.post(path, body), `create ${path}`);
  const id = idFrom(res, idKey);
  if (undo) cleanup.add(`undo ${path} ${id}`, () => undo(id));
  return id;
}
