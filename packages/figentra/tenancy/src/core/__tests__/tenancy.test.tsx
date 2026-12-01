import type { TenancySnapshot } from "@academorix/api";
import {
  ACADEMORIX_SCOPE_TYPES,
  type Persona,
  type Role,
  type ScopeNode,
  type Tenant,
  type TenantMembership,
} from "@academorix/domain";
import { createI18n } from "@academorix/i18n";
import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { I18nProvider } from "@academorix/i18n/react";
import { useEffect } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { roleCheck } from "../checks";
import {
  TenantProvider,
  useActiveScope,
  useCan,
  useOptionalActiveScope,
  useScopeLabel,
  useScopeLevels,
  useTenant,
  type TenancyValue,
  useTenancyContext,
} from "../context";
import { localizeScopeOptions } from "../labels";
import { buildTenancyModel, inActiveScope, resolveActiveScope } from "../model";

/*
 * Tenancy snapshots as `GET /tenancy/context` answers them (domain-level test data): two
 * academies under one account — Elite (academy → organization → branch → team) and Ace Tennis
 * Club (academy → team, "Squad" labels).
 */
const ELITE: Tenant = {
  id: "ten_elite",
  accountId: "acc_elite_group",
  slug: "elite",
  name: "Elite Sports Academy",
  businessType: "multi_sport",
  logoUrl: null,
  brandColor: "#0E7C66",
  reportingCurrency: "AED",
  dataRegion: "uae",
  sports: [
    { sportKey: "football", enabled: true },
    { sportKey: "swimming", enabled: true },
    { sportKey: "tennis", enabled: true },
  ],
};
const ACE: Tenant = {
  id: "ten_ace",
  accountId: "acc_elite_group",
  slug: "ace",
  name: "Ace Tennis Club",
  businessType: "club",
  logoUrl: null,
  brandColor: "#7A3FD1",
  reportingCurrency: "AED",
  dataRegion: "uae",
  sports: [{ sportKey: "tennis", enabled: true }],
};
const node = (
  tenantId: string,
  id: string,
  type: string,
  name: string,
  path: string,
  parentId: string | null,
): ScopeNode => ({ id, tenantId, type, name, path, parentId, status: "active" });
const ELITE_TREE: readonly ScopeNode[] = [
  node("ten_elite", "scp_elite", "academy", "Elite Sports Academy", "elite", null),
  node("ten_elite", "scp_org_sport", "organization", "Elite Sport", "elite.sport", "scp_elite"),
  node(
    "ten_elite",
    "scp_org_aquatics",
    "organization",
    "Elite Aquatics",
    "elite.aquatics",
    "scp_elite",
  ),
  node(
    "ten_elite",
    "scp_downtown",
    "branch",
    "Downtown Sports Park",
    "elite.sport.downtown",
    "scp_org_sport",
  ),
  node(
    "ten_elite",
    "scp_marina",
    "branch",
    "Marina Aquatics Centre",
    "elite.sport.marina",
    "scp_org_sport",
  ),
  node(
    "ten_elite",
    "scp_riyadh",
    "branch",
    "Riyadh Aquatics Club",
    "elite.aquatics.riyadh",
    "scp_org_aquatics",
  ),
  node(
    "ten_elite",
    "scp_tea_u10",
    "team",
    "U10 Boys",
    "elite.sport.downtown.tea_u10",
    "scp_downtown",
  ),
  node(
    "ten_elite",
    "scp_tea_swim",
    "team",
    "Advanced Swim Squad",
    "elite.sport.marina.tea_swim",
    "scp_marina",
  ),
];
const ACE_TREE: readonly ScopeNode[] = [
  node("ten_ace", "scp_ace", "academy", "Ace Tennis Club", "ace", null),
  node("ten_ace", "scp_ace_mini", "team", "Mini tennis", "ace.mini", "scp_ace"),
  node("ten_ace", "scp_ace_perf", "team", "Performance squad", "ace.performance", "scp_ace"),
  node("ten_ace", "scp_ace_adults", "team", "Adult cardio", "ace.adults", "scp_ace"),
];
const membership = (t: Tenant, personas: readonly Persona[] = []): TenantMembership => ({
  tenant: { id: t.id, name: t.name, slug: t.slug, logoUrl: t.logoUrl, brandColor: t.brandColor },
  personas,
});
const ACCOUNT = { id: "acc_elite_group", name: "Elite Group" };

