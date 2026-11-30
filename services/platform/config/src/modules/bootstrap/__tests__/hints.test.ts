import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam } from "~encore/clients";

import { bootstrapSources, serveBootstrap } from "../../config/actions/api.action";
import { hintCounters } from "../../../infra/cache";
import {
  BOOTSTRAP_RULE,
  HINT_RULE,
  hintAllowed,
  pickHint,
  resolveHint,
  withinLimit,
  type HintOwners,
} from "../services/hints.service";
import { configAcademy, type ConfigAcademy } from "../../../__tests__/test-world";

/* Property 7 and Requirement 3: single, ordered, non-disclosing hint resolution. */

const TOKEN = `${newPublicId("tenant")}.${"x".repeat(32)}`;

const fakeOwners = (opts: { invite?: string | null; fail?: boolean } = {}): HintOwners => ({
  inviteAcademy: async () => {
    if (opts.fail) throw new Error("down");
    return opts.invite ?? null;
  },
  academyBySlug: async (slug) =>
    slug === "elite"
      ? { id: "ten_slug", slug: "elite", name: "Elite", logoUrl: null, brandColor: "#111" }
      : null,
  academyByHost: async (host) =>
    host === "portal.elitefc.ae"
      ? { id: "ten_host", slug: "elite", name: "Elite", logoUrl: null, brandColor: "#111" }
      : null,
  academyById: async (id) =>
    id === opts.invite
      ? { id, slug: "invited", name: "Invited", logoUrl: "https://x/logo.png", brandColor: "#222" }
      : null,
});

describe("Property 7: hint resolution", () => {
  it("applies at most one hint, and an invite wins over a workspace slug", () => {
    expect(pickHint({})).toBeNull();
    expect(pickHint({ workspace: "Elite " })).toEqual({ kind: "workspace", slug: "elite" });
    expect(pickHint({ workspace: "not a slug!" })).toBeNull();
    expect(pickHint({ invite: TOKEN, workspace: "elite" })).toEqual({
      kind: "invite",
      token: TOKEN,
    });
    expect(pickHint({ invite: "garbage", workspace: "elite" })).toEqual({
      kind: "workspace",
      slug: "elite",
    });
  });

  it("resolves an invite to the inviting academy, with no invitee field", async () => {
    const invited = newPublicId("tenant");
    const b = await resolveHint({ kind: "invite", token: TOKEN }, fakeOwners({ invite: invited }));
    expect(b).toEqual({
      id: invited,
      slug: "invited",
      name: "Invited",
      logo: { light: "https://x/logo.png", dark: null },
      theme: { brandColor: "#222" },
      poweredBy: true,
    });
    expect(JSON.stringify(b)).not.toMatch(/email|role/i);
  });

  it("never exposes an uploaded fil_ logo to a signed-out caller", async () => {
    const owners = fakeOwners();
    const withLogo = {
      ...(await owners.academyBySlug("elite")),
      theme: { logo: { light: "fil_01ABC", dark: "https://x/d.png" } },
    } as NonNullable<Awaited<ReturnType<HintOwners["academyBySlug"]>>>;
    const b = await resolveHint(
      { kind: "workspace", slug: "elite" },
      { ...owners, academyBySlug: async () => withLogo },
    );
    expect(b?.logo).toEqual({ light: null, dark: "https://x/d.png" });
  });

  it("a custom-domain host is the last hint and resolves through its owner", async () => {
    expect(pickHint({ host: "Portal.EliteFC.ae" })).toEqual({
      kind: "host",
      host: "portal.elitefc.ae",
    });
    expect(pickHint({ host: "not a host" })).toBeNull();
    expect(pickHint({ workspace: "elite", host: "portal.elitefc.ae" })).toEqual({
      kind: "workspace",
      slug: "elite",
    });
    const b = await resolveHint({ kind: "host", host: "portal.elitefc.ae" }, fakeOwners());
    expect(b).toMatchObject({ id: "ten_host", slug: "elite" });
    expect(await resolveHint({ kind: "host", host: "other.example.com" }, fakeOwners())).toBeNull();
  });

  it("an uploaded logo shows signed out through its public brand-assets copy (15.31)", async () => {
    const owners = fakeOwners();
    const withLogo = {
      ...(await owners.academyBySlug("elite")),
      logoUrl: "https://assets.example/brand-assets/t/f",
      theme: { logo: { light: "fil_01ABC", dark: null } },
    } as NonNullable<Awaited<ReturnType<HintOwners["academyBySlug"]>>>;
    const b = await resolveHint(
      { kind: "workspace", slug: "elite" },
      { ...owners, academyBySlug: async () => withLogo },
    );
    expect(b?.logo).toEqual({ light: "https://assets.example/brand-assets/t/f", dark: null });
  });

  it("a dark-backgrounds-only logo stays in the dark slot (#16)", async () => {
    const owners = fakeOwners();
    const withLogo = {
      ...(await owners.academyBySlug("elite")),
      logoUrl: "https://assets.example/brand-assets/t/white",
      theme: { logo: { light: null, dark: "fil_01WHITE" } },
    } as NonNullable<Awaited<ReturnType<HintOwners["academyBySlug"]>>>;
    const b = await resolveHint(
      { kind: "workspace", slug: "elite" },
      { ...owners, academyBySlug: async () => withLogo },
    );
    expect(b?.logo).toEqual({ light: null, dark: "https://assets.example/brand-assets/t/white" });
  });

  it("an unknown slug, a spent invite or an owner failure is academy: null", async () => {
    expect(await resolveHint({ kind: "workspace", slug: "nobody" }, fakeOwners())).toBeNull();
    expect(await resolveHint({ kind: "invite", token: TOKEN }, fakeOwners())).toBeNull();
    expect(
      await resolveHint({ kind: "invite", token: TOKEN }, fakeOwners({ fail: true })),
    ).toBeNull();
  });
});

