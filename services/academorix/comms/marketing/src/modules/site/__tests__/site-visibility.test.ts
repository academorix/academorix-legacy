import { randomBytes } from "node:crypto";

import type {
  SiteContactSectionV2,
  SiteDocumentV2,
  SiteProgrammesSection,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { iam, accounts as identity, marketing, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { opsWorld, type OpsWorld } from "../../../../../../operations/scheduling/src/__tests__/test-world";
import type { AttemptStore } from "#lib/rate-attempt";
import { takeNetworkAttempt, type RateLimitKey } from "#lib/rate-limit";
import { auditRecorded } from "../../../../../../../platform/audit/src/infra/topics";
import { sendLimits } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { VIEW_HANDLE_TTL_SECONDS, previewViews, tokenHash } from "../actions/site-preview.action";
import { SITE_ACCESS_IP, SITE_ACCESS_IP_SITE } from "../functions/site-visibility-rule.function";
import { publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * Website visibility (Website → Visibility, 27 Nov 2026), on the API: what each mode serves on the
 * public reads (resolve, live data, the holding page, the forms), the default for a new academy,
 * the password (hash only, the limiter, the signed access value), the preview grant's bypass and
 * the audit (enums only). The sites Worker's side (cookie, robots, sitemap, llms.txt, noindex) is
 * tested in apps/sites/renderer/scripts/__tests__/site-visibility.test.mjs.
 */

const PASSWORD = "Falcons-preview-2026";

const codeOf = (e: unknown): string =>
  typeof e === "object" && e !== null && "code" in e && typeof e.code === "string"
    ? e.code
    : String(e);

/** The coded refusal's stable code (`details.fields[{ field: "code" }]`). */
function stableOf(e: unknown): string {
  if (typeof e === "object" && e !== null && "details" in e) {
    const d = e.details;
    if (typeof d === "object" && d !== null && "fields" in d && Array.isArray(d.fields))
      for (const f of d.fields)
        if (
          typeof f === "object" &&
          f !== null &&
          "field" in f &&
          f.field === "code" &&
          "message" in f &&
          typeof f.message === "string"
        )
          return f.message;
  }
  return String(e);
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return codeOf(e);
  }
};

const stable = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return stableOf(e);
  }
};

interface World extends OpsWorld {
  host: string;
  /** A member with a REAL admin grant in iam (the preview re-checks grants from iam). */
  admin: AuthData;
}

async function admin(w: OpsWorld): Promise<AuthData> {
  const u = await identity.createUser({
    email: `${testSlug("vis")}@example.test`,
    name: "Vera Visible",
    password: null,
    givenName: "Vera",
    familyName: "Visible",
  });
  await identity.addMembership({
    userId: u.userId,
    tenantId: w.tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.createGrant(
    {
      idempotencyKey: idem(),
      subjectUserId: u.userId,
      role: "admin",
      permission: null,
      scopeId: w.rootScopeId,
    },
    { authData: w.owner },
  );
  return authAs({
    tenantID: w.tenantId,
    userID: u.userId,
    name: "Vera Visible",
    grants: [grant("admin", w.rootPath)],
  });
}

async function world(tag: string): Promise<World> {
  const w = await opsWorld(tag);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  if (!academy) throw new Error("the test academy has no profile");
  return { ...w, host: `${academy.slug}.sites.academorix.test`, admin: await admin(w) };
}

function doc(w: World, title: string): SiteDocumentV2 {
  const programmes: SiteProgrammesSection = {
    id: "progs",
    kind: "programmes",
    items: [{ ref: w.u10.id, label: { en: "Mini Falcons" } }],
  };
  // The enquiry form exists only where the published site shows a contact section (site-forms.ts
  // `hasForm`, plan §9.3), so the document carries one: the forms read below are then open to a
  // visitor the mode lets in, and shut for every other.
  const contact: SiteContactSectionV2 = {
    id: "contact",
    kind: "contact",
    title: { en: "Find us" },
    email: "hello@falcons.example",
  };
  return {
    schema: 2,
    defaultLocale: "en",
    locales: ["en"],
    design: { preset: "bold", mode: "system" },
    announcement: null,
    header: { links: [], button: null },
    footer: { links: [] },
    pages: [
      {
        id: "home",
        path: "/",
        title: { en: "Home" },
        sections: [
          { id: "hero", kind: "hero", title: { en: title }, background: "pattern" },
          programmes,
          contact,
        ],
      },
    ],
    seo: {},
  };
}

async function publish(w: World, title = "Falcons"): Promise<void> {
  const v = await marketing.siteEditorV2({ authData: w.owner });
  const saved = await marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: doc(w, title) },
    { authData: w.owner },
  );
  await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: w.owner });
}

