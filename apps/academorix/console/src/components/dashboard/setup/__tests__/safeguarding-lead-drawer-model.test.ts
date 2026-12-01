/*
 * ACA-2886: the safeguarding lead drawer's rules. Naming needs a lead and takes an optional deputy;
 * Change takes a new lead, a new deputy or both; the deputy picker never offers the person chosen
 * as lead; the training filter's counts and reasons come from the server's answer as they are; a
 * Change names who it replaces only once the new person accepts, and a first deputy replaces nobody.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type {
  SafeguardingLeadCandidate,
  SafeguardingLeadNomination,
  SafeguardingLeadState,
} from "@academorix/api";

import {
  deputyOptions,
  drawerMode,
  EXCLUSION_KEYS,
  openRequests,
  planSave,
  replaces,
  trainingCounts,
} from "../safeguarding-lead-drawer-model";

const cand = (userId: string, name: string): SafeguardingLeadCandidate => ({
  userId,
  name,
  needsConfirmation: false,
  trainingValidTo: "2027-08-31",
});

const request = (
  id: string,
  position: "lead" | "deputy",
  nomineeName: string,
): SafeguardingLeadNomination => ({
  id,
  nomineeUserId: `usr_${id}`,
  nomineeName,
  nominatedByUserId: "usr_owner",
  nominatedByName: "Olivia Owner",
  position,
  status: "pending",
  createdAt: "2026-11-30T10:00:00.000Z",
  expiresAt: "2026-12-07T10:00:00.000Z",
  decidedAt: null,
});

const state = (over: Partial<SafeguardingLeadState> = {}): SafeguardingLeadState => ({
  canNominate: true,
  open: null,
  openDeputy: null,
  current: { lead: null, deputy: null },
  holderCount: 0,
  candidates: [cand("usr_sara", "Sara Khalil"), cand("usr_yousef", "Yousef Amin")],
  excluded: [],
  confirmations: [],
  ...over,
});

const sara = { userId: "usr_sara", name: "Sara Khalil", since: "2026-11-01T10:00:00.000Z" };
const yousef = { userId: "usr_yousef", name: "Yousef Amin", since: "2026-11-02T10:00:00.000Z" };

describe("Name or Change", () => {
  it("names a lead while nobody holds the role", () => {
    assert.equal(drawerMode(state()), "name");
  });

  it("changes once a lead or a deputy holds it, or anyone is on the rota", () => {
    assert.equal(drawerMode(state({ current: { lead: sara, deputy: null } })), "change");
    assert.equal(drawerMode(state({ current: { lead: null, deputy: yousef } })), "change");
    // A lead given in Users and roles before the drawer existed still counts.
    assert.equal(drawerMode(state({ holderCount: 1 })), "change");
  });
});

describe("Save (planSave)", () => {
  it("naming without a lead marks the lead field, even with a deputy chosen", () => {
    assert.deepEqual(planSave("name", { lead: null, deputy: null }), {
      kind: "invalid",
      error: "lead_required",
    });
    assert.deepEqual(planSave("name", { lead: null, deputy: "usr_yousef" }), {
      kind: "invalid",
      error: "lead_required",
    });
  });

  it("naming sends the lead, then the optional deputy", () => {
    assert.deepEqual(planSave("name", { lead: "usr_sara", deputy: null }), {
      kind: "send",
      sends: [{ position: "lead", userId: "usr_sara" }],
    });
    assert.deepEqual(planSave("name", { lead: "usr_sara", deputy: "usr_yousef" }), {
      kind: "send",
      sends: [
        { position: "lead", userId: "usr_sara" },
        { position: "deputy", userId: "usr_yousef" },
      ],
    });
  });

  it("changing takes a new lead, a new deputy, or both; neither marks the field", () => {
    assert.deepEqual(planSave("change", { lead: null, deputy: null }), {
      kind: "invalid",
      error: "choose_someone",
    });
    assert.deepEqual(planSave("change", { lead: null, deputy: "usr_yousef" }), {
      kind: "send",
      sends: [{ position: "deputy", userId: "usr_yousef" }],
    });
    assert.deepEqual(planSave("change", { lead: "usr_sara", deputy: null }), {
      kind: "send",
      sends: [{ position: "lead", userId: "usr_sara" }],
    });
  });

  it("never sends one person for both seats (mutation: a stale deputy equal to the lead)", () => {
    assert.deepEqual(planSave("name", { lead: "usr_sara", deputy: "usr_sara" }), {
      kind: "send",
      sends: [{ position: "lead", userId: "usr_sara" }],
    });
  });
});

describe("the deputy picker", () => {
  it("offers every candidate except the person chosen as lead", () => {
    const s = state();
    assert.deepEqual(
      deputyOptions(s.candidates, "usr_sara").map((c) => c.userId),
      ["usr_yousef"],
    );
    assert.deepEqual(
      deputyOptions(s.candidates, null).map((c) => c.userId),
      ["usr_sara", "usr_yousef"],
    );
  });
});

describe("the training filter", () => {
  it("counts who is listed out of everyone who could otherwise be asked", () => {
    const s = state({
      excluded: [
        { userId: "usr_a", name: "Adam", reason: "training_missing" },
        { userId: "usr_b", name: "Bea", reason: "training_expired" },
        { userId: "usr_c", name: "Cai", reason: "training_unverified" },
      ],
    });
    assert.deepEqual(trainingCounts(s), { shown: 2, total: 5 });
  });

  it("has words for every reason someone is left out", () => {
    assert.deepEqual(Object.keys(EXCLUSION_KEYS).sort(), [
      "training_expired",
      "training_missing",
      "training_unverified",
    ]);
    for (const k of Object.values(EXCLUSION_KEYS))
      assert.match(k, /^console\.setup\.requirements\.lead\.excluded\./);
  });
});

describe("open requests", () => {
  it("lists the lead's request first, then the deputy's", () => {
    const s = state({
      open: request("dsn_1", "lead", "Mona Saeed"),
      openDeputy: request("dsn_2", "deputy", "Yousef Amin"),
    });
    assert.deepEqual(
      openRequests(s).map((r) => r.position),
      ["lead", "deputy"],
    );
    assert.deepEqual(openRequests(state()), []);
  });
});

describe("who a Change replaces", () => {
  const current = { lead: sara, deputy: null };

  it("the current lead, once someone else is chosen for the lead", () => {
    assert.equal(replaces(current, "lead", "usr_mona"), "Sara Khalil");
  });

  it("nobody when nothing is chosen, for the same person, or for an empty seat", () => {
    assert.equal(replaces(current, "lead", null), null);
    assert.equal(replaces(current, "lead", "usr_sara"), null);
    assert.equal(replaces(current, "deputy", "usr_mona"), null);
  });
});
