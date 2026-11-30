import assert from "node:assert/strict";
import { test } from "node:test";

import type { AccessOfficial } from "@academorix/oversight-api";

import {
  changesOf,
  hasActions,
  isChanged,
  memberDraftOf,
  membersQuery,
  reachGrantOf,
  roleChoices,
  rowActions,
  sameGrant,
} from "../members.function.ts";

const official = (over: Partial<AccessOfficial> = {}): AccessOfficial =>
  ({
    official: { id: "off_1", name: { en: "A" }, initials: "A", role: "inspector" },
    role: "inspector",
    extraRoles: [],
    reach: { kind: "office", officeId: "north" },
    signIn: { methods: ["sso"], passkey: false },
    blocked: false,
    lastActiveAt: null,
    isYou: false,
    admin: false,
    status: "active",
    source: "invite",
    revision: "r1",
    can: { remind: false, remove: true, resend: false },
    remindedToday: false,
    ...over,
  }) as AccessOfficial;

const WHOLE = { allReach: true, officeIds: [], areaIds: [], sports: null };

test("a row's reach is the grant the picker edits: the whole authority, offices, areas or sports", () => {
  assert.deepEqual(reachGrantOf({ kind: "all" }), WHOLE);
  assert.deepEqual(reachGrantOf({ kind: "office", officeId: "north" }), {
    allReach: false,
    officeIds: ["north"],
    areaIds: [],
    sports: null,
  });
  assert.deepEqual(reachGrantOf({ kind: "offices", officeIds: ["n", "s"], sports: ["swimming"] }), {
    allReach: false,
    officeIds: ["n", "s"],
    areaIds: [],
    sports: ["swimming"],
  });
  assert.deepEqual(reachGrantOf({ kind: "areas", areaIds: ["a1"] }), {
    allReach: false,
    officeIds: [],
    areaIds: ["a1"],
    sports: null,
  });
  assert.deepEqual(reachGrantOf({ kind: "sports", sports: ["karate"] }), {
    allReach: true,
    officeIds: [],
    areaIds: [],
    sports: ["karate"],
  });
});

test("a reach the invitation fixed (a sport, public facts, read only) is not edited", () => {
  assert.equal(reachGrantOf({ kind: "public_facts" }), null);
  assert.equal(reachGrantOf({ kind: "read_only" }), null);
  assert.equal(
    reachGrantOf({ kind: "sport", sport: "swimming", organisation: { en: "Federation" } }),
    null,
  );
});

test("two grants are the same when they name the same places and sports, in any order", () => {
  assert.equal(sameGrant(WHOLE, WHOLE), true);
  assert.equal(
    sameGrant(
      { allReach: false, officeIds: ["a", "b"], areaIds: [], sports: null },
      { allReach: false, officeIds: ["b", "a", "a"], areaIds: [], sports: null },
    ),
    true,
  );
  assert.equal(
    sameGrant(WHOLE, { allReach: false, officeIds: ["a"], areaIds: [], sports: null }),
    false,
  );
  assert.equal(
    sameGrant(
      { allReach: true, officeIds: [], areaIds: [], sports: ["karate"] },
      { allReach: true, officeIds: [], areaIds: [], sports: null },
    ),
    false,
  );
  assert.equal(sameGrant(null, null), true);
  assert.equal(sameGrant(null, WHOLE), false);
});

test("only what the draft changed is sent, and nothing is sent when nothing changed", () => {
  const o = official();
  assert.equal(isChanged(changesOf(o, memberDraftOf(o))), false);
  assert.deepEqual(changesOf(o, { ...memberDraftOf(o), role: "analyst" }), { role: "analyst" });
  assert.deepEqual(changesOf(o, { ...memberDraftOf(o), admin: true }), { admin: true });
  assert.deepEqual(changesOf(o, { ...memberDraftOf(o), reach: WHOLE }), { reach: WHOLE });
  // The same offices chosen in another order are no change.
  const two = official({ reach: { kind: "offices", officeIds: ["n", "s"] } });
  assert.equal(
    isChanged(
      changesOf(two, {
        ...memberDraftOf(two),
        reach: { allReach: false, officeIds: ["s", "n"], areaIds: [], sports: null },
      }),
    ),
    false,
  );
});

test("a fixed reach is never part of a change", () => {
  const o = official({ reach: { kind: "public_facts" } });
  assert.equal(memberDraftOf(o).reach, null);
  assert.equal(isChanged(changesOf(o, memberDraftOf(o))), false);
});

test("the member's own role stays selectable when the invitation does not offer it", () => {
  assert.deepEqual(roleChoices(["analyst", "inspector"], "analyst"), ["analyst", "inspector"]);
  assert.deepEqual(roleChoices(["analyst"], "auditor"), ["auditor", "analyst"]);
});

test("only an administrator edits or suspends, never your own account, never an invitation", () => {
  const active = rowActions(official(), true);
  assert.equal(active.edit, true);
  assert.equal(active.suspend, true);
  assert.equal(active.withdraw, false);
  assert.equal(rowActions(official(), false).edit, false);
  assert.equal(rowActions(official({ isYou: true }), true).suspend, false);
  const invitation = rowActions(official({ status: "waiting_approval" }), true);
  assert.equal(invitation.edit, false);
  assert.equal(invitation.suspend, false);
  assert.equal(invitation.withdraw, true);
  assert.equal(invitation.remove, false);
});

test("an invitation is sent again when the server says so, and says when otherwise", () => {
  const ready = rowActions(
    official({ status: "waiting_approval", can: { remind: false, remove: true, resend: true } }),
    true,
  );
  assert.equal(ready.resend, true);
  assert.equal(ready.resendWait, false);
  const soon = rowActions(
    official({
      status: "waiting_approval",
      can: { remind: false, remove: true, resend: false },
      resendAt: "2026-11-16T09:10:00Z",
    }),
    true,
  );
  assert.equal(soon.resend, false);
  assert.equal(soon.resendWait, true);
  // Waiting is a line of words in the row: it adds no menu item of its own.
  assert.equal(hasActions({ ...soon, remove: false, withdraw: false, remind: false }), false);
  // A member who has signed in has no invitation to send.
  assert.equal(
    rowActions(official({ can: { remind: false, remove: true, resend: true } }), true).resend,
    false,
  );
});

test("a suspension is lifted by an administrator, and a suspended member is not suspended again", () => {
  const suspended = rowActions(official({ status: "suspended" }), true);
  assert.equal(suspended.lift, true);
  assert.equal(suspended.suspend, false);
  assert.equal(rowActions(official({ status: "suspended" }), false).lift, false);
});

test("a row with nothing to offer has no menu", () => {
  assert.equal(
    hasActions(
      rowActions(official({ can: { remind: false, remove: false, resend: false } }), false),
    ),
    false,
  );
  assert.equal(hasActions(rowActions(official(), false)), true);
});

test("the list asks the server only for the filters that are set, a search trimmed and cut to 80", () => {
  assert.deepEqual(membersQuery({ state: "all", source: "all", q: "  " }), {});
  assert.deepEqual(membersQuery({ state: "blocked", source: "scim", q: " sam " }), {
    state: "blocked",
    source: "scim",
    q: "sam",
  });
  assert.equal(membersQuery({ state: "all", source: "all", q: "x".repeat(200) }).q?.length, 80);
});