const setMode = (w: World, input: Parameters<typeof marketing.saveSiteVisibility>[0]) =>
  marketing.saveSiteVisibility(input, { authData: w.owner });

const resolve = (w: World, access?: string) =>
  marketing.resolveSite({ host: w.host, accept: "v2", siteAccess: access });
const holding = (w: World) => marketing.siteHolding({ host: w.host });
const liveData = (w: World, access?: string) =>
  marketing.siteData({ host: w.host, siteAccess: access });
const access = (w: World, password: string) => marketing.siteAccess({ host: w.host, password });

/** The access value of a right password (a test that expects one fails here without it). */
async function unlock(w: World, password: string): Promise<string> {
  const r = await access(w, password);
  if (r.outcome !== "ok" || !r.token) throw new Error(`no access value: ${r.outcome}`);
  return r.token;
}

let A: World;
let B: World;

beforeAll(async () => {
  A = await world("visa");
  B = await world("visb");
});

describe("a new academy", () => {
  it("is coming soon from sign-up: its host answers the holding page, never a site", async () => {
    const N = await world("visn");
    expect(await code(resolve(N))).toBe("not_found");
    const h = await holding(N);
    expect(h.mode).toBe("coming_soon");
    expect(h.notify).toBe(true);
    expect(h.academy.slug).toBe(N.host.split(".")[0]);
    expect(h.primaryHost).toBeTruthy();
    expect(h.words.words.en).toBeTruthy();
    const v = await marketing.siteVisibility({ authData: N.owner });
    expect(v).toMatchObject({ mode: "coming_soon", chosen: false, hasPassword: false });
    expect(v.published).toBe(false);
  });

  it("an academy that publishes without choosing goes live (every site live before stays live)", async () => {
    await publish(A);
    expect((await resolve(A)).academy.slug).toBe(A.host.split(".")[0]);
    expect(await code(holding(A))).toBe("not_found");
    expect((await marketing.siteVisibility({ authData: A.owner })).mode).toBe("live");
  });
});

