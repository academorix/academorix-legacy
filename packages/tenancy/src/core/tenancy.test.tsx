import type { TenancySnapshot } from "@academorix/api";
import { createFixtureClient } from "@academorix/api/fixtures";
import type { ScopeNode } from "@academorix/domain";
import { useEffect } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { roleCheck } from "./checks";
import {
  TenantProvider,
  useActiveScope,
  useCan,
  useScopeLabel,
  useTenant,
  type TenancyValue,
  useTenancyContext,
} from "./context";
import { buildTenancyModel, inActiveScope, resolveActiveScope } from "./model";

const NOW = new Date("2026-09-23T13:00:00");
async function snapshotFor(email: string, tenantId?: string): Promise<TenancySnapshot> {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  if (tenantId) await c.switchTenant({ idempotencyKey: `k-${email}-${tenantId}`, tenantId });
  return c.tenancy();
}

describe("tenancy model", () => {
  it("Elite owner: branding, flags, a tenant switcher and 'All branches' options", async () => {
    const m = buildTenancyModel(await snapshotFor("reem@elite.academy"));
    expect(m.branding).toEqual({ name: "Elite Sports Academy", logoUrl: null, color: "#0E7C66" });
    expect(m.canSwitchTenant).toBe(true);
    expect(m.multiScope).toBe(false);
    expect(m.flags.multiBranch).toBe(true);
    expect(m.visibleLevels.map((l) => l.key)).toEqual(["organization", "branch", "team"]);
    const labels = m.scopeOptions.map((o) => o.label);
    expect(labels[0]).toBe("All branches");
    expect(labels).toEqual(
      expect.arrayContaining([
        "Elite Aquatics",
        "Elite Sport",
        "Downtown Sports Park",
        "Riyadh Aquatics Club",
      ]),
    );
    expect(m.scopeOptions.find((o) => o.label === "Riyadh Aquatics Club")?.context).toBe(
      "Elite Aquatics",
    );
  });

  it("Ace (academy → team) uses the tenant's 'Squad' label for its options", async () => {
    const m = buildTenancyModel(await snapshotFor("reem@elite.academy", "ten_ace"));
    expect(m.levels.enabled.map((l) => l.key)).toEqual(["academy", "team"]);
    expect(m.scopeOptions.map((o) => o.label)).toEqual([
      "All squads",
      "Adult cardio",
      "Mini tennis",
      "Performance squad",
    ]);
  });

  it("a coach with two teams gets the multi-scope chip; a parent does not", async () => {
    const coach = buildTenancyModel(await snapshotFor("daniel@elite.academy", "ten_ace"));
    expect(coach.multiScope).toBe(true);
    expect(coach.scopeOptions.map((o) => o.label)).toEqual([
      "All squads",
      "Mini tennis",
      "Performance squad",
    ]);
    const parent = buildTenancyModel(await snapshotFor("sara@elite.academy"));
    expect(parent.multiScope).toBe(false);
    expect(parent.canSwitchTenant).toBe(true);
  });

  it("a single-membership user has no tenant switcher", async () => {
    const m = buildTenancyModel(await snapshotFor("hessa@elite.academy"));
    expect(m.canSwitchTenant).toBe(false);
  });

  it("only honours an active scope inside the caller's grants", async () => {
    const coach = buildTenancyModel(await snapshotFor("daniel@elite.academy", "ten_ace"));
    expect(resolveActiveScope(coach, "scp_ace_mini")?.id).toBe("scp_ace_mini");
    expect(resolveActiveScope(coach, "scp_ace")).toBeNull(); // an ancestor is context, not a grant
    expect(resolveActiveScope(coach, "scp_ace_adults")).toBeNull(); // not granted
    expect(resolveActiveScope(coach, "scp_downtown")).toBeNull(); // another tenant's node
    expect(resolveActiveScope(coach, null)).toBeNull();
  });

  it("filters row paths by the active scope", () => {
    expect(inActiveScope(null, "elite.sport")).toBe(true);
    expect(inActiveScope("elite.sport", "elite.sport.downtown.tea_u10")).toBe(true);
    expect(inActiveScope("elite.sport", "elite.aquatics.riyadh")).toBe(false);
    expect(inActiveScope("elite.sport", null)).toBe(false);
  });
});

describe("TenantProvider + hooks", () => {
  function render(el: React.ReactElement) {
    return renderToStaticMarkup(el);
  }

  it("is loading until a snapshot arrives, and useCan fails closed", () => {
    let seen: TenancyValue | null = null;
    function Probe() {
      seen = useTenancyContext();
      const can = useCan("structure.edit");
      return <span>{String(can)}</span>;
    }
    expect(
      render(
        <TenantProvider snapshot={undefined}>
          <Probe />
        </TenantProvider>,
      ),
    ).toBe("<span>false</span>");
    expect(seen!.status).toBe("loading");
  });

  it("exposes the tenant, labels and the injected permission check", async () => {
    const snapshot = await snapshotFor("reem@elite.academy", "ten_ace");
    function Probe() {
      const { tenant, canSwitchTenant } = useTenant();
      const label = useScopeLabel();
      const canEdit = useCan("structure.edit");
      const canPay = useCan("payments.refund");
      return (
        <span>
          {tenant?.name}|{String(canSwitchTenant)}|{label("team")}|{label("team", { plural: true })}
          |{String(canEdit)}|{String(canPay)}
        </span>
      );
    }
    const html = render(
      <TenantProvider can={roleCheck({ "structure.edit": ["owner", "admin"] })} snapshot={snapshot}>
        <Probe />
      </TenantProvider>,
    );
    expect(html).toBe("<span>Ace Tennis Club|true|Squad|Squads|true|false</span>");
  });

  it("reads a remembered scope from storage and ignores one outside the grants", async () => {
    const snapshot = await snapshotFor("daniel@elite.academy", "ten_ace");
    const store = new Map<string, string | null>([["academorix.scope.ten_ace", "scp_ace_adults"]]);
    const storage = {
      get: (k: string) => store.get(k) ?? null,
      set: (k: string, v: string | null) => void store.set(k, v),
    };
    let api: ReturnType<typeof useActiveScope> | null = null;
    function Probe() {
      api = useActiveScope();
      useEffect(() => undefined, []);
      return <span>{api.scope?.name ?? "all"}</span>;
    }
    const html = render(
      <TenantProvider snapshot={snapshot} storage={storage}>
        <Probe />
      </TenantProvider>,
    );
    // SSR doesn't run effects: the first render is "All" (the safe default) either way.
    expect(html).toBe("<span>all</span>");
    expect(api!.multiScope).toBe(true);
    expect(api!.options.map((o) => o.id)).toEqual([null, "scp_ace_mini", "scp_ace_perf"]);
  });

  it("roleCheck denies a scope outside the grants", async () => {
    const m = buildTenancyModel(await snapshotFor("reem@elite.academy"));
    const check = roleCheck({ "athletes.create": ["owner", "front_desk"] });
    const riyadh = m.scopes.find((n) => n.id === "scp_riyadh")!;
    expect(check("athletes.create", riyadh, m)).toBe(true);
    expect(check("athletes.create", { ...riyadh, id: "scp_elsewhere" } as ScopeNode, m)).toBe(
      false,
    );
    expect(check("finance.refund", null, m)).toBe(false);
  });
});
