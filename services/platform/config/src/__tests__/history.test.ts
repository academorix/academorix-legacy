import {
  ANTHROPIC_MODEL_ID,
  BEDROCK_MODEL_ID,
  FLAG_CATALOGUE,
  flagValueProblem,
  isPlainPublicHostname,
  type FlagDefinition,
} from "@academorix/api";
import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { isPublicHostname, parseAllowedDomains } from "../../../../lib/ai/web-domains";
import { configAcademy, idem, operatorAuth, type ConfigAcademy } from "./test-world";

/*
 * Ops auth hardening, config's half: release policy and platform status keep an append-only
 * history with a reason (gap 5), the flag override history is readable with filters (gap 6), and
 * a text flag that is really a value is checked against its shape (gap 7).
 */

const REASON = "config history test change";

describe("release policy and platform status history", () => {
  const op = operatorAuth();
  const release = (minimumVersion: string, reason: string = REASON) =>
    config.setReleasePolicy(
      {
        idempotencyKey: idem(),
        platform: "android",
        minimumVersion,
        forceUpdateBelow: "0.0.0",
        updateUrl: null,
        reason,
      },
      { authData: op },
    );
  const status = (message: string | null, reason: string = REASON) =>
    config.setPlatformStatus(
      {
        idempotencyKey: idem(),
        state: "operational",
        message,
        until: null,
        reason: reason as string,
      },
      { authData: op },
    );

  it("a reason of 10–500 characters is required, and a refused write leaves no history", async () => {
    const count = async () =>
      (await config.configHistory({ source: "platform", actorId: op.userID }, { authData: op }))
        .entries.length;
    const before = await count();
    for (const bad of ["", "too short", "x".repeat(501)]) {
      await expect(release("9.9.9", bad)).rejects.toMatchObject({ code: "invalid_argument" });
      await expect(status("nope", bad)).rejects.toMatchObject({ code: "invalid_argument" });
    }
    // And a request that carries no reason at all.
    const noReason = { idempotencyKey: idem() } as { idempotencyKey: string; reason: string };
    await expect(
      config.setPlatformStatus(
        { ...noReason, state: "operational", message: "nope", until: null },
        { authData: op },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    expect(await count()).toBe(before);
  });

  it("each change appends before, after, actor, reason and time; the write returns what was there", async () => {
    await release("4.0.0", "First android minimum for the history test");
    const second = await release("4.1.0", "Second android minimum for the history test");
    expect(second.policy).toMatchObject({ platform: "android", minimumVersion: "4.1.0" });
    expect(second.before).toMatchObject({ platform: "android", minimumVersion: "4.0.0" });

    const { entries } = await config.configHistory(
      { source: "platform", key: "release.android", actorId: op.userID },
      { authData: op },
    );
    expect(entries[0]).toMatchObject({
      kind: "release_policy",
      key: "release.android",
      layer: null,
      subject: null,
      actorId: op.userID,
      reason: "Second android minimum for the history test",
    });
    expect(JSON.parse(entries[0]!.before!)).toMatchObject({ minimumVersion: "4.0.0" });
    expect(JSON.parse(entries[0]!.after!)).toMatchObject({ minimumVersion: "4.1.0" });
    expect(entries[1]).toMatchObject({ reason: "First android minimum for the history test" });
    expect(Date.now() - Date.parse(entries[0]!.at)).toBeLessThan(60_000);

    const s1 = await status("Maintenance tonight", "Announce tonight's maintenance");
    expect(s1.status.message).toBe("Maintenance tonight");
    const s2 = await status(null, "Maintenance is over now");
    expect(s2.before).toMatchObject({ message: "Maintenance tonight" });
    const st = await config.configHistory(
      { source: "platform", key: "platform.status", actorId: op.userID },
      { authData: op },
    );
    expect(st.entries[0]).toMatchObject({
      kind: "platform_status",
      key: "platform.status",
      reason: "Maintenance is over now",
    });
    expect(JSON.parse(st.entries[0]!.before!)).toMatchObject({ message: "Maintenance tonight" });
    await release("0.0.0", "Back to the permissive default");
  });

  it("a replayed Idempotency-Key writes one history row", async () => {
    const key = idem();
    const call = () =>
      config.setPlatformStatus(
        {
          idempotencyKey: key,
          state: "operational",
          message: null,
          until: null,
          reason: "Replayed once only",
        },
        { authData: op },
      );
    await call();
    await call();
    const { entries } = await config.configHistory(
      { source: "platform", key: "platform.status", actorId: op.userID },
      { authData: op },
    );
    expect(entries.filter((e) => e.reason === "Replayed once only")).toHaveLength(1);
  });

  it("history is for operators with a second factor only", async () => {
    await expect(
      config.configHistory({ source: "flags" }, { authData: { ...op, operator: false } }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      config.configHistory({ source: "flags" }, { authData: { ...op, secondFactor: null } }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      config.configHistory(
        { source: "flags" },
        {
          authData: {
            ...op,
            operatorSession: {
              state: "idle",
              expiresAt: new Date().toISOString(),
              idleMinutes: 30,
            },
          },
        },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      config.configHistory({ source: "nonsense" as "flags" }, { authData: op }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("flag override history reader", () => {
  let A: ConfigAcademy;
  let B: ConfigAcademy;
  const op = operatorAuth();
  const other = operatorAuth();
  const set = (
    who: typeof op,
    layer: "global" | "tenant" | "user",
    value: boolean | null,
    extra: { tenantId?: string; userId?: string },
    reason: string,
  ) =>
    config.setFlagOverride(
      { idempotencyKey: idem(), layer, key: "earlyAccess", value, reason, ...extra },
      { authData: who },
    );

  beforeAll(async () => {
    A = await configAcademy("chsa");
    B = await configAcademy("chsb");
    await set(op, "tenant", true, { tenantId: A.tenantId }, "on for academy A");
    await set(other, "tenant", true, { tenantId: B.tenantId }, "on for academy B");
    await set(op, "user", true, { userId: A.parent.userID }, "on for one parent");
    await set(op, "tenant", null, { tenantId: A.tenantId }, "off again for academy A");
    await set(other, "tenant", null, { tenantId: B.tenantId }, "off again for academy B");
    await set(op, "user", null, { userId: A.parent.userID }, "off again for the parent");
  });

  const read = (q: { key?: string; tenantId?: string; actorId?: string; limit?: number }) =>
    config.configHistory({ source: "flags", ...q }, { authData: op }).then((r) => r.entries);

  it("filters by academy: only that academy's rows, newest first, with before and after", async () => {
    const a = await read({ tenantId: A.tenantId });
    expect(a.map((e) => e.reason)).toEqual(["off again for academy A", "on for academy A"]);
    expect(a[0]).toMatchObject({
      kind: "flag",
      key: "earlyAccess",
      layer: "tenant",
      subject: A.tenantId,
      before: "true",
      after: null,
      actorId: op.userID,
    });
    expect(a[1]).toMatchObject({ before: null, after: "true" });
    // Academy B's rows never appear under academy A's filter.
    expect(a.some((e) => e.subject === B.tenantId)).toBe(false);
  });

  it("filters by actor and by key (exact and prefix)", async () => {
    const byOther = await read({ actorId: other.userID });
    expect(byOther.map((e) => e.reason)).toEqual(["off again for academy B", "on for academy B"]);
    const mine = await read({ actorId: op.userID, key: "earlyAccess" });
    expect(mine.length).toBe(4);
    expect(mine.find((e) => e.layer === "user")).toMatchObject({ subject: A.parent.userID });
    expect((await read({ actorId: op.userID, key: "early*" })).length).toBe(4);
    expect(await read({ actorId: op.userID, key: "studio" })).toEqual([]);
    // `%` and `_` in a prefix are literal, never wildcards.
    expect(await read({ actorId: op.userID, key: "%*" })).toEqual([]);
    expect(await read({ actorId: op.userID, key: "early_ccess*" })).toEqual([]);
    expect((await read({ actorId: op.userID, limit: 1 })).length).toBe(1);
  });

  it("an id that is not an id matches nothing (never 'no filter')", async () => {
    expect(await read({ tenantId: "nonsense" })).toEqual([]);
    expect(await read({ actorId: "nonsense" })).toEqual([]);
  });
});

describe("typed validation of text flags", () => {
  const op = operatorAuth();
  const set = (key: string, value: string | null) =>
    config.setFlagOverride(
      { idempotencyKey: idem(), layer: "global", key, value, reason: "typed flag test" },
      { authData: op },
    );
  const refusal = async (key: string, value: string) => {
    try {
      await set(key, value);
      return "ok";
    } catch (e) {
      const err = e as {
        code?: string;
        details?: { fields?: { field: string; message: string }[] };
      };
      return `${err.code}/${errorCodeOf(err.details)}/${err.details?.fields?.find((f) => f.field === "value")?.message ?? ""}`;
    }
  };

  it("every text flag in the catalogue declares its shape, and its defaults fit it", () => {
    for (const [key, def] of Object.entries(FLAG_CATALOGUE as Record<string, FlagDefinition>)) {
      if (def.type !== "string") continue;
      expect(def.format, `${key} has no format`).toBeDefined();
      for (const v of Object.values(def.default))
        expect(flagValueProblem(def, v), `${key} default ${String(v)}`).toBeNull();
    }
  });

  it("model ids match the allow-list patterns", () => {
    const a = new RegExp(ANTHROPIC_MODEL_ID);
    for (const ok of ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-4-1-20250805"])
      expect(a.test(ok), ok).toBe(true);
    for (const bad of [
      "gpt-4o",
      "Claude-Sonnet",
      "claude-",
      "claude sonnet",
      "claude-sonnet;drop",
      "x-claude-1",
    ])
      expect(a.test(bad), bad).toBe(false);
    // Bedrock runs offered models only (services/platform/ai/src/modules/ai/functions/bedrock-policy.ts).
    const b = new RegExp(BEDROCK_MODEL_ID);
    for (const ok of [
      "zai.glm-5",
      "moonshotai.kimi-k2.5",
      "zai.glm-4.7-flash",
      "minimax.minimax-m2.5",
    ])
      expect(b.test(ok), ok).toBe(true);
    for (const bad of [
      "eu.anthropic.claude-sonnet-5-5",
      "anthropic.claude-3-haiku-20240307-v1:0",
      "claude-sonnet-5-5",
      "zai.glm-5.1",
      "xx.zai.glm-5",
    ])
      expect(b.test(bad), bad).toBe(false);
  });

  it("a bad value is refused with a field error and nothing is stored", async () => {
    expect(await refusal("ai.anthropic.model", "gpt-4o")).toMatch(
      /^invalid_argument\/config_flag_value_invalid\/not a recognised id/,
    );
    expect(await refusal("ai.model.main", "eu.anthropic.claude-sonnet-5-5")).toMatch(
      /config_flag_value_invalid/,
    );
    // A tier takes its own allow-list only (bedrock-offers.ts MODEL_TIER_ALLOW, ACA-2616).
    expect(await refusal("ai.model.fast", "zai.glm-5")).toMatch(/config_flag_value_invalid/);
    expect(await refusal("ai.model.deep", "minimax.minimax-m2.5")).toMatch(
      /config_flag_value_invalid/,
    );
    // The renamed keys are gone from the catalogue: a write names the unknown key.
    expect(await refusal("ai.bedrock.model", "zai.glm-5")).toMatch(/^invalid_argument/);
    // Only the offered Regions pass (bedrock-offers.ts, ACA-1383; the US offers are allowed there).
    for (const bad of ["eu-west-1", "eu-central-1", "me-central-1", "us-east-3"])
      expect(await refusal("ai.bedrock.region", bad), bad).toMatch(/config_flag_value_invalid/);
    expect(await refusal("ai.provider.default", "openai")).toMatch(/config_flag_value_invalid/);
    expect(await refusal("ai.provider.byCapability", '{"assistant.web":"openai"}')).toMatch(
      /config_flag_value_invalid/,
    );
    expect(await refusal("ai.capabilities.off", "Studio, coach")).toMatch(
      /config_flag_value_invalid/,
    );
    expect(await refusal("video.analysis.runner", "gpu")).toMatch(/config_flag_value_invalid/);
    expect(await refusal("ai.anthropic.model", " claude-sonnet-5-5")).toMatch(
      /config_flag_value_invalid\/remove the spaces/,
    );
    for (const bad of ["0", "999", "1000001", "60k", "6e4", "-5", "60000.5", ""])
      expect(await refusal("ai.agent.turnTokenCap", bad), bad).toMatch(/config_flag_value_invalid/);
    for (const bad of [
      "https://fifa.com",
      "fifa.com/laws",
      "fifa.com:443",
      "localhost",
      "10.0.0.1",
      "fifa.com,,uefa.com",
      "FIFA.com",
      "fifa.com, fifa.com",
      "intranet.local",
    ])
      expect(await refusal("ai.webSearch.allowedDomains", bad), bad).toMatch(
        /config_flag_value_invalid/,
      );
    expect(await refusal("ai.anthropic.inferenceGeo", "eu")).toMatch(
      /config_flag_value_invalid\/must be one of: us, global/,
    );
    // Nothing was written: this operator has no history row for any of them.
    const { entries } = await config.configHistory(
      { source: "flags", actorId: op.userID },
      { authData: op },
    );
    expect(entries).toEqual([]);
  });

  it("good values are stored (and removed again); an empty small model means unset", async () => {
    for (const [key, value] of [
      ["ai.anthropic.model", "claude-opus-5-5"],
      ["ai.model.main", "zai.glm-5"],
      ["ai.model.main", ""],
      ["ai.model.deep", "zai.glm-5"],
      ["ai.model.fast", "openai.gpt-oss-20b"],
      ["ai.bedrock.region", "eu-north-1"],
      ["ai.provider.default", "bedrock"],
      ["ai.provider.byCapability", '{"assistant.web":"anthropic","coach.brief":"bedrock"}'],
      ["ai.capabilities.off", "studio,assistant.web"],
      ["video.analysis.runner", "batch"],
      ["ai.anthropic.smallModel", ""],
      ["ai.agent.turnTokenCap", "120000"],
      ["ai.webSearch.allowedDomains", "theifab.com, fifa.com"],
      ["ai.webSearch.allowedDomains", ""],
    ] as const) {
      expect(await refusal(key, value), `${key}=${value}`).toBe("ok");
      await set(key, null);
    }
  });

  it("the domain rule agrees with the reader the engine uses", () => {
    for (const host of [
      "fifa.com",
      "www.theifab.com",
      "a-b.example.org",
      "localhost",
      "x",
      "1.2.3.4",
      "fifa.local",
      "bad_host.com",
      "-a.com",
    ])
      expect(isPlainPublicHostname(host), host).toBe(isPublicHostname(host));
    // Whatever the flag accepts, the engine reads back in full.
    const accepted = "theifab.com, fifa.com,uefa.com";
    expect(flagValueProblem(FLAG_CATALOGUE["ai.webSearch.allowedDomains"], accepted)).toBeNull();
    expect(parseAllowedDomains(accepted)).toEqual(["theifab.com", "fifa.com", "uefa.com"]);
  });
});
