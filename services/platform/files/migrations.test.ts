import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

describe("files migrations", () => {
  it("files is tenant-owned with RLS enabled + forced; only the scan queue is global", async () => {
    const s = await rlsState(await getOrm());
    expect(s.get("files")).toMatchObject({
      enabled: true,
      forced: true,
      has_policy: true,
      has_tenant_id: true,
    });
    // scan_queue: ids + object key only, read across tenants by the scan sweeper.
    expect([...s.values()].filter((t) => !t.enabled).map((t) => t.table)).toEqual(["scan_queue"]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