describe("what each mode serves", () => {
  it("coming soon: no document, no live data, no news; the holding page; only the notify form", async () => {
    await publish(B);
    await setMode(B, {
      idempotencyKey: idem(),
      mode: "coming_soon",
      contactPhone: "+971 4 123 4567",
      contactEmail: "hello@falcons.example",
    });
    // The academy makes chosen programmes bookable: the notify form still offers none.
    const forms = await marketing.siteFormSettings({ authData: B.owner });
    await marketing.saveSiteFormSettings(
      { settings: { ...forms.settings, bookable: "chosen", programmes: [B.u10.id] } },
      { authData: B.owner },
    );
    expect(await code(resolve(B))).toBe("not_found");
    expect(await code(liveData(B))).toBe("not_found");
    expect(await code(marketing.publicNewsList({ host: B.host }))).toBe("not_found");
    // Nor the site's words, pictures or files (marketing site-images / site-blocks tests).
    expect(await code(marketing.siteWords({ host: B.host }))).toBe("not_found");
    const h = await holding(B);
    expect(h).toMatchObject({
      mode: "coming_soon",
      notify: true,
      contact: { phone: "+971 4 123 4567", email: "hello@falcons.example" },
      maintenanceUntil: null,
    });
    // Nothing of the published document rides on the holding page.
    expect(JSON.stringify(h)).not.toContain("Mini Falcons");
    const enquiry = await marketing.siteFormsConfig({ host: B.host, kind: "enquiry" });
    expect(enquiry.on).toBe(true);
    expect(enquiry.programmes).toBeNull();
    expect(JSON.stringify(enquiry)).not.toContain(B.u10.id);
    for (const kind of ["trial", "register"])
      expect((await marketing.siteFormsConfig({ host: B.host, kind })).on).toBe(false);
  });

  it("maintenance: the short page with its end time; no document; no forms", async () => {
    const until = new Date(Date.now() + 3 * 3_600_000).toISOString();
    await setMode(B, { idempotencyKey: idem(), mode: "maintenance", maintenanceUntil: until });
    expect(await code(resolve(B))).toBe("not_found");
    expect(await code(liveData(B))).toBe("not_found");
    const h = await holding(B);
    expect(h.mode).toBe("maintenance");
    expect(h.notify).toBe(false);
    expect(Date.parse(h.maintenanceUntil ?? "")).toBe(Date.parse(until));
    expect((await marketing.siteFormsConfig({ host: B.host, kind: "enquiry" })).on).toBe(false);
  });

  it("maintenance refuses an end time in the past or more than 30 days away", async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const far = new Date(Date.now() + 31 * 86_400_000).toISOString();
    expect(
      await stable(
        setMode(B, { idempotencyKey: idem(), mode: "maintenance", maintenanceUntil: past }),
      ),
    ).toBe("marketing_site_maintenance_end_past");
    expect(
      await stable(
        setMode(B, { idempotencyKey: idem(), mode: "maintenance", maintenanceUntil: far }),
      ),
    ).toBe("marketing_site_maintenance_end_far");
  });

  it("live again: the site as before; the holding page is gone", async () => {
    await setMode(B, { idempotencyKey: idem(), mode: "live" });
    expect((await resolve(B)).academy.slug).toBe(B.host.split(".")[0]);
    expect((await liveData(B)).sections.length).toBeGreaterThan(0);
    expect(await code(holding(B))).toBe("not_found");
    expect((await marketing.siteWords({ host: B.host })).words.words.en).toBeTruthy();
  });

  it("an explicit choice survives a publish (the mode is sticky)", async () => {
    await setMode(B, { idempotencyKey: idem(), mode: "coming_soon" });
    await publish(B, "Falcons, new season");
    expect(await code(resolve(B))).toBe("not_found");
    expect((await holding(B)).mode).toBe("coming_soon");
    await setMode(B, { idempotencyKey: idem(), mode: "live" });
  });
});

