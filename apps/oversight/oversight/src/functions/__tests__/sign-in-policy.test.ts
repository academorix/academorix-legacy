import assert from "node:assert/strict";
import { test } from "node:test";

import type { SignInPolicy } from "@academorix/oversight-api";

import {
  isPasswordFree,
  normalisePolicy,
  numberChoices,
  policyChanges,
  policyFieldErrors,
  policyRuleOf,
  USUAL,
  type Limits,
} from "../sign-in-policy.function.ts";

const LIMITS: Limits = {
  idleMinutes: { min: 5, max: 60 },
  absoluteHours: { min: 1, max: 12 },
  stepUpMinutes: { min: 1, max: 30 },
  expiresDays: { min: 1, max: 30 },
};

const policy = (over: Partial<SignInPolicy> = {}): SignInPolicy => ({
  methods: { allowed: ["sso", "passkey"], required: null },
  secondFactor: "everyone",
  session: { idleMinutes: 30, absoluteHours: 12 },
  stepUp: { minutes: 10, forRecords: true },
  invitations: { emailDomains: null, expiresDays: 7, whoMayInvite: "admins" },
  sso: { required: true, jit: false },
  ...over,
});

test("the rule: single sign-on where one is ready, otherwise a passkey and a second factor", () => {
  assert.equal(policyRuleOf(policy(), true), "sso");
  assert.equal(
    policyRuleOf(policy({ sso: { required: false, jit: false } }), true),
    "sso_or_passkey",
  );
  assert.equal(policyRuleOf(policy(), false), "passkey");
});

test("no password anywhere: only the two methods, and the second factor is never off", () => {
  assert.equal(isPasswordFree(policy()), true);
  const withPassword = policy({
    methods: { allowed: ["sso", "password" as never], required: null },
  });
  assert.equal(isPasswordFree(withPassword), false);
  assert.equal(isPasswordFree(policy({ secondFactor: "off" })), false);
  assert.equal(isPasswordFree(policy({ methods: { allowed: [], required: null } })), false);
  const fixed = normalisePolicy(withPassword, true);
  assert.deepEqual(fixed.methods.allowed, ["sso"]);
  assert.equal(isPasswordFree(fixed), true);
});

test("a draft with no connection ready never requires single sign-on or makes accounts at first sign-in", () => {
  const out = normalisePolicy(policy({ sso: { required: true, jit: true } }), false);
  assert.deepEqual(out.sso, { required: false, jit: false });
  assert.deepEqual(normalisePolicy(policy({ sso: { required: true, jit: true } }), true).sso, {
    required: true,
    jit: true,
  });
});

test("an off second factor becomes everyone, a required method that is not allowed is dropped", () => {
  assert.equal(normalisePolicy(policy({ secondFactor: "off" }), true).secondFactor, "everyone");
  const out = normalisePolicy(
    policy({ methods: { allowed: ["passkey"], required: ["sso", "passkey"] } }),
    true,
  );
  assert.deepEqual(out.methods, { allowed: ["passkey"], required: ["passkey"] });
  assert.deepEqual(
    normalisePolicy(policy({ methods: { allowed: ["passkey"], required: ["sso"] } }), true).methods
      .required,
    null,
  );
});

test("what a draft changed is listed in the form's order", () => {
  assert.deepEqual(policyChanges(policy(), policy()), []);
  const draft = policy({
    sso: { required: false, jit: true },
    secondFactor: "staff",
    session: { idleMinutes: 15, absoluteHours: 8 },
    stepUp: { minutes: 5, forRecords: false },
    invitations: { emailDomains: ["a.example"], expiresDays: 3, whoMayInvite: "managers" },
  });
  assert.deepEqual(policyChanges(policy(), draft), [
    "sso_required",
    "sso_jit",
    "second_factor",
    "idle",
    "absolute",
    "step_up_minutes",
    "step_up_records",
    "invite_days",
    "invite_who",
    "invite_domains",
  ]);
  const same = policy({
    invitations: { emailDomains: ["a.example"], expiresDays: 7, whoMayInvite: "admins" },
  });
  assert.deepEqual(policyChanges(same, same), []);
});

test("numbers outside the server's range are marked", () => {
  assert.deepEqual(policyFieldErrors(policy(), LIMITS), []);
  assert.deepEqual(
    policyFieldErrors(
      policy({
        session: { idleMinutes: 90, absoluteHours: 0 },
        stepUp: { minutes: 31, forRecords: true },
        invitations: { emailDomains: null, expiresDays: 2.5, whoMayInvite: "admins" },
      }),
      LIMITS,
    ),
    ["session.idleMinutes", "session.absoluteHours", "stepUp.minutes", "invitations.expiresDays"],
  );
});

test("a saved value outside the usual choices stays choosable and the choices stay in range", () => {
  assert.deepEqual(numberChoices(USUAL.idleMinutes, LIMITS.idleMinutes, 20), [15, 20, 30, 45, 60]);
  assert.deepEqual(numberChoices(USUAL.idleMinutes, LIMITS.idleMinutes, 30), [15, 30, 45, 60]);
  assert.deepEqual(numberChoices([2, 90, 10], LIMITS.idleMinutes, 10), [10]);
});
