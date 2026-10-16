import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

describe("verification migrations", () => {
  it("case tables are tenant-owned with RLS enabled + forced", async () => {
    const s = await rlsState(await getOrm());
    for (const t of [
      "verification_cases",
      "verification_attempts",
      "verification_evidence",
      "verification_consents",
      "verification_parties",
      "verification_outbox",
    ])
      expect(s.get(t)).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("only the webhook ledger, the session routes and the tenant list are global", async () => {
    const s = await rlsState(await getOrm());
    expect(
      [...s.values()]
        .filter((t) => !t.enabled)
        .map((t) => t.table)
        .sort(),
    ).toEqual([
      "verification_known_tenants",
      "verification_session_routes",
      "verification_webhook_events",
    ]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