describe("password mode", () => {
  it("needs a password of 8 to 128 characters the first time", async () => {
    const P = await world("visp");
    await publish(P);
    expect(await stable(setMode(P, { idempotencyKey: idem(), mode: "password" }))).toBe(
      "marketing_site_password_required",
    );
    // An academy that chose another mode and never set a password is refused the same way (a
    // refusal, not a NULL hash reaching `site_visibility_password_check`), and stays as it was.
    await setMode(P, { idempotencyKey: idem(), mode: "live" });
    expect(await stable(setMode(P, { idempotencyKey: idem(), mode: "password" }))).toBe(
      "marketing_site_password_required",
    );
    expect(await marketing.siteVisibility({ authData: P.owner })).toMatchObject({
      mode: "live",
      chosen: true,
      hasPassword: false,
    });
    expect(
      await stable(setMode(P, { idempotencyKey: idem(), mode: "password", password: "short" })),
    ).toBe("marketing_site_password_short");
    expect(
      await stable(
        setMode(P, { idempotencyKey: idem(), mode: "password", password: "x".repeat(129) }),
      ),
    ).toBe("marketing_site_password_long");
  });

  it("keeps only a scrypt hash: never the password, never sent back", async () => {
    const v = await setMode(A, { idempotencyKey: idem(), mode: "password", password: PASSWORD });
    expect(v).toMatchObject({ mode: "password", hasPassword: true, chosen: true });
    expect(JSON.stringify(v)).not.toContain(PASSWORD);
    expect(Object.keys(v)).not.toContain("password");
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ password_hash: string; access_key: string }[]>(
        `SELECT password_hash, access_key FROM site_visibility WHERE tenant_id = ?::uuid`,
        [fromPublicId("tenant", A.tenantId)],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.password_hash.startsWith("scrypt$")).toBe(true);
    expect(rows[0]?.password_hash).not.toContain(PASSWORD);
    expect(rows[0]?.access_key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const read = await marketing.siteVisibility({ authData: A.owner });
    expect(JSON.stringify(read)).not.toContain("scrypt");
  });

  it("serves the holding page, then the site only with a valid access value", async () => {
    expect(await code(resolve(A))).toBe("not_found");
    expect(await code(liveData(A))).toBe("not_found");
    expect((await holding(A)).mode).toBe("password");
    expect(await access(A, "not the password")).toEqual({
      outcome: "wrong",
      token: null,
      maxAgeSeconds: null,
    });
    const ok = await access(A, PASSWORD);
    expect(ok.outcome).toBe("ok");
    expect(ok.token).toMatch(/^\d{10}\.[A-Za-z0-9_-]{43}$/);
    expect(ok.maxAgeSeconds).toBe(168 * 3600);
    const token = await unlock(A, PASSWORD);
    expect((await resolve(A, token)).academy.slug).toBe(A.host.split(".")[0]);
    expect((await liveData(A, token)).sections.length).toBeGreaterThan(0);
    // The words too, only with the value.
    expect(await code(marketing.siteWords({ host: A.host }))).toBe("not_found");
    expect(
      (await marketing.siteWords({ host: A.host, siteAccess: token })).words.words.en,
    ).toBeTruthy();
    // The forms open for that visitor too, and stay closed without the value.
    expect(
      (await marketing.siteFormsConfig({ host: A.host, kind: "enquiry", siteAccess: token })).on,
    ).toBe(true);
    expect((await marketing.siteFormsConfig({ host: A.host, kind: "enquiry" })).on).toBe(false);
    // A forged or altered value is nothing.
    const [exp, sig] = token.split(".");
    expect(await code(resolve(A, `${Number(exp) + 60}.${sig}`))).toBe("not_found");
    expect(await code(resolve(A, `${exp}.${"A".repeat(43)}`))).toBe("not_found");
    // Another academy's site is not opened by it.
    await setMode(B, { idempotencyKey: idem(), mode: "password", password: PASSWORD });
    expect(await code(resolve(B, token))).toBe("not_found");
    await setMode(B, { idempotencyKey: idem(), mode: "live" });
  });

  it("a new password ends every earlier access value", async () => {
    const before = await unlock(A, PASSWORD);
    await setMode(A, { idempotencyKey: idem(), mode: "password", password: `${PASSWORD}-new` });
    expect(await code(resolve(A, before))).toBe("not_found");
    expect((await access(A, PASSWORD)).outcome).toBe("wrong");
    const now = await unlock(A, `${PASSWORD}-new`);
    expect((await resolve(A, now)).academy.slug).toBe(A.host.split(".")[0]);
  });

  it("switching away keeps the hash and the access key, so switching back needs no new password", async () => {
    const before = await unlock(A, `${PASSWORD}-new`);
    const stored = async () =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute<{ password_hash: string; access_key: string }[]>(
          `SELECT password_hash, access_key FROM site_visibility WHERE tenant_id = ?::uuid`,
          [fromPublicId("tenant", A.tenantId)],
        ),
      );
    const [kept] = await stored();
    await setMode(A, { idempotencyKey: idem(), mode: "live" });
    expect((await access(A, `${PASSWORD}-new`)).outcome).toBe("not_protected");
    const back = await setMode(A, { idempotencyKey: idem(), mode: "password" });
    expect(back.hasPassword).toBe(true);
    expect((await access(A, `${PASSWORD}-new`)).outcome).toBe("ok");
    // Neither was replaced: the same hash and key, so a visitor's earlier value still opens it.
    const [again] = await stored();
    expect(again).toEqual(kept);
    expect((await resolve(A, before)).academy.slug).toBe(A.host.split(".")[0]);
  });

  it("limits wrong passwords per network and site, then refuses even the right one", async () => {
    const L = await world("visl");
    await publish(L);
    await setMode(L, { idempotencyKey: idem(), mode: "password", password: PASSWORD });
    for (let i = 0; i < SITE_ACCESS_IP_SITE.max; i++)
      expect((await access(L, `wrong-${i}-guess`)).outcome).toBe("wrong");
    expect((await access(L, PASSWORD)).outcome).toBe("rate_limited");
    // Another site on the same network is untouched.
    expect((await access(A, `${PASSWORD}-new`)).outcome).toBe("ok");
  });

  it("counts a burst atomically: of many tries at once, only the allowance is checked", async () => {
    const C = await world("vislc");
    await publish(C);
    await setMode(C, { idempotencyKey: idem(), mode: "password", password: PASSWORD });
    const burst = await Promise.all(
      Array.from({ length: SITE_ACCESS_IP_SITE.max + 6 }, (_, i) => access(C, `burst-${i}-guess`)),
    );
    const outcomes = burst.map((r) => r.outcome);
    expect(outcomes.filter((o) => o === "wrong")).toHaveLength(SITE_ACCESS_IP_SITE.max);
    expect(outcomes.filter((o) => o === "rate_limited")).toHaveLength(6);
  });

  it("a right password is no miss: it never brings the wait closer", async () => {
    const R = await world("visr");
    await publish(R);
    await setMode(R, { idempotencyKey: idem(), mode: "password", password: PASSWORD });
    for (let i = 0; i < SITE_ACCESS_IP_SITE.max - 1; i++)
      expect((await access(R, `wrong-${i}-guess`)).outcome).toBe("wrong");
    for (let i = 0; i < 3; i++) expect((await access(R, PASSWORD)).outcome).toBe("ok");
    // One miss is still left in the window: the right tries were refunded.
    expect((await access(R, "one-more-guess")).outcome).toBe("wrong");
    expect((await access(R, PASSWORD)).outcome).toBe("rate_limited");
  });

  /*
   * The cross-site cap, exactly as `siteAccess` takes it (`takeNetworkAttempt(sendLimits,
   * SITE_ACCESS_IP, clientIp())`), driven with explicit addresses: `encore test` calls carry none,
   * so the endpoint skips the address counts (`skipIp`).
   */
  it("caps every try per network across sites: rotating inside one IPv6 /64 buys nothing", async () => {
    const g = () => randomBytes(2).toString("hex");
    const prefix = `2001:db8:${g()}:${g()}`;
    const at = (i: number) => `${prefix}:${g()}:${g()}:${g()}:${(i + 1).toString(16)}`;
    for (let i = 0; i < SITE_ACCESS_IP.max; i++)
      expect((await takeNetworkAttempt(sendLimits, SITE_ACCESS_IP, at(i))).allowed).toBe(true);
    for (let i = SITE_ACCESS_IP.max; i < SITE_ACCESS_IP.max + 3; i++)
      expect((await takeNetworkAttempt(sendLimits, SITE_ACCESS_IP, at(i))).allowed).toBe(false);
    // The next /64 is another visitor.
    const next = `2001:db8:${g()}:${g()}::1`;
    expect((await takeNetworkAttempt(sendLimits, SITE_ACCESS_IP, next)).allowed).toBe(true);
  });

  it("the cross-site cap fails CLOSED when the cache can't count", async () => {
    const down = async (): Promise<number> => {
      throw new Error("cache down");
    };
    const broken: AttemptStore<RateLimitKey> = { increment: down, decrement: down, get: down };
    const t = await takeNetworkAttempt(broken, SITE_ACCESS_IP, "2001:db8:dead:beef::1");
    expect(t.allowed).toBe(false);
    expect(t.retryAfter).toBeGreaterThan(0);
  });
});

