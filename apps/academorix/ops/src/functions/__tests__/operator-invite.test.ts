import assert from "node:assert/strict";
import { test } from "node:test";

import { operatorInviteInput, operatorInviteProblems } from "../operator-invite.function.ts";

const ok = {
  email: " Nadia@Figentra.com ",
  name: "  Nadia   Haddad ",
  capabilities: ["support"],
  reason: "Joins the support rota on Monday",
};

test("an invite needs a work email, a name, a capability and a reason", () => {
  assert.deepEqual(operatorInviteProblems(ok), []);
  assert.deepEqual(operatorInviteProblems({ ...ok, email: "usr_0123" }), ["email"]);
  assert.deepEqual(operatorInviteProblems({ ...ok, name: "   " }), ["name"]);
  assert.deepEqual(operatorInviteProblems({ ...ok, capabilities: [] }), ["capabilities"]);
  assert.deepEqual(operatorInviteProblems({ ...ok, reason: "short" }), ["reason"]);
  assert.deepEqual(operatorInviteProblems({ email: "", name: "", capabilities: [], reason: "" }), [
    "email",
    "name",
    "capabilities",
    "reason",
  ]);
});

test("the request is trimmed, and the address is lower case as the server keeps it", () => {
  assert.deepEqual(operatorInviteInput(ok), {
    email: "nadia@figentra.com",
    name: "Nadia Haddad",
    capabilities: ["support"],
    reason: "Joins the support rota on Monday",
  });
});
