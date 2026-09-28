import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const signedIn = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : `unknown: ${String(e)}`),
  );
let n = 0;
const key = () => `s${++n}`;

describe("fixture settings (account + business entities)", () => {
  it("serves the account, the seeded entities (same ids) and the account's academies", async () => {
    const c = await signedIn("reem@elite.academy");
    expect((await c.account()).id).toBe("acc_elite_group");
    const ids = (await c.businessEntities()).map((e) => e.id);
    expect(ids).toEqual(["ent_elite_llc", "ent_aquatics_ksa", "ent_haddad"]);
    const academies = await c.accountAcademies();
    expect(academies.map((a) => a.id)).toEqual(["ten_elite", "ten_ace"]);
    expect(academies[0]!.businessTypeLabel).toBe("Multi-sport academy");
  });

  it("is ONE store: an entity edit reaches commerce's invoicing view", async () => {
    const c = await signedIn("reem@elite.academy");
    const before = await c.invoicingSettings();
    const ksa = before.entities.find((e) => e.entity.id === "ent_aquatics_ksa")!;
    expect(ksa.vatNumberMasked).toBe("—");

    await c.updateBusinessEntity({
      idempotencyKey: key(),
      id: "ent_aquatics_ksa",
      patch: { vatNumber: "300000000000003" },
    });
    const after = await c.invoicingSettings();
    expect(
      after.entities.find((e) => e.entity.id === "ent_aquatics_ksa")!.vatNumberMasked,
    ).not.toBeNull();

    // A created entity shows up in commerce too.
    const created = await c.createBusinessEntity({
      idempotencyKey: key(),
      legalName: "Elite Bahrain WLL",
      country: "BH",
      type: "company",
      vatNumber: null,
      crNumber: null,
      address: "Manama",
    });
    expect((await c.invoicingSettings()).entities.some((e) => e.entity.id === created.id)).toBe(
      true,
    );
  });

  it("archives an entity through its status; replays are idempotent", async () => {
    const c = await signedIn("reem@elite.academy");
    const k = key();
    const a = await c.setBusinessEntityStatus({
      idempotencyKey: k,
      id: "ent_elite_llc",
      status: "archived",
    });
    const b = await c.setBusinessEntityStatus({
      idempotencyKey: k,
      id: "ent_elite_llc",
      status: "archived",
    });
    expect(a).toEqual(b);
    expect((await c.businessEntities()).find((e) => e.id === "ent_elite_llc")!.status).toBe(
      "archived",
    );
  });

  it("keeps the account private to owners and admins", async () => {
    const c = await signedIn("hessa@elite.academy");
    expect(await code(c.businessEntities())).toBe("permission_denied");
    expect(await code(c.account())).toBe("permission_denied");
    expect(await code(c.renameAccount({ idempotencyKey: key(), name: "X" }))).toBe(
      "permission_denied",
    );
  });

  it("namespaces scope settings by tenant", async () => {
    const c = await signedIn("reem@elite.academy");
    await c.saveScopeSettings({
      idempotencyKey: key(),
      key: "tenant:general",
      values: { timezone: "Asia/Dubai" },
    });
    expect(await c.scopeSettings("tenant:general")).toEqual({ timezone: "Asia/Dubai" });
    await c.switchTenant({ idempotencyKey: key(), tenantId: "ten_ace" });
    expect(await c.scopeSettings("tenant:general")).toEqual({});
  });
});