function eliteSnapshot(o: {
  memberships: readonly TenantMembership[];
  grantedPaths: readonly string[];
  consoleRole: Role | null;
}): TenancySnapshot {
  return {
    account: ACCOUNT,
    tenant: ELITE,
    memberships: o.memberships,
    scopeConfig: { enabled: ["academy", "organization", "branch", "team"] },
    scopes: ELITE_TREE,
    grantedPaths: o.grantedPaths,
    consoleRole: o.consoleRole,
    flags: { multiBranch: true, aiPreview: true, onlinePayments: true },
  };
}
function aceSnapshot(o: {
  memberships: readonly TenantMembership[];
  grantedPaths: readonly string[];
  consoleRole: Role | null;
}): TenancySnapshot {
  // The visible tree: granted subtrees plus their ancestors.
  const scopes = ACE_TREE.filter((n) =>
    o.grantedPaths.some(
      (g) => n.path === g || n.path.startsWith(`${g}.`) || g.startsWith(`${n.path}.`),
    ),
  );
  return {
    account: ACCOUNT,
    tenant: ACE,
    memberships: o.memberships,
    scopeConfig: {
      enabled: ["academy", "team"],
      labels: { team: { label: "Squad", pluralLabel: "Squads" } },
    },
    scopes,
    grantedPaths: o.grantedPaths,
    consoleRole: o.consoleRole,
    flags: { multiBranch: false, aiPreview: false, onlinePayments: false },
  };
}

/** The account owner runs both academies. */
const ownerAtElite = eliteSnapshot({
  memberships: [membership(ELITE), membership(ACE)],
  grantedPaths: ["elite"],
  consoleRole: "owner",
});
const ownerAtAce = aceSnapshot({
  memberships: [membership(ELITE), membership(ACE)],
  grantedPaths: ["ace"],
  consoleRole: "owner",
});
/** A coach at both academies: two Ace squads. */
const coachAtAce = aceSnapshot({
  memberships: [membership(ELITE, ["coach"]), membership(ACE, ["coach"])],
  grantedPaths: ["ace.mini", "ace.performance"],
  consoleRole: null,
});
/** A parent with a child at each academy. */
const parentAtElite = eliteSnapshot({
  memberships: [membership(ELITE, ["family"]), membership(ACE, ["family"])],
  grantedPaths: ["elite"],
  consoleRole: null,
});
/** Front desk at Elite only. */
const frontDeskAtElite = eliteSnapshot({
  memberships: [membership(ELITE)],
  grantedPaths: ["elite"],
  consoleRole: "front_desk",
});

