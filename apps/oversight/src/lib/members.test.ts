import assert from "node:assert/strict";
import { test } from "node:test";

import type { AccessOfficial } from "@academorix/oversight-api";

import {
  changesOf,
  hasActions,
  isChanged,
  memberDraftOf,
  reachChoiceOf,
  reachInputOf,
  roleChoices,
  rowActions,
  sameReach,
} from "./members.ts";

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
    can: { remind: false, remove: true },
    remindedToday: false,
    ...over,
  }) as AccessOfficial;

test("the reach a form can edit is the whole authority or one office", () => {
  assert.deepEqual(reachChoiceOf({ kind: "all" }), { kind: "all" });
  assert.deepEqual(reachChoiceOf({ kind: "office", officeId: "north" }), {
    kind: "office",
    officeId: "north",
  });
});

test("a reach the invitation fixed (a sport, public facts, read only) is not edited", () => {
  assert.equal(reachChoiceOf({ kind: "public_facts" }), null);
  assert.equal(reachChoiceOf({ kind: "read_only" }), null);
  assert.equal(
    reachChoiceOf({ kind: "sport", sport: "swimming", organisation: { en: "Federation" } }),
    null,
  );
});

test("the wire reach carries no area and no sport limit", () => {
  assert.deepEqual(reachInputOf({ kind: "all" }), {
    allReach: true,
    officeIds: [],
    areaIds: [],
    sports: null,
  });
  assert.deepEqual(reachInputOf({ kind: "office", officeId: "north" }), {
    allReach: false,
    officeIds: ["north"],
    areaIds: [],
    sports: null,
  });
});

test("two reaches are the same when kind and office agree", () => {
  assert.equal(sameReach({ kind: "all" }, { kind: "all" }), true);
  assert.equal(sameReach({ kind: "all" }, { kind: "office", officeId: "n" }), false);
  assert.equal(
    sameReach({ kind: "office", officeId: "n" }, { kind: "office", officeId: "s" }),
    false,
  );
  assert.equal(sameReach(null, null), true);
  assert.equal(sameReach(null, { kind: "all" }), false);
});

test("only what the draft changed is sent, and nothing is sent when nothing changed", () => {
  const o = official();
  assert.equal(isChanged(changesOf(o, memberDraftOf(o))), false);
  assert.deepEqual(changesOf(o, { ...memberDraftOf(o), role: "analyst" }), { role: "analyst" });
  assert.deepEqual(changesOf(o, { ...memberDraftOf(o), admin: true }), { admin: true });
  assert.deepEqual(changesOf(o, { ...memberDraftOf(o), reach: { kind: "all" } }), {
    reach: { allReach: true, officeIds: [], areaIds: [], sports: null },
  });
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

test("a suspension is lifted by an administrator, and a suspended member is not suspended again", () => {
  const suspended = rowActions(official({ status: "suspended" }), true);
  assert.equal(suspended.lift, true);
  assert.equal(suspended.suspend, false);
  assert.equal(rowActions(official({ status: "suspended" }), false).lift, false);
});

test("a row with nothing to offer has no menu", () => {
  assert.equal(
    hasActions(rowActions(official({ can: { remind: false, remove: false } }), false)),
    false,
  );
  assert.equal(hasActions(rowActions(official(), false)), true);
});
