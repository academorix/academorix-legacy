import assert from "node:assert/strict";
import { test } from "node:test";

import { breakGlassFor, breakGlassGroup, groupsOf, operatorsGroupAnswer } from "./break-glass.ts";

/* ACA-2928 w2: break-glass is only for the named Access group of operators. The group is read from
   the verified token's claims, or from the Access identity endpoint; anything unreadable refuses. */

const GROUP = "academorix-ops-break-glass";
const OPS = "op@academorix.com";
const TOKEN = "header.payload.signature";
const req = (token: string | null = TOKEN) =>
  new Request(
    "https://staging.ops.academorix.com/ops-maintenance",
    token ? { method: "POST", headers: { "cf-access-jwt-assertion": token } } : { method: "POST" },
  );

/** An identity endpoint stand-in that records what it was asked. */
function identity(body: unknown, status = 200) {
  const seen: { url: string; cookie: string | null }[] = [];
  const f = (async (url: string | URL, init?: RequestInit) => {
    seen.push({ url: String(url), cookie: new Headers(init?.headers).get("cookie") });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { f, seen };
}
const unused = (async () => {
  throw new Error("the identity endpoint must not be asked");
}) as unknown as typeof fetch;

test("the group is configuration: empty or unset means break-glass is off", () => {
  assert.equal(breakGlassGroup({}), null);
  assert.equal(breakGlassGroup({ BREAK_GLASS_ACCESS_GROUP: "   " }), null);
  assert.equal(breakGlassGroup({ BREAK_GLASS_ACCESS_GROUP: ` ${GROUP} ` }), GROUP);
});

test("groups are read from a claim list of strings or {id, name} objects, or custom.groups", () => {
  assert.deepEqual(groupsOf({ groups: [GROUP, " other ", "", 7] }), [GROUP, "other"]);
  assert.deepEqual(groupsOf({ groups: [{ id: "g-123", name: GROUP, email: "x@y" }] }), [
    "g-123",
    GROUP,
  ]);
  assert.deepEqual(groupsOf({ custom: { groups: [GROUP] } }), [GROUP]);
  assert.equal(groupsOf({ email: OPS }), null);
  assert.equal(groupsOf(null), null);
  assert.deepEqual(groupsOf({ groups: [] }), []);
});

test("disabled when no group is configured; never asks anyone", async () => {
  assert.equal(
    await operatorsGroupAnswer(req(), { email: OPS, groups: [GROUP] }, null, unused),
    "disabled",
  );
});

test("token groups decide when the token carries them: member yes, anyone else no", async () => {
  assert.equal(
    await operatorsGroupAnswer(req(), { email: OPS, groups: [GROUP] }, GROUP, unused),
    "yes",
  );
  assert.equal(
    await operatorsGroupAnswer(
      req(),
      { email: "someone@academorix.com", groups: ["staff"] },
      GROUP,
      unused,
    ),
    "no",
  );
  assert.equal(await operatorsGroupAnswer(req(), { email: OPS, groups: [] }, GROUP, unused), "no");
  // No email = no person: refused.
  assert.equal(
    await operatorsGroupAnswer(req(), { email: null, groups: [GROUP] }, GROUP, unused),
    "no",
  );
});

test("without token groups, the identity endpoint on this host is asked with this request's Access token", async () => {
  const yes = identity({ email: "Op@Academorix.com", groups: [{ id: "g-1", name: GROUP }] });
  assert.equal(await operatorsGroupAnswer(req(), { email: OPS }, GROUP, yes.f), "yes");
  assert.deepEqual(yes.seen, [
    {
      url: "https://staging.ops.academorix.com/cdn-cgi/access/get-identity",
      cookie: `CF_Authorization=${TOKEN}`,
    },
  ]);
  // By group id too.
  assert.equal(await operatorsGroupAnswer(req(), { email: OPS }, "g-1", yes.f), "yes");
  // Another Access user (not in the group, or no groups at all) is refused.
  const other = identity({ email: OPS, groups: [{ id: "g-2", name: "staff" }] });
  assert.equal(await operatorsGroupAnswer(req(), { email: OPS }, GROUP, other.f), "no");
  const noGroups = identity({ email: OPS });
  assert.equal(await operatorsGroupAnswer(req(), { email: OPS }, GROUP, noGroups.f), "no");
});

test("anything unreadable is 'unknown' (refused): a failing endpoint, bad JSON, another person, no token", async () => {
  const cases = [
    identity({ email: OPS, groups: [GROUP] }, 401).f,
    identity({ email: OPS, groups: [GROUP] }, 500).f,
    identity("not json").f,
    identity(null).f,
    identity({ email: "someone@academorix.com", groups: [GROUP] }).f,
    (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch,
  ];
  for (const f of cases)
    assert.equal(await operatorsGroupAnswer(req(), { email: OPS }, GROUP, f), "unknown");
  assert.equal(await operatorsGroupAnswer(req(null), { email: OPS }, GROUP, unused), "unknown");
});

test("breakGlassFor: null without an Access email; the check is lazy and carries the group", async () => {
  assert.equal(breakGlassFor(req(), { email: null }, { BREAK_GLASS_ACCESS_GROUP: GROUP }), null);
  const off = breakGlassFor(req(), { email: OPS, groups: [GROUP] }, {}, unused);
  assert.deepEqual([off?.email, off?.group], [OPS, null]);
  assert.equal(await off?.check(), "disabled");
  const on = breakGlassFor(
    req(),
    { email: OPS, groups: [GROUP] },
    { BREAK_GLASS_ACCESS_GROUP: GROUP },
    unused,
  );
  assert.deepEqual([on?.email, on?.group], [OPS, GROUP]);
  assert.equal(await on?.check(), "yes");
});