describe("tenancy model", () => {
  it("Elite owner: branding, flags, a tenant switcher and 'All branches' options", () => {
    const m = buildTenancyModel(ownerAtElite, ACADEMORIX_SCOPE_TYPES);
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

  it("Ace (academy → team) uses the tenant's 'Squad' label for its options", () => {
    const m = buildTenancyModel(ownerAtAce, ACADEMORIX_SCOPE_TYPES);
    expect(m.levels.enabled.map((l) => l.key)).toEqual(["academy", "team"]);
    expect(m.scopeOptions.map((o) => o.label)).toEqual([
      "All squads",
      "Adult cardio",
      "Mini tennis",
      "Performance squad",
    ]);
  });

  it("a coach with two teams gets the multi-scope chip; a parent does not", () => {
    const coach = buildTenancyModel(coachAtAce, ACADEMORIX_SCOPE_TYPES);
    expect(coach.multiScope).toBe(true);
    expect(coach.scopeOptions.map((o) => o.label)).toEqual([
      "All squads",
      "Mini tennis",
      "Performance squad",
    ]);
    const parent = buildTenancyModel(parentAtElite, ACADEMORIX_SCOPE_TYPES);
    expect(parent.multiScope).toBe(false);
    expect(parent.canSwitchTenant).toBe(true);
  });

  it("a single-membership user has no tenant switcher", () => {
    const m = buildTenancyModel(frontDeskAtElite, ACADEMORIX_SCOPE_TYPES);
    expect(m.canSwitchTenant).toBe(false);
  });

  it("only honours an active scope inside the caller's grants", () => {
    const coach = buildTenancyModel(coachAtAce, ACADEMORIX_SCOPE_TYPES);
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
        <TenantProvider scopeTypes={ACADEMORIX_SCOPE_TYPES} snapshot={undefined}>
          <Probe />
        </TenantProvider>,
      ),
    ).toBe("<span>false</span>");
    expect(seen!.status).toBe("loading");
  });

  it("surfaces a failed snapshot load through useScopeLevels", () => {
    const boom = new Error("down");
    let seen: ReturnType<typeof useScopeLevels> | null = null;
    function Probe() {
      seen = useScopeLevels();
      return null;
    }
    render(
      <TenantProvider
        scopeTypes={ACADEMORIX_SCOPE_TYPES}
        error={boom}
        snapshot={undefined}
        onRetry={() => {}}
      >
        <Probe />
      </TenantProvider>,
    );
    expect(seen!.error).toBe(boom);
    expect(seen!.levels).toBeNull();
    expect(typeof seen!.retry).toBe("function");
  });

  it("exposes the tenant, labels and the injected permission check", () => {
    const snapshot = ownerAtAce;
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
      <TenantProvider
        scopeTypes={ACADEMORIX_SCOPE_TYPES}
        can={roleCheck({ "structure.edit": ["owner", "admin"] })}
        snapshot={snapshot}
      >
        <Probe />
      </TenantProvider>,
    );
    expect(html).toBe("<span>Ace Tennis Club|true|Squad|Squads|true|false</span>");
  });

  it("reads a remembered scope from storage and ignores one outside the grants", () => {
    const snapshot = coachAtAce;
    const store = new Map<string, string | null>([["scope.ten_ace", "scp_ace_adults"]]);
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
      <I18nProvider catalogs={ACADEMORIX_CATALOGS} locale="en" locales={ACADEMORIX_LOCALES}>
        <TenantProvider scopeTypes={ACADEMORIX_SCOPE_TYPES} snapshot={snapshot} storage={storage}>
          <Probe />
        </TenantProvider>
      </I18nProvider>,
    );
    // SSR doesn't run effects: the first render is "All" (the safe default) either way.
    expect(html).toBe("<span>all</span>");
    expect(api!.multiScope).toBe(true);
    expect(api!.options.map((o) => o.id)).toEqual([null, "scp_ace_mini", "scp_ace_perf"]);
  });

  it("useActiveScope hands out the 'All …' option in the reader's language", () => {
    function Probe() {
      const { options } = useActiveScope();
      return <span>{`${options[0]?.label}|${options[1]?.levelLabel}`}</span>;
    }
    const first = (locale: "en" | "ar" | "ru", snapshot: TenancySnapshot) =>
      render(
        <I18nProvider catalogs={ACADEMORIX_CATALOGS} locale={locale} locales={ACADEMORIX_LOCALES}>
          <TenantProvider scopeTypes={ACADEMORIX_SCOPE_TYPES} snapshot={snapshot}>
            <Probe />
          </TenantProvider>
        </I18nProvider>,
      );
    expect(first("en", ownerAtElite)).toBe("<span>All branches|Organisation</span>");
    expect(first("ar", ownerAtElite)).toBe("<span>كل فروع|مؤسسة</span>");
    expect(first("ru", ownerAtElite)).toBe("<span>Все: филиалы|Организация</span>");
    // The tenant's own word ("Squad") wins over the catalogue in every language.
    expect(first("en", ownerAtAce)).toBe("<span>All squads|Squad</span>");
    expect(first("ar", ownerAtAce)).toBe("<span>كل squads|Squad</span>");
  });

  it("useScopeLabel names a level in the reader's language, the tenant's rename winning (ACA-2154)", () => {
    function Probe() {
      const label = useScopeLabel();
      return <span>{`${label("region", { plural: true })}|${label("team")}`}</span>;
    }
    const first = (locale: "en" | "ar" | "ru", snapshot: TenancySnapshot) =>
      render(
        <I18nProvider catalogs={ACADEMORIX_CATALOGS} locale={locale} locales={ACADEMORIX_LOCALES}>
          <TenantProvider scopeTypes={ACADEMORIX_SCOPE_TYPES} snapshot={snapshot}>
            <Probe />
          </TenantProvider>
        </I18nProvider>,
      );
    expect(first("en", ownerAtElite)).toBe("<span>Regions|Team</span>");
    expect(first("ar", ownerAtElite)).toBe("<span>مناطق|فريق</span>");
    expect(first("ar", ownerAtAce)).toBe("<span>مناطق|Squad</span>");
  });

  it("useActiveScope still throws outside a TenantProvider", () => {
    function Probe() {
      useActiveScope();
      return null;
    }
    expect(() =>
      render(
        <I18nProvider catalogs={ACADEMORIX_CATALOGS} locale="en" locales={ACADEMORIX_LOCALES}>
          <Probe />
        </I18nProvider>,
      ),
    ).toThrow("Tenancy hooks must be used inside <TenantProvider>");
  });

  // ACA-2143: the personal onboarding journey of a member invited a moment ago, before any
  // academy is active — no provider at all, or a provider whose snapshot never loaded.
  it("useOptionalActiveScope answers 'All' with no options when no tenant is active", () => {
    let api: ReturnType<typeof useOptionalActiveScope> | null = null;
    function Probe() {
      api = useOptionalActiveScope();
      return <span>{`${api.scope?.name ?? "all"}|${api.options.length}`}</span>;
    }
    const withI18n = (el: React.ReactElement) =>
      render(
        <I18nProvider catalogs={ACADEMORIX_CATALOGS} locale="en" locales={ACADEMORIX_LOCALES}>
          {el}
        </I18nProvider>,
      );
    expect(withI18n(<Probe />)).toBe("<span>all|0</span>");
    expect(api!.path).toBeNull();
    expect(api!.multiScope).toBe(false);
    expect(api!.selectable).toEqual([]);
    expect(() => api!.setScope("scp_riyadh")).not.toThrow();
    expect(
      withI18n(
        <TenantProvider
          error={new Error("no active academy")}
          scopeTypes={ACADEMORIX_SCOPE_TYPES}
          snapshot={undefined}
        >
          <Probe />
        </TenantProvider>,
      ),
    ).toBe("<span>all|0</span>");
  });

  it("useOptionalActiveScope matches useActiveScope once a tenant is active", () => {
    function Probe() {
      const optional = useOptionalActiveScope();
      const strict = useActiveScope();
      return (
        <span>{`${optional.options.map((o) => o.id).join(",")}=${strict.options.map((o) => o.id).join(",")}`}</span>
      );
    }
    const html = render(
      <I18nProvider catalogs={ACADEMORIX_CATALOGS} locale="en" locales={ACADEMORIX_LOCALES}>
        <TenantProvider scopeTypes={ACADEMORIX_SCOPE_TYPES} snapshot={coachAtAce}>
          <Probe />
        </TenantProvider>
      </I18nProvider>,
    );
    expect(html).toBe("<span>,scp_ace_mini,scp_ace_perf=,scp_ace_mini,scp_ace_perf</span>");
  });

  it("roleCheck denies a scope outside the grants", () => {
    const m = buildTenancyModel(ownerAtElite, ACADEMORIX_SCOPE_TYPES);
    const check = roleCheck({ "athletes.create": ["owner", "front_desk"] });
    const riyadh = m.scopes.find((n) => n.id === "scp_riyadh")!;
    expect(check("athletes.create", riyadh, m)).toBe(true);
    expect(check("athletes.create", { ...riyadh, id: "scp_elsewhere" }, m)).toBe(false);
    expect(check("finance.refund", null, m)).toBe(false);
  });
});

