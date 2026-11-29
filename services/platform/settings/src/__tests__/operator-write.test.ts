import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { settings, support } from "~encore/clients";

import { authAs, idem } from "../../../../lib/testing";
import {
  asOperator,
  installTestDefinitions,
  OPERATOR_REASON,
  provisionAcademy,
  rosterOperator,
} from "./test-fixtures";

/*
 * Ops auth hardening, gap 3: a platform-scope write (and an operator-only key) needs operator
 * authority, the roster's `platform_config`, a fresh second factor and a typed reason; it is
 * written to the operator trail with the value masked by sensitivity; and the platform history
 * is readable by operators, with the reason.
 */

const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return `${err.code}/${errorCodeOf(err.details) ?? "-"}`;
  }
};

const KEY = "support.mailbox";
const INT_KEY = "support.operator.idleMinutes";

describe("platform-scope setting writes (operators)", () => {
  type A = ReturnType<typeof authAs>;
  let op: A;
  let supportOnly: A;
  let owner: A;

  const put = (
    authData: A,
    value: unknown,
    extra: { reason?: string; key?: string; idempotencyKey?: string } = {},
  ) =>
    settings.putValue(
      {
        idempotencyKey: extra.idempotencyKey ?? idem(),
        scope: "platform",
        key: extra.key ?? KEY,
        value,
        ...("reason" in extra ? { reason: extra.reason } : { reason: OPERATOR_REASON }),
      },
      { authData },
    );
  const reset = (authData: A, key = KEY, reason: string | undefined = OPERATOR_REASON) =>
    settings.resetValueWithReason(
      { idempotencyKey: idem(), scope: "platform", key, reason },
      { authData },
    );

  beforeAll(async () => {
    installTestDefinitions();
    const academy = await provisionAcademy("sopw");
    owner = academy.owner;
    op = asOperator(authAs({ tenantID: null, name: "Pia Platform" }));
    await rosterOperator(op);
    // On the roster, but with `support` only.
    supportOnly = asOperator(authAs({ tenantID: null, name: "Sami Support" }));
    await support.devAddOperator({ userId: supportOnly.userID, capabilities: ["support"] });
  });

  it("a member, an operator without platform_config, and an operator without a fresh factor are refused; nothing is written", async () => {
    const before = (await settings.history({ key: KEY, scope: "platform" }, { authData: op })).items
      .length;
    expect(await outcome(put(owner, "members@example.test"))).toBe(
      "permission_denied/settings_is_changed_by_operators_only",
    );
    expect(await outcome(put(supportOnly, "support-only@example.test"))).toBe(
      "permission_denied/operator_capability_required",
    );
    const stale = { ...op, secondFactorAt: new Date(Date.now() - 11 * 60_000).toISOString() };
    expect(await outcome(put(stale, "stale@example.test"))).toBe(
      "permission_denied/operator_step_up_required",
    );
    expect(await outcome(put({ ...op, secondFactorAt: null }, "never@example.test"))).toBe(
      "permission_denied/operator_step_up_required",
    );
    expect(await outcome(reset(stale))).toBe("permission_denied/operator_step_up_required");
    // An idle-locked or expired operator session has no operator authority at all.
    const locked = {
      ...op,
      operatorSession: { state: "idle", expiresAt: new Date().toISOString(), idleMinutes: 30 },
    };
    expect(await outcome(put(locked, "locked@example.test"))).toBe(
      "permission_denied/settings_is_changed_by_operators_only",
    );
    const after = (await settings.history({ key: KEY, scope: "platform" }, { authData: op })).items
      .length;
    expect(after).toBe(before);
  });

  it("the reason length is the platform setting ops.reason.minLength: raised, a shorter reason is refused; it cannot be set below 10 (CN-33a)", async () => {
    const MIN = "ops.reason.minLength";
    // Below today's rule is refused by the key's own validation.
    expect(await outcome(put(op, 5, { key: MIN }))).toMatch(/^invalid_argument/);
    expect(await outcome(put(op, 20, { key: MIN }))).toBe("ok");
    try {
      // Fifteen characters were enough before; with the minimum at 20 they are not.
      expect(await outcome(put(op, "ops@example.test", { reason: "fifteen chars.." }))).toBe(
        "invalid_argument/operator_reason_must_be_characters",
      );
      expect(await outcome(put(op, "ops@example.test", { reason: "x".repeat(25) }))).toBe("ok");
    } finally {
      await reset(op, MIN, "putting the shortest reason back to its default");
    }
    // Back at the default of 10, twelve characters are accepted again.
    expect(await outcome(put(op, "ops2@example.test", { reason: "twelve chars" }))).toBe("ok");
  });

  it("a reason of 10–500 characters is required, asked only of someone who may make the change", async () => {
    expect(await outcome(put(op, "ops@example.test", { reason: undefined }))).toBe(
      "invalid_argument/operator_reason_must_be_characters",
    );
    expect(await outcome(put(op, "ops@example.test", { reason: "too short" }))).toBe(
      "invalid_argument/operator_reason_must_be_characters",
    );
    expect(await outcome(put(op, "ops@example.test", { reason: "x".repeat(501) }))).toBe(
      "invalid_argument/operator_reason_must_be_characters",
    );
    expect(await outcome(reset(op, KEY, "short"))).toBe(
      "invalid_argument/operator_reason_must_be_characters",
    );
    // The capability comes first: no reason hint for someone without it.
    expect(await outcome(put(supportOnly, "x@example.test", { reason: "short" }))).toBe(
      "permission_denied/operator_capability_required",
    );
  });

  it("with authority, capability, a fresh factor and a reason the write lands: history with the reason, and the operator trail", async () => {
    const stale = { ...op, secondFactorAt: null };
    const key = idem();
    // Refused, confirmed, and the same request sent again with the same key.
    expect(await outcome(put(stale, "helpdesk@example.test", { idempotencyKey: key }))).toBe(
      "permission_denied/operator_step_up_required",
    );
    const written = await put(op, "helpdesk@example.test", {
      idempotencyKey: key,
      reason: "Support moved to the helpdesk mailbox",
    });
    expect(written).toMatchObject({ key: KEY, value: "helpdesk@example.test", source: "platform" });

    const { items } = await settings.history({ key: KEY, scope: "platform" }, { authData: op });
    expect(items[0]).toMatchObject({
      after: "helpdesk@example.test",
      actor: op.userID,
      reason: "Support moved to the helpdesk mailbox",
    });
    expect(Date.now() - Date.parse(items[0]!.at)).toBeLessThan(60_000);

    await reset(op, KEY, "Back to the default mailbox");
    const again = await settings.history({ key: KEY, scope: "platform" }, { authData: op });
    expect(again.items[0]).toMatchObject({
      before: "helpdesk@example.test",
      after: null,
      reason: "Back to the default mailbox",
    });

    // The Change history (support composes it; every operator reads the settings source).
    const reader = asOperator(authAs({ tenantID: null, userID: op.userID, name: "Pia Platform" }));
    const history = await support.operatorChangeHistory(
      { source: "settings", key: KEY },
      { authData: reader },
    );
    expect(history.entries[0]).toMatchObject({
      source: "settings",
      key: KEY,
      actorId: op.userID,
      before: JSON.stringify("helpdesk@example.test"),
      after: null,
      reason: "Back to the default mailbox",
      tenantId: null,
    });
    expect(history.entries[1]).toMatchObject({
      after: JSON.stringify("helpdesk@example.test"),
      reason: "Support moved to the helpdesk mailbox",
    });
    // By actor, by prefix, and an academy filter (platform values belong to none).
    const q = (x: { key?: string; actorId?: string; tenantId?: string }) =>
      support
        .operatorChangeHistory({ source: "settings", ...x }, { authData: reader })
        .then((r) => r.entries);
    expect((await q({ key: "support.*" })).every((e) => e.key?.startsWith("support."))).toBe(true);
    expect((await q({ actorId: op.userID })).length).toBeGreaterThanOrEqual(2);
    expect(await q({ actorId: owner.userID })).toEqual([]);
    expect(await q({ tenantId: owner.tenantID! })).toEqual([]);
  });

  it("the platform history is for operators only; a member's history stays per academy", async () => {
    expect(
      await outcome(settings.history({ key: KEY, scope: "platform" }, { authData: owner })),
    ).toBe("permission_denied/settings_platform_settings_are_for_operators");
    expect(
      await outcome(
        settings.history(
          { key: KEY, scope: "platform" },
          { authData: { ...op, secondFactor: null } },
        ),
      ),
    ).toBe("permission_denied/settings_platform_settings_are_for_operators");
    expect(await outcome(settings.history({ key: KEY, scope: "user" }, { authData: owner }))).toBe(
      "invalid_argument/settings_history_is_kept_per_academy",
    );
  });

  it("the operator session policy settings keep safe bounds", async () => {
    const set = (key: string, value: unknown) => outcome(put(op, value, { key }));
    expect(await set(INT_KEY, 4)).toMatch(/^invalid_argument\//);
    expect(await set(INT_KEY, 121)).toMatch(/^invalid_argument\//);
    expect(await set(INT_KEY, 0)).toMatch(/^invalid_argument\//);
    expect(await set("support.operator.sessionMaxAgeHours", 25)).toMatch(/^invalid_argument\//);
    expect(await set("support.operator.sessionMaxAgeHours", 0)).toMatch(/^invalid_argument\//);
    expect(await set(INT_KEY, 15)).toBe("ok");
    expect(
      (await settings.platformValues({ keys: [INT_KEY, "support.operator.sessionMaxAgeHours"] }))
        .values,
    ).toEqual({ [INT_KEY]: 15, "support.operator.sessionMaxAgeHours": 12 });
    await reset(op, INT_KEY);
    expect((await settings.platformValues({ keys: [INT_KEY] })).values[INT_KEY]).toBe(30);
    // Only public platform keys are read this way.
    expect(await outcome(settings.platformValues({ keys: ["support.chat.consent"] }))).toMatch(
      /^invalid_argument\//,
    );
  });
});
