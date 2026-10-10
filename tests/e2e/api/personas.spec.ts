import { asRecord } from "./support/api-client";
import { expectAllowed, expectDenied } from "./support/expect";
import { expect, test } from "./support/fixtures";
import { PERSONA_KEYS } from "./support/personas";

/*
 * The fixtures themselves: every persona signs in from the demo seed and acts in Elite, and the
 * server (not the UI) decides what each may read (AGENTS.md rule 5).
 */
for (const persona of PERSONA_KEYS) {
  test(`${persona} has a session in Elite`, async ({ as }) => {
    const client = await as(persona);
    const me = expectAllowed(await client.get("/identity/me"), `/identity/me as ${persona}`);
    expect(asRecord(me.json).activeTenantId, "an active academy").toEqual(expect.any(String));
  });
}

test("finance can read invoices; coach and guardian cannot", async ({ as }) => {
  expectAllowed(await (await as("finance")).get("/commerce/admin/invoices"), "finance");
  expectDenied(await (await as("coach")).get("/commerce/admin/invoices"), [403, 404], "coach");
  expectDenied(
    await (await as("guardian")).get("/commerce/admin/invoices"),
    [403, 404],
    "guardian",
  );
});

test("a request without credentials is refused, not served", async ({ anon }) => {
  expectDenied(await anon.get("/identity/me"), [401], "anonymous /identity/me");
});
