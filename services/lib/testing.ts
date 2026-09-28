import { newPublicId } from "@academorix/db";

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