describe("hints against the real owners", () => {
  let A: ConfigAcademy;
  const q = (extra: Record<string, string> = {}) =>
    new URLSearchParams({ platform: "web", version: "1.0.0", ...extra });

  beforeAll(async () => {
    A = await configAcademy("cfhn");
  });

  it("a workspace slug of an active academy brings its public branding (3.1)", async () => {
    const r = await serveBootstrap(q({ workspace: A.slug }), { address: "203.0.113.1" });
    expect(r.status).toBe(200);
    const body = JSON.parse(r.body!);
    expect(body.academy).toMatchObject({ id: A.tenantId, slug: A.slug, poweredBy: true });
    expect(body.academy.theme).toEqual({ brandColor: "#0E7C66" });
    expect(Object.keys(body.academy).sort()).toEqual(
      ["id", "logo", "name", "poweredBy", "slug", "theme"].sort(),
    );
  });

  it("an unknown slug or an unknown invite answers like no hint (3.3)", async () => {
    const plain = await serveBootstrap(q(), { address: "203.0.113.2" });
    for (const extra of [{ workspace: "nobody-here-x" }, { invite: TOKEN }] as Record<
      string,
      string
    >[]) {
      const r = await serveBootstrap(q(extra), { address: "203.0.113.2" });
      expect(r.status).toBe(plain.status);
      expect(JSON.parse(r.body!).academy).toBeNull();
      expect(r.headers["ETag"]).toBe(plain.headers["ETag"]);
    }
    expect(await iam.inviteAcademy({ token: TOKEN })).toEqual({ tenantId: null });
    expect(await iam.inviteAcademy({ token: "nope" })).toEqual({ tenantId: null });
  });

  it("over 60 hinted requests a minute from one address: the hint is ignored (3.5)", async () => {
    const addr = `198.51.100.${Math.floor(Math.random() * 200)}`;
    const now = Date.now();
    for (let i = 0; i < HINT_RULE.max; i++)
      expect(await hintAllowed(hintCounters, addr, now)).toBe(true);
    expect(await hintAllowed(hintCounters, addr, now)).toBe(false);
    // another address is unaffected; the next window starts fresh
    expect(await hintAllowed(hintCounters, `${addr}0`, now)).toBe(true);
    expect(await hintAllowed(hintCounters, addr, now + HINT_RULE.windowMs)).toBe(true);
  });

  it("a limited address gets the hint-less payload, not an error", async () => {
    const addr = "192.0.2.77";
    for (let i = 0; i <= HINT_RULE.max; i++) await hintAllowed(hintCounters, addr);
    const r = await serveBootstrap(q({ workspace: A.slug }), { address: addr }, bootstrapSources);
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body!).academy).toBeNull();
  });
});

describe("every bootstrap request, per address", () => {
  const plain = new URLSearchParams({ platform: "web", version: "1.0.0" });

  it("past BOOTSTRAP_RULE.max a minute from one address: 429 resource_exhausted", async () => {
    const addr = `192.0.2.${Math.floor(Math.random() * 250)}`;
    const now = Date.now();
    for (let i = 0; i < BOOTSTRAP_RULE.max; i++)
      expect(await withinLimit(hintCounters, BOOTSTRAP_RULE, addr, now)).toBe(true);
    const r = await serveBootstrap(plain, { address: addr }, bootstrapSources);
    expect(r.status).toBe(429);
    expect(JSON.parse(r.body!).code).toBe("resource_exhausted");
    // another address is unaffected
    const other = await serveBootstrap(plain, { address: `${addr}1` }, bootstrapSources);
    expect(other.status).toBe(200);
  });
});