describe("localizeScopeOptions", () => {
  const lang = (locale: "en" | "ar" | "ru") => {
    const i18n = createI18n({
      locales: ACADEMORIX_LOCALES,
      catalogs: ACADEMORIX_CATALOGS,
      locale,
    });
    return { t: i18n.t, language: i18n.definition.catalog };
  };

  it("translates 'All …' and the group titles through the catalogue, not the node names", () => {
    const m = buildTenancyModel(ownerAtElite, ACADEMORIX_SCOPE_TYPES);
    expect(m.scopeOptions[0]).toMatchObject({ id: null, allOf: "branch", label: "All branches" });
    const ar = localizeScopeOptions(m.scopeOptions, m.levels, lang("ar"));
    expect(ar[0]).toMatchObject({ id: null, label: "كل فروع", levelLabel: null });
    const downtown = ar.find((o) => o.id === "scp_downtown");
    expect(downtown).toMatchObject({ label: "Downtown Sports Park", levelLabel: "فرع" });
    expect(ar.map((o) => o.id)).toEqual(m.scopeOptions.map((o) => o.id));
    const ru = localizeScopeOptions(m.scopeOptions, m.levels, lang("ru"));
    expect(ru[0]?.label).toBe("Все: филиалы");
  });

  it("falls back to the level's own label for a level the catalogue does not know", () => {
    const m = buildTenancyModel(ownerAtElite, ACADEMORIX_SCOPE_TYPES);
    const custom = m.scopeOptions.map((o) => (o.allOf ? { ...o, allOf: "organization" } : o));
    const t = Object.assign((key: string) => key, {
      has: () => false,
      dynamic: (_key: string, fallback: string) => fallback,
      langOf: () => null,
    });
    const out = localizeScopeOptions(custom, m.levels, { t, language: "en" });
    expect(out[0]?.label).toBe("All branches");
    expect(out.find((o) => o.id === "scp_downtown")?.levelLabel).toBe("Branch");
  });
});
