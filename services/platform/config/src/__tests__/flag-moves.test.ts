import { fromPublicId, withGlobal } from "@academorix/db";
import { afterEach, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { getOrm } from "../database/orm";
import { idem, operatorAuth } from "./test-world";

/*
 * The renamed Bedrock model flags (ACA-2616): `ai.bedrock.model` → `ai.model.main` and
 * `ai.bedrock.smallModel` → `ai.model.fast`. A value stored under the old key keeps applying under
 * the new one (if the new tier allows it) until the new key is written; the write removes the old
 * row. No migration copies anything, so the old row's history stays as it was.
 */

const op = operatorAuth();

/** A row exactly as an operator stored it before the rename (past today's catalogue). */
async function storeOld(key: string, value: string) {
  await withGlobal(await getOrm(), (em) =>
    em.execute(
      `INSERT INTO flag_overrides_global (key, value, updated_by, updated_at)
       VALUES (?, ?::jsonb, ?, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, JSON.stringify(value), fromPublicId("user", op.userID)],
      "run",
    ),
  );
}

async function storedKeys(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ key: string }[]>(
      `SELECT key FROM flag_overrides_global WHERE key LIKE 'ai.bedrock.%model' OR key LIKE 'ai.model.%'`,
    ),
  );
  return rows.map((r) => r.key).sort();
}

const text = (key: string) => config.capabilityText({ key }, { authData: op });
const set = (key: string, value: string | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "flag rename test change" },
    { authData: op },
  );

afterEach(async () => {
  await withGlobal(await getOrm(), (em) =>
    em.execute(
      `DELETE FROM flag_overrides_global WHERE key IN ('ai.bedrock.model', 'ai.bedrock.smallModel')`,
      [],
      "run",
    ),
  );
  for (const k of ["ai.model.main", "ai.model.fast"]) await set(k, null);
});

describe("renamed Bedrock model flags", () => {
  it("an allowed old main model keeps applying as ai.model.main, everywhere the flags are read", async () => {
    await storeOld("ai.bedrock.model", "zai.glm-5");
    expect((await text("ai.model.main")).value).toBe("zai.glm-5");
    const values = await config.capabilityValues(
      { keys: ["ai.model.main", "ai.model.fast"] },
      { authData: op },
    );
    expect(values.text).toEqual({
      "ai.model.main": "zai.glm-5",
      "ai.model.fast": "zai.glm-4.7-flash",
    });
    const { overrides } = await config.listFlagOverrides({ layer: "global" }, { authData: op });
    expect(overrides.find((o) => o.key === "ai.model.main")?.value).toBe("zai.glm-5");
    expect(overrides.some((o) => o.key === "ai.bedrock.model")).toBe(false);
  });

  it("an old small model the fast tier refuses keeps the fast default (GLM-4.7 Flash)", async () => {
    await storeOld("ai.bedrock.smallModel", "zai.glm-5");
    expect((await text("ai.model.fast")).value).toBe("zai.glm-4.7-flash");
    const { overrides } = await config.listFlagOverrides({ layer: "global" }, { authData: op });
    expect(
      overrides.some((o) => o.key === "ai.model.fast" || o.key === "ai.bedrock.smallModel"),
    ).toBe(false);
  });

  it("writing the new key removes the old row; its history names the old value as before", async () => {
    await storeOld("ai.bedrock.model", "zai.glm-5");
    const r = await set("ai.model.main", "minimax.minimax-m2.5");
    expect(r).toMatchObject({ before: "zai.glm-5", after: "minimax.minimax-m2.5" });
    expect(await storedKeys()).toEqual(["ai.model.main"]);
    expect((await text("ai.model.main")).value).toBe("minimax.minimax-m2.5");
    // Back to the default: the old value never reads through again.
    await set("ai.model.main", null);
    expect(await storedKeys()).toEqual([]);
    expect((await text("ai.model.main")).value).toBe("zai.glm-5");
  });

  it("the new key's own override beats an old row still stored", async () => {
    await set("ai.model.fast", "openai.gpt-oss-20b");
    await storeOld("ai.bedrock.smallModel", "zai.glm-5");
    expect((await text("ai.model.fast")).value).toBe("openai.gpt-oss-20b");
  });
});
