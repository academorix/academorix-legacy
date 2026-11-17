import type { EntityManager } from "@mikro-orm/postgresql";
import { describe, expect, expectTypeOf, it } from "vitest";

import type { AuthData } from "./auth-data";
import { isTenantCaller, type Caller, type Em } from "./caller";
import { authAs } from "./synthetic-auth";

describe("caller types", () => {
  it("Caller is AuthData with a tenant string; Em is the entity manager", () => {
    expectTypeOf<Caller["tenantID"]>().toEqualTypeOf<string>();
    expectTypeOf<Caller>().toMatchTypeOf<AuthData>();
    expectTypeOf<Em>().toEqualTypeOf<EntityManager>();
    expect(true).toBe(true);
  });

  it("isTenantCaller is true only when the session has entered an academy", () => {
    const inTenant = authAs({ tenantID: "ten_abc" });
    expect(isTenantCaller(inTenant)).toBe(true);
    expect(isTenantCaller(authAs({ tenantID: null }))).toBe(false);
    expect(isTenantCaller(null)).toBe(false);
    expect(isTenantCaller(undefined)).toBe(false);
    expect(isTenantCaller({ ...inTenant, tenantID: "" })).toBe(false);
  });

  it("narrows to a Caller whose tenant is a string", () => {
    const a: AuthData = authAs({ tenantID: "ten_abc" });
    if (!isTenantCaller(a)) throw new Error("expected a tenant caller");
    const tenant: string = a.tenantID;
    expect(tenant).toBe("ten_abc");
  });
});
