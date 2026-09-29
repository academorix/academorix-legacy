import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "../lib/schema-checks";
import { getOrm } from "./orm";

describe("files migrations", () => {
  it("files is tenant-owned with RLS enabled + forced; nothing is global", async () => {
    const s = await rlsState(await getOrm());
    expect(s.get("files")).toMatchObject({
      enabled: true,
      forced: true,
      has_policy: true,
      has_tenant_id: true,
    });
    expect([...s.values()].filter((t) => !t.enabled)).toEqual([]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