describe("the editor's preview grant", () => {
  it("shows the real site in every mode (the preview never reads the visibility)", async () => {
    const G = await world("visg");
    await publish(G);
    const { token } = await marketing.mintSitePreview(
      { origin: "http://localhost:3200" },
      { authData: G.admin },
    );
    const handle = async () => {
      const h = randomBytes(24).toString("base64url");
      await previewViews.set(
        { hash: tokenHash(h) },
        { grant: tokenHash(token), expiresAt: Date.now() + VIEW_HANDLE_TTL_SECONDS * 1000 },
      );
      return h;
    };
    for (const mode of ["coming_soon", "maintenance", "password", "live"] as const) {
      await setMode(G, {
        idempotencyKey: idem(),
        mode,
        ...(mode === "password" ? { password: PASSWORD } : {}),
      });
      const p = await marketing.sitePreview({ host: G.host, token: await handle() });
      expect(p.renderer, mode).toBe("v2");
      expect(await code(resolve(G)), mode).toBe(mode === "live" ? "ok" : "not_found");
    }
  });
});

describe("who may change it, and the audit", () => {
  it("needs site.content.edit", async () => {
    expect(await code(marketing.siteVisibility({ authData: A.coach }))).toBe("permission_denied");
    expect(
      await code(
        marketing.saveSiteVisibility(
          { idempotencyKey: idem(), mode: "live" },
          { authData: A.coach },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("audits the change with enums only: never the password, the contact or the time", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    const until = new Date(Date.now() + 3_600_000).toISOString();
    await setMode(A, {
      idempotencyKey: idem(),
      mode: "password",
      password: "Another-preview-pass",
      contactPhone: "+971 50 999 8888",
      contactEmail: "frontdesk@falcons.example",
    });
    await setMode(A, { idempotencyKey: idem(), mode: "maintenance", maintenanceUntil: until });
    const mine = audits.mock.calls
      .map((c) => c[0])
      .filter((m) => m.action === "site.visibility_changed" && m.tenantId === A.tenantId);
    expect(mine).toHaveLength(2);
    const text = JSON.stringify(mine);
    for (const secret of [
      "Another-preview-pass",
      "+971 50 999 8888",
      "frontdesk@falcons.example",
      until,
      "scrypt",
    ])
      expect(text).not.toContain(secret);
    const ENUMS = new Set([
      "coming_soon",
      "password",
      "live",
      "maintenance",
      "coming_soon (default)",
      "live (default)",
      "set",
      "none",
      "changed",
    ]);
    const values = mine
      .flatMap((m) => m.changes.flatMap((c) => [c.before, c.after]))
      .filter((v) => v !== undefined)
      .map(String);
    expect(values.filter((v) => !ENUMS.has(v))).toEqual([]);
    expect(mine[0]?.changes.map((c) => c.field)).toEqual(["mode", "password", "holdingContact"]);
    expect(mine[1]?.changes).toContainEqual({
      field: "maintenanceEnd",
      after: "set",
      class: "public",
    });
    audits.mockRestore();
    await setMode(A, { idempotencyKey: idem(), mode: "live" });
  });

  it("another academy never reads or changes this one's visibility", async () => {
    await setMode(A, { idempotencyKey: idem(), mode: "coming_soon" });
    const b = await marketing.siteVisibility({ authData: B.owner });
    expect(b.mode).toBe("live");
    await setMode(B, { idempotencyKey: idem(), mode: "maintenance" });
    expect((await holding(A)).mode).toBe("coming_soon");
    await setMode(A, { idempotencyKey: idem(), mode: "live" });
    await setMode(B, { idempotencyKey: idem(), mode: "live" });
  });
});
