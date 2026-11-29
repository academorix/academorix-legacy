import { randomBytes } from "node:crypto";

import type { SiteDocumentV2, SiteSectionV2 } from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, config, iam, identity, marketing, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { rateLimitKey } from "../../../../../../lib/rate-limit";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { operatorAuth } from "../../../../../../platform/config/src/__tests__/test-world";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { sendLimits } from "../../../infra/cache";
import { namedRefs } from "../actions/site-references";
import { DATA_TENANT } from "../actions/site-v2";
import type { Caller } from "../../campaigns/services/shared";
import {
  DOCUMENT_HANDLE_TTL_SECONDS,
  PREVIEW_TTL_SECONDS,
  VIEW_HANDLE_TTL_SECONDS,
  endMemberPreview,
  previewConsoleOrigin,
  previewGrants,
  previewOfMember,
  previewViews,
  tokenHash,
  type PreviewCacheOps,
  type PreviewGrant,
} from "../actions/site-preview";
import { publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * The Website editor's preview (plan sites-builder-2026-11-12 §10, review F8), "Shown on the
 * website" references (§3, F1) and the presence site room's admission (§3): tokens bound to
 * tenant, member and one console origin; every miss the same `not_found` before any draft is
 * read; the member's permission re-checked through iam on every read; the payload walked for
 * ids, staff words and personal data; references only for the reader's own academy.
 */

const SENTINEL = "ZZPREVIEWzz";
const INTERNAL_ID =
  /\b(?:ten|ath|per|usr|fil|gdn|stf|tea|scp|pln|evt|ser|sea|win|grt)_[A-Za-z0-9]{6,}/;
const CONSOLE = "http://localhost:3200";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

interface World extends OpsWorld {
  host: string;
  plan: string;
  /** A member with a REAL admin grant in iam (the preview re-checks grants from iam). */
  admin: AuthData;
  adminGrant: string;
}

/**
 * A member of the academy with a real `role` grant at the root, held in iam, plus any `extra`
 * grants (a role or one permission on a scope node).
 */
async function member(
  w: OpsWorld,
  role: string | null,
  name: string,
  extra: { role?: string; permission?: string; scopeId: string; path: string }[] = [],
) {
  const u = await identity.createUser({
    email: `${testSlug("prv")}@example.test`,
    name,
    password: null,
    givenName: name.split(" ")[0]!,
    familyName: name.split(" ")[1] ?? "Member",
  });
  await identity.addMembership({
    userId: u.userId,
    tenantId: w.tenantId,
    personas: [],
    requireVerified: false,
  });
  const all = [...(role ? [{ role, scopeId: w.rootScopeId, path: w.rootPath }] : []), ...extra];
  const ids: string[] = [];
  for (const x of all)
    ids.push(
      (
        await iam.createGrant(
          {
            idempotencyKey: idem(),
            subjectUserId: u.userId,
            role: x.role ?? null,
            permission: x.permission ?? null,
            scopeId: x.scopeId,
          },
          { authData: w.owner },
        )
      ).id,
    );
  return {
    auth: authAs({
      tenantID: w.tenantId,
      userID: u.userId,
      name,
      grants: all.map((x) =>
        x.role
          ? grant(x.role, x.path)
          : { ...grant("none", x.path), role: null, permission: x.permission! },
      ),
    }),
    grantId: ids[0]!,
  };
}

/** An academy whose staff wrote SENTINEL into the team and plan the site chooses. */
async function world(tag: string): Promise<World> {
  const w = await opsWorld(tag);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  const plan = await commerce.upsertPlan(
    {
      idempotencyKey: idem(),
      name: `Staff rate ${SENTINEL}`,
      cadence: "monthly",
      priceMinor: 52_000,
      currency: "AED",
      description: `For the Haddad family ${SENTINEL}`,
      active: true,
    },
    { authData: w.owner },
  );
  await tenancy.saveTeam(
    {
      teamId: w.u10.id,
      name: `Omar K 1:1 ${SENTINEL}`,
      sportKey: "football",
      ageGroup: `U10 ${SENTINEL}`,
      level: "development",
      capacity: 12,
      status: "active",
      seasonId: null,
      ageRule: { cutoff: "2026-09-01", minAge: 8, maxAge: 10 },
      registrationWindow: null,
      plan: {
        id: plan.id,
        name: `Plan ${SENTINEL}`,
        price: { amountMinor: 52_000, currency: "AED" },
      },
      coaches: [],
    },
    { authData: w.owner },
  );
  const admin = await member(w, "admin", "Ada Admin");
  return {
    ...w,
    host: `${academy!.slug}.sites.academorix.test`,
    plan: plan.id,
    admin: admin.auth,
    adminGrant: admin.grantId,
  };
}

const sections = (w: World, title: string): SiteSectionV2[] => [
  { id: "hero", kind: "hero", title: { en: title }, background: "pattern" },
  {
    id: "progs",
    kind: "programmes",
    showFee: true,
    items: [{ ref: w.u10.id, label: { en: "Mini Falcons" } }],
  } as SiteSectionV2,
  { id: "fees", kind: "fees", items: [{ ref: w.plan, label: { en: "Juniors, monthly" } }] },
  {
    id: "where",
    kind: "branches",
    items: [{ ref: w.branch.id, label: { en: "Our pitch" }, address: { en: "Al Barsha" } }],
  },
  {
    id: "secret",
    kind: "schedule",
    hidden: true,
    items: [{ ref: w.u12.id, label: { en: "Hidden group" } }],
  } as SiteSectionV2,
];

const doc = (w: World, title = "Draft title"): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [{ id: "home", path: "/", title: { en: "Home" }, sections: sections(w, title) }],
  seo: {},
});

async function saveDraft(w: World, title: string): Promise<number> {
  const v = await marketing.siteEditorV2({ authData: w.owner });
  return (
    await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: doc(w, title) },
      { authData: w.owner },
    )
  ).version;
}

const mint = (a: AuthData, origin: string | undefined = CONSOLE, current?: string) =>
  marketing.mintSitePreview({ origin, current }, { authData: a });

/** `GET /sites/preview` exactly as the Worker sends it: `X-Preview-Token` carries what is given. */
const rawPreview = (host: string, token: string | undefined) =>
  marketing.sitePreview({ host, token });

/**
 * The preview through a view handle for `token`: a handle for its grant is seeded directly (the
 * real trade, `mintPreviewView`, has its own tests below), so every case reads as "the token's
 * draft". A value that is not a 43-character token (or no value) goes through untouched.
 */
const preview = async (host: string, token: string | undefined) => {
  if (!token || token.length !== 43) return rawPreview(host, token);
  const handle = randomBytes(24).toString("base64url");
  await previewViews.set(
    { hash: tokenHash(handle) },
    { grant: tokenHash(token), expiresAt: Date.now() + VIEW_HANDLE_TTL_SECONDS * 1000 },
  );
  return rawPreview(host, handle);
};

/** The real trade of a token for a handle. */
const view = (a: AuthData, token: string | undefined) =>
  marketing.mintPreviewView({ token }, { authData: a });

let A: World;
let B: World;

beforeAll(async () => {
  A = await world("pva");
  B = await world("pvb");
  await saveDraft(A, "Draft title");
  await saveDraft(B, "B's draft");
});

describe("preview token: minting (plan §10)", () => {
  it("is refused without site.content.edit, from a wrong origin, and with no origin", async () => {
    expect(await code(mint(A.coach))).toBe("permission_denied");
    for (const origin of [
      "https://evil.example",
      "https://falcons.sites.academorix.test",
      "http://localhost:3200/",
      "http://localhost",
      "null",
    ])
      expect(await code(mint(A.admin, origin)), origin).toBe("permission_denied");
    expect(await code(marketing.mintSitePreview({}, { authData: A.admin }))).toBe(
      "permission_denied",
    );
  });

  it("renewal with the current token extends the same grant; without it a new token; DELETE ends it", async () => {
    const first = await mint(A.admin);
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const again = await mint(A.admin, CONSOLE, first.token);
    expect(again.token).toBe(first.token);
    expect(Date.parse(again.expiresAt)).toBeGreaterThanOrEqual(Date.parse(first.expiresAt));
    expect((await preview(A.host, first.token)).renderer).toBe("v2");
    // No token presented (the server keeps only a hash): a new token, and the old one ends.
    const fresh = await mint(A.admin);
    expect(fresh.token).not.toBe(first.token);
    expect(await code(preview(A.host, first.token))).toBe("not_found");
    // A wrong token presented is no renewal either.
    const wrong = await mint(A.admin, CONSOLE, "w".repeat(43));
    expect(wrong.token).not.toBe(fresh.token);
    // Another console origin is another binding: a new token, and the old one ends.
    const other = await mint(A.admin, "http://localhost:4200", wrong.token);
    expect(other.token).not.toBe(wrong.token);
    expect(other.token).not.toBe(first.token);
    expect(await code(preview(A.host, wrong.token))).toBe("not_found");
    expect((await preview(A.host, other.token)).consoleOrigin).toBe("http://localhost:4200");
    await marketing.endSitePreview({ authData: A.admin });
    expect(await code(preview(A.host, other.token))).toBe("not_found");
  });

  it("is refused with sites.builder off for the academy", async () => {
    const E = await world("pve");
    // A token minted while the flag was on stops working once it is off (re-checked per read).
    await saveDraft(E, "E's draft");
    const { token } = await mint(E.admin);
    expect((await preview(E.host, token)).renderer).toBe("v2");
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId: E.tenantId,
        key: "sites.builder",
        value: false,
        reason: "test",
      },
      { authData: operatorAuth() },
    );
    expect(await code(mint(E.admin))).toBe("failed_precondition");
    expect(await code(preview(E.host, token))).toBe("not_found");
    // References and the presence room answer nothing either.
    expect(await marketing.siteReferences({ kind: "team" }, { authData: E.owner })).toEqual({
      ids: [],
      refs: [],
    });
    expect(await marketing.siteRecordAccess({ id: E.tenantId }, { authData: E.admin })).toEqual({
      readable: false,
    });
  });
});

// Mint, view and read are declared `sensitive: true` in site-preview.ts (Encore traces hold no
// payload or header of them, review H1); the setting is read by Encore at build time and has no
// runtime handle here, so it is held by the declarations themselves (no repo precedent tests it).
describe("preview view handles (review H1)", () => {
  it("a handle works for its 60 s, then stops (and the token never opens the URL route)", async () => {
    const { token } = await mint(A.admin);
    const { handle, expiresAt } = await view(A.admin, token);
    expect(handle).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(Date.parse(expiresAt) - Date.now()).toBeLessThanOrEqual(VIEW_HANDLE_TTL_SECONDS * 1000);
    // One render makes several calls: the same handle answers each time inside its 60 s.
    expect((await rawPreview(A.host, handle)).renderer).toBe("v2");
    expect((await rawPreview(A.host, handle)).renderer).toBe("v2");
    // Several handles may live at once.
    const second = await view(A.admin, token);
    expect(second.handle).not.toBe(handle);
    expect((await rawPreview(A.host, second.handle)).renderer).toBe("v2");
    // After 60 s (its end passed) it answers nothing.
    await previewViews.set(
      { hash: tokenHash(handle) },
      { grant: tokenHash(token), expiresAt: Date.now() - 1 },
    );
    expect(await code(rawPreview(A.host, handle))).toBe("not_found");
  });

  it("a document that is not saved (Start's template) previews through its own handle", async () => {
    const { token } = await mint(A.admin);
    const unsaved = doc(A, "Template words");
    const { handle, expiresAt } = await marketing.mintPreviewDocument(
      { token, document: unsaved },
      { authData: A.admin },
    );
    expect(Date.parse(expiresAt) - Date.now()).toBeLessThanOrEqual(
      DOCUMENT_HANDLE_TTL_SECONDS * 1000,
    );
    const shown = await rawPreview(A.host, handle);
    expect(JSON.stringify(shown.site)).toContain("Template words");
    // The saved draft is untouched.
    const ed = await marketing.siteEditorV2({ authData: A.owner });
    expect(JSON.stringify(ed.draft)).not.toContain("Template words");
    // Checked like a save; refused without a live token of the caller's own; another host: nothing.
    const bad = doc(A);
    bad.header.links.push({ label: { en: "x" }, href: "javascript:alert(1)" });
    expect(
      await code(marketing.mintPreviewDocument({ token, document: bad }, { authData: A.admin })),
    ).toBe("invalid_argument");
    expect(
      await code(
        marketing.mintPreviewDocument({ token, document: unsaved }, { authData: B.admin }),
      ),
    ).toBe("not_found");
    expect(await code(rawPreview(B.host, handle))).toBe("not_found");
  });

  it("a raw token at /sites/preview is not_found: the long-lived token never works through a URL", async () => {
    const { token } = await mint(A.admin);
    expect(await code(rawPreview(A.host, token))).toBe("not_found");
  });

  it("a handle trade needs a live token of the caller's own, with the permission and the flag", async () => {
    const { token } = await mint(A.admin);
    expect(await code(view(A.admin, undefined))).toBe("not_found");
    expect(await code(view(A.admin, "short"))).toBe("not_found");
    expect(await code(view(A.admin, "z".repeat(43)))).toBe("not_found");
    // Another academy's member, and another member of the same academy, can't trade it.
    expect(await code(view(B.admin, token))).toBe("not_found");
    const other = await member(A, "admin", "Omar Other");
    expect(await code(view(other.auth, token))).toBe("not_found");
    // An expired grant, and a member who lost the permission.
    const old = "o".repeat(43);
    await previewGrants.set(
      { hash: tokenHash(old) },
      {
        tenant: A.tenantId,
        user: A.admin.userID,
        consoleOrigin: CONSOLE,
        since: "",
        salt: "salt",
        expiresAt: Date.now() - 1,
      },
    );
    expect(await code(view(A.admin, old))).toBe("not_found");
    await previewGrants.delete({ hash: tokenHash(old) });
    expect(await code(view(A.coach, token))).toBe("not_found");
  });

  it("a handle from another tenant or user gives not_found for this host", async () => {
    const mine = await mint(A.admin);
    const theirs = await mint(B.admin);
    const handleB = (await view(B.admin, theirs.token)).handle;
    // B's handle on A's host (and A's on B's): the host's academy is not the grant's.
    expect(await code(rawPreview(A.host, handleB))).toBe("not_found");
    const handleA = (await view(A.admin, mine.token)).handle;
    expect(await code(rawPreview(B.host, handleA))).toBe("not_found");
    // A handle seeded onto a grant of a member without the permission answers nothing.
    const coach = await member(A, "coach", "Lina Coach");
    const t = "c".repeat(43);
    await previewGrants.set(
      { hash: tokenHash(t) },
      {
        tenant: A.tenantId,
        user: coach.auth.userID,
        consoleOrigin: CONSOLE,
        since: "",
        salt: "salt",
        expiresAt: Date.now() + 60_000,
      },
    );
    expect(await code(preview(A.host, t))).toBe("not_found");
    await previewGrants.delete({ hash: tokenHash(t) });
  });

  it("DELETE ends the grant, so its handles stop resolving", async () => {
    const E = await world("pvh");
    await saveDraft(E, "H's draft");
    const { token } = await mint(E.admin);
    const a = await view(E.admin, token);
    const b = await view(E.admin, token);
    expect((await rawPreview(E.host, a.handle)).renderer).toBe("v2");
    await marketing.endSitePreview({ authData: E.admin });
    expect(await code(rawPreview(E.host, a.handle))).toBe("not_found");
    expect(await code(rawPreview(E.host, b.handle))).toBe("not_found");
    expect(await code(view(E.admin, token))).toBe("not_found");
  });

  it("nothing in the cache holds a plaintext token or handle", async () => {
    const { token } = await mint(A.admin);
    const { handle } = await view(A.admin, token);
    const hold = JSON.stringify([
      await previewGrants.get({ hash: tokenHash(token) }),
      await previewViews.get({ hash: tokenHash(handle) }),
    ]);
    expect(hold).not.toContain(token);
    expect(hold).not.toContain(handle);
    // The grant is keyed by the token's hash; the handle's record names that hash, never the token.
    expect(hold).toContain(tokenHash(token));
    // The member index (read through a renewal) keeps only a hash too: a renewal needs the token.
    const renewed = await mint(A.admin, CONSOLE, token);
    expect(renewed.token).toBe(token);
    const blind = await mint(A.admin);
    expect(blind.token).not.toBe(token);
  });
});

/*
 * ACA-2463: ending a preview is fail-closed. The stored grant (`site_preview_grants`) is the source
 * of truth and DELETE finds it by the member, never through the member-index cache key; a cache
 * error is an error to the caller, never "ok"; and once ended, nothing opens the link again.
 */
describe("DELETE ends the preview fail-closed (ACA-2463)", () => {
  let R: World;
  const memberOf = (w: World) => ({ tenant: w.tenantId, user: w.admin.userID });
  const boom = () => Promise.reject(new Error("cache unavailable"));
  /** The real cache steps, as `endSitePreview` uses them. */
  const real: PreviewCacheOps = {
    readMember: (m) => previewOfMember.get(m),
    deleteGrant: (hash) => previewGrants.delete({ hash }),
    deleteMember: (m) => previewOfMember.delete(m),
  };

  beforeAll(async () => {
    R = await world("pvr");
    await saveDraft(R, "R's draft");
  });

  it("ends the stored grant when the member-index cache key is missing, or names another grant", async () => {
    // Missing: the index key was evicted before DELETE.
    const first = await mint(R.admin);
    const a = await view(R.admin, first.token);
    expect((await rawPreview(R.host, a.handle)).renderer).toBe("v2");
    await previewOfMember.delete(memberOf(R));
    await marketing.endSitePreview({ authData: R.admin });
    expect(await code(rawPreview(R.host, a.handle))).toBe("not_found");
    expect(await code(view(R.admin, first.token))).toBe("not_found");
    // Its cache copy went too: the store named it, the index did not have to.
    expect(await previewGrants.get({ hash: tokenHash(first.token) })).toBeUndefined();

    // Stale: the index names a hash that is not the live grant's.
    const second = await mint(R.admin);
    const b = await view(R.admin, second.token);
    expect((await rawPreview(R.host, b.handle)).renderer).toBe("v2");
    await previewOfMember.set(memberOf(R), { hash: tokenHash("s".repeat(43)) });
    await marketing.endSitePreview({ authData: R.admin });
    expect(await code(rawPreview(R.host, b.handle))).toBe("not_found");
    expect(await code(view(R.admin, second.token))).toBe("not_found");
  });

  it("a cache error makes DELETE fail, never ok, and the link still refuses (the store ended it)", async () => {
    const { token } = await mint(R.admin);
    const h = await view(R.admin, token);
    expect((await rawPreview(R.host, h.handle)).renderer).toBe("v2");
    let tries = 0;
    const down: PreviewCacheOps = {
      readMember: boom,
      deleteGrant: () => {
        tries++;
        return boom();
      },
      deleteMember: boom,
    };
    expect(await code(endMemberPreview(R.admin as Caller, down))).toBe("unavailable");
    expect(tries).toBe(2); // one retry, then the error
    // Nothing was cleared from the cache: the grant's copy is still there ...
    expect(await previewGrants.get({ hash: tokenHash(token) })).toBeTruthy();
    // ... yet the stored grant has ended, so the handle, a new handle and the token all refuse.
    expect(await code(rawPreview(R.host, h.handle))).toBe("not_found");
    expect(await code(preview(R.host, token))).toBe("not_found");
    expect(await code(view(R.admin, token))).toBe("not_found");

    // Only the index delete failing is not ok either.
    const next = await mint(R.admin);
    expect(await code(endMemberPreview(R.admin as Caller, { ...real, deleteMember: boom }))).toBe(
      "unavailable",
    );
    expect(await code(view(R.admin, next.token))).toBe("not_found");

    // A step that fails once and then works is retried, and DELETE answers ok.
    const third = await mint(R.admin);
    let failed = false;
    const flaky: PreviewCacheOps = {
      ...real,
      deleteGrant: (hash) => {
        if (!failed) {
          failed = true;
          return boom();
        }
        return real.deleteGrant(hash);
      },
    };
    await endMemberPreview(R.admin as Caller, flaky);
    expect(failed).toBe(true);
    expect(await previewGrants.get({ hash: tokenHash(third.token) })).toBeUndefined();
    expect(await code(view(R.admin, third.token))).toBe("not_found");

    // Through the API, with the cache working again, DELETE is ok.
    expect(await code(marketing.endSitePreview({ authData: R.admin }))).toBe("ok");
  });

  it("after DELETE the preview link is refused, even if a cached copy of the grant comes back", async () => {
    const { token } = await mint(R.admin);
    const h = await view(R.admin, token);
    expect((await rawPreview(R.host, h.handle)).renderer).toBe("v2");
    await marketing.endSitePreview({ authData: R.admin });
    expect(await code(rawPreview(R.host, h.handle))).toBe("not_found");
    expect(await code(preview(R.host, token))).toBe("not_found");
    expect(await code(view(R.admin, token))).toBe("not_found");
    // A cached copy put back (a stale replica, a race with DELETE) opens nothing: the store decides.
    await previewGrants.set(
      { hash: tokenHash(token) },
      {
        tenant: R.tenantId,
        user: R.admin.userID,
        consoleOrigin: CONSOLE,
        since: "",
        salt: "salt",
        expiresAt: Date.now() + 60_000,
      },
    );
    await previewOfMember.set(memberOf(R), { hash: tokenHash(token) });
    expect(await code(preview(R.host, token))).toBe("not_found");
    expect(await code(view(R.admin, token))).toBe("not_found");
    // A renewal presenting the ended token never brings the grant back: a new token instead.
    const again = await mint(R.admin, CONSOLE, token);
    expect(again.token).not.toBe(token);
    expect(await code(view(R.admin, token))).toBe("not_found");
    // DELETE with nothing open is ok, every time.
    await marketing.endSitePreview({ authData: R.admin });
    expect(await code(marketing.endSitePreview({ authData: R.admin }))).toBe("ok");
  });
});

describe("GET /sites/data: the per-academy limiter counts only cache misses (review L7)", () => {
  it("a cached answer costs no budget; a miss costs one", async () => {
    const L = await world("pvl");
    const version = await saveDraft(L, "Limited");
    await publishSiteV2({ idempotencyKey: idem(), version }, { authData: L.owner });
    const used = async () =>
      (await sendLimits.get(rateLimitKey(DATA_TENANT, L.tenantId)).catch(() => 0)) ?? 0;
    const before = await used();
    await marketing.siteData({ host: L.host }); // a miss: composed, counted once
    const afterMiss = await used();
    expect(afterMiss).toBe(before + 1);
    for (let i = 0; i < 5; i++) await marketing.siteData({ host: L.host }); // cached
    expect(await used()).toBe(afterMiss);
  });
});

describe("GET /sites/preview: the same not_found for every miss", () => {
  it("no token, a malformed or unknown token", async () => {
    expect(await code(preview(A.host, undefined))).toBe("not_found");
    expect(await code(preview(A.host, "short"))).toBe("not_found");
    expect(await code(preview(A.host, "a".repeat(43)))).toBe("not_found");
  });

  it("another academy's host never shows the token's draft, or its own", async () => {
    const { token } = await mint(A.admin);
    expect(await code(preview(B.host, token))).toBe("not_found");
    expect(await code(preview("nobody.sites.academorix.test", token))).toBe("not_found");
  });

  it("an expired grant, and a grant for a member without the permission", async () => {
    const token = "e".repeat(43);
    const base: PreviewGrant = {
      tenant: A.tenantId,
      user: A.admin.userID,
      consoleOrigin: CONSOLE,
      since: "",
      salt: "salt",
      expiresAt: Date.now() - 1,
    };
    await previewGrants.set({ hash: tokenHash(token) }, base);
    expect(await code(preview(A.host, token))).toBe("not_found");
    const coach = await member(A, "coach", "Lina Coach");
    await previewGrants.set(
      { hash: tokenHash(token) },
      { ...base, user: coach.auth.userID, expiresAt: Date.now() + 60_000 },
    );
    expect(await code(preview(A.host, token))).toBe("not_found");
    await previewGrants.delete({ hash: tokenHash(token) });
  });

  it("a removed permission ends the token at the next read (iam re-check)", async () => {
    const C = await world("pvc");
    await saveDraft(C, "C's draft");
    const { token } = await mint(C.admin);
    expect((await preview(C.host, token)).renderer).toBe("v2");
    await iam.revokeGrant({ id: C.adminGrant }, { authData: C.owner });
    expect(await code(preview(C.host, token))).toBe("not_found");
    expect(await marketing.siteRecordAccess({ id: C.tenantId }, { authData: C.admin })).toEqual({
      readable: false,
    });
  });

  it("carries the draft's words, trial terms and policies: what is not published yet shows", async () => {
    const X = await world("pvw");
    await saveDraft(X, "Words");
    const MAIN = "content.bookTrial";
    await marketing.saveSiteWord(
      { idempotencyKey: idem(), key: MAIN, locale: "en", text: "Book a place" },
      { authData: X.owner },
    );
    await marketing.saveSiteTerms(
      { idempotencyKey: idem(), trial: { kind: "free" }, vatNote: null },
      { authData: X.owner },
    );
    await marketing.startSitePolicy(
      { idempotencyKey: idem(), kind: "privacy" },
      { authData: X.owner },
    );
    const { token } = await mint(X.admin);
    const p = await preview(X.host, token);
    expect(p.live.words?.words.en[MAIN]).toBe("Book a place");
    expect(p.live.terms?.trial).toEqual({ kind: "free" });
    // Never published, yet the draft policy is what the preview draws.
    expect(p.live.policies?.privacy?.sections.length).toBeGreaterThan(0);
    // The public live data of the same academy has no words: it is not published.
    expect(await code(marketing.siteData({ host: X.host }))).toBe("not_found");
    // Taking the draft away shows the platform's words and no policy again.
    await marketing.discardSitePolicyDraft(
      { idempotencyKey: idem(), kind: "privacy" },
      { authData: X.owner },
    );
    await marketing.saveSiteWord(
      { idempotencyKey: idem(), key: MAIN, locale: "en", text: null },
      { authData: X.owner },
    );
    const after = await preview(X.host, token);
    expect(after.live.words?.words.en[MAIN]).not.toBe("Book a place");
    expect(after.live.policies?.privacy).toBeUndefined();
  });

  it("publishing ends the token; a new one shows the next draft", async () => {
    const D = await world("pvd");
    const version = await saveDraft(D, "First");
    const { token } = await mint(D.admin);
    expect((await preview(D.host, token)).site.pages[0]!.sections[0]).toMatchObject({
      title: { en: "First" },
    });
    await publishSiteV2({ idempotencyKey: idem(), version }, { authData: D.owner });
    expect(await code(preview(D.host, token))).toBe("not_found");
    await saveDraft(D, "Second");
    const next = await mint(D.admin);
    expect(next.token).not.toBe(token);
    expect((await preview(D.host, next.token)).site.pages[0]!.sections[0]).toMatchObject({
      title: { en: "Second" },
    });
  });
});

describe("GET /sites/preview: the payload (F1, F6)", () => {
  it("is the draft's public view with live data, and carries no id, staff words or person", async () => {
    const { token } = await mint(A.admin);
    const p = await preview(A.host, token);
    expect(p.renderer).toBe("v2");
    expect(p.consoleOrigin).toBe(CONSOLE);
    expect(p.publishedAt).toBeNull();
    expect(p.moved).toBe(false);
    expect(p.site.pages[0]!.sections[0]).toMatchObject({ title: { en: "Draft title" } });
    // The hidden section and its data stay behind.
    expect(p.site.pages[0]!.sections.map((s) => s.id)).not.toContain("secret");
    expect(p.live.sections.map((s) => s.sectionId).sort()).toEqual(["fees", "progs", "where"]);
    const by = (id: string) => p.live.sections.find((s) => s.sectionId === id)!;
    expect(by("progs").items[0]).toMatchObject({
      label: { en: "Mini Falcons" },
      fee: { amountMinor: 52_000, currency: "AED", cadence: "monthly" },
    });

    // Walk every string: nothing written by staff, no person, no internal id, no contact.
    const strings: string[] = [];
    const keys: { k: string; path: string }[] = [];
    const walk = (v: unknown, path: string) => {
      if (typeof v === "string") strings.push(`${path}=${v}`);
      else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
      else if (v && typeof v === "object")
        for (const [k, x] of Object.entries(v)) {
          keys.push({ k, path });
          walk(x, `${path}.${k}`);
        }
    };
    walk(p, "$");
    for (const { k, path } of keys)
      expect(k, path).not.toMatch(/^(ref|refs|userId|tenantId|personId|email|phone)$/);
    for (const s of strings) {
      for (const banned of [SENTINEL, "Haddad", "Omar", "Staff rate", "Downtown", "Hidden group"])
        expect(s, banned).not.toContain(banned);
      expect(s).not.toMatch(INTERNAL_ID);
    }
    // The platform's words ride along and hold the form placeholders ("name@example.com", "+971").
    expect(strings.filter((s) => !s.startsWith("$.live.words.") && /@|\+\d{6,}/.test(s))).toEqual(
      [],
    );
  });

  it("shows only the choices the token's member may make (F6)", async () => {
    // A website editor who coaches U12 only and doesn't price plans: U10, the branch and every
    // fee are outside what they could choose, so the preview shows those sections empty.
    const u12Scope = toPublicId("scope", fromPublicId("team", A.u12.id));
    const editor = await member(A, null, "Wafa Web", [
      { permission: "site.content.edit", scopeId: A.rootScopeId, path: A.rootPath },
      { role: "coach", scopeId: u12Scope, path: A.u12.path },
    ]);
    const { token } = await mint(editor.auth);
    const p = await preview(A.host, token);
    const by = (id: string) => p.live.sections.find((s) => s.sectionId === id)!;
    expect(by("progs").items).toEqual([]);
    expect(by("fees").items).toEqual([]);
    expect(by("where").items).toEqual([]);
    // The page itself is the same draft.
    expect(p.site.pages[0]!.sections[0]).toMatchObject({ title: { en: "Draft title" } });
    await marketing.endSitePreview({ authData: editor.auth });
  });
});

describe("programme cards: the fee is the plan's current price", () => {
  it("a repriced plan shows its new price on the card before the team snapshot updates", async () => {
    const G = await world("pvg");
    await saveDraft(G, "Fee draft");
    await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        id: G.plan,
        name: `Staff rate ${SENTINEL}`,
        cadence: "monthly",
        priceMinor: 61_000,
        currency: "AED",
        description: `For the Haddad family ${SENTINEL}`,
        active: true,
      },
      { authData: G.owner },
    );
    const { token } = await mint(G.admin);
    const p = await preview(G.host, token);
    const by = (id: string) => p.live.sections.find((s) => s.sectionId === id)!;
    // The team's own snapshot still says 52 000; the card and the fees section say 61 000.
    expect(by("fees").items[0]).toMatchObject({ fee: { amountMinor: 61_000 } });
    expect(by("progs").items[0]).toMatchObject({
      fee: { amountMinor: 61_000, currency: "AED", cadence: "monthly" },
    });
  });
});

describe("GET /sites/preview: the staged brand (plan §7.2)", () => {
  const baseTheme = (primary: string) => ({
    logo: { light: null, dark: null },
    favicon: null,
    primary,
    accent: null,
    radius: "lg",
    fontId: "geist",
    defaultMode: "system",
    allowUserMode: true,
  });

  it("the preview shows the staged primary; the public resolve keeps the live one; a member who couldn't publish it sees the live brand", async () => {
    const E = await world("pve");
    // Publish first (it ends tokens), then live brand = baseline; stage a brand after.
    const version = await saveDraft(E, "Brand draft");
    await publishSiteV2({ idempotencyKey: idem(), version }, { authData: E.owner });
    await saveDraft(E, "Brand draft 2");
    const live = await marketing.resolveSite({ host: E.host, accept: "v2" });
    const { baseVersion } = await tenancy.themeDraft({ authData: E.owner });
    const staged = await tenancy.stageThemeDraft(
      { idempotencyKey: idem(), theme: baseTheme("#0F766E"), baseVersion },
      { authData: E.owner },
    );

    // An admin (may publish a brand) previews the staged one.
    // The preview re-checks the member's real grants in iam: a real admin, not the synthetic owner.
    const { token } = await mint(E.admin);
    const p = await preview(E.host, token);
    expect(p.academy.theme?.primary).toBe(staged.draft?.primary);
    expect(p.academy.theme?.primary).not.toBe(live.academy.theme?.primary);
    expect(p.academy.brandColor).not.toBe(live.academy.brandColor);
    expect(p.academy.theme?.radius).toBe("lg");

    // The public reads never show it.
    const after = await marketing.resolveSite({ host: E.host, accept: "v2" });
    expect(after.academy.theme?.primary).toBe(live.academy.theme?.primary);
    expect(after.academy.brandColor).toBe(live.academy.brandColor);

    // A website editor without the brand permission previews the live brand.
    const editor = await member(E, null, "Wafa Web", [
      { permission: "site.content.edit", scopeId: E.rootScopeId, path: E.rootPath },
    ]);
    const mine = await mint(editor.auth);
    const q = await preview(E.host, mine.token);
    expect(q.academy.theme?.primary).toBe(live.academy.theme?.primary);
    expect(q.academy.brandColor).toBe(live.academy.brandColor);
    await marketing.endSitePreview({ authData: editor.auth });
  });

  it("a staged logo that is not public yet never reaches the preview", async () => {
    const F = await world("pvf");
    await saveDraft(F, "Logo draft");
    const { baseVersion } = await tenancy.themeDraft({ authData: F.owner });
    // A foreign ref the public brand-asset read refuses cannot be staged as a logo (the stage
    // checks it); an https logo is public and is shown.
    await tenancy.stageThemeDraft(
      {
        idempotencyKey: idem(),
        theme: {
          ...baseTheme("#1D4ED8"),
          logo: { light: "https://assets.example.test/logo.png", dark: null },
        },
        baseVersion,
      },
      { authData: F.owner },
    );
    const { token } = await mint(F.admin);
    const p = await preview(F.host, token);
    expect(p.academy.logoUrl).toBe("https://assets.example.test/logo.png");
    expect(JSON.stringify(p)).not.toMatch(/fil_/);
  });
});

describe("GET /marketing/site/references (F1)", () => {
  let R: World;
  beforeAll(async () => {
    R = await world("pvr");
    const version = await saveDraft(R, "Live");
    await publishSiteV2({ idempotencyKey: idem(), version }, { authData: R.owner });
  });

  it("names the records the published site shows, to members who may read them", async () => {
    const ids = async (kind: string, a: AuthData) =>
      (await marketing.siteReferences({ kind }, { authData: a })).ids;
    expect(await ids("team", R.owner)).toEqual([R.u10.id]);
    // The chip's words: the label the site gives the team and the visible pages showing it.
    const team = await marketing.siteReferences({ kind: "team" }, { authData: R.owner });
    expect(team.refs).toHaveLength(1);
    expect(team.refs[0]).toMatchObject({ id: R.u10.id });
    expect(team.refs[0]!.pages.length).toBeGreaterThan(0);
    expect(team.refs[0]!.pages[0]).toMatchObject({ path: expect.stringMatching(/^\//) });
    expect(await ids("branch", R.owner)).toEqual([R.branch.id]);
    // The fees section's plan, and the programme's own plan (the same one here).
    expect(await ids("plan", R.owner)).toEqual([R.plan]);
    expect(await ids("trial", R.owner)).toEqual([]);
    // The hidden schedule section's team is not on the site.
    expect(await ids("team", R.owner)).not.toContain(R.u12.id);
    // A coach of U12 only can't read U10: no chip, no id.
    const u12Coach = authAs({
      tenantID: R.tenantId,
      grants: [grant("coach", R.u12.path)],
      name: "Uma Coach",
    });
    expect(await ids("team", u12Coach)).toEqual([]);
    expect(await code(marketing.siteReferences({ kind: "athlete" }, { authData: R.owner }))).toBe(
      "invalid_argument",
    );
  });

  it("isolation: another academy's members never get these ids", async () => {
    for (const kind of ["team", "plan", "trial", "branch"]) {
      const { ids } = await marketing.siteReferences({ kind }, { authData: B.owner });
      expect(ids).not.toContain(R.u10.id);
      expect(ids).not.toContain(R.plan);
      expect(ids).not.toContain(R.branch.id);
    }
  });

  it("namedRefs: v2 only, visible sections only, by kind prefix", () => {
    const d = doc(R);
    expect(namedRefs(d, "team")).toEqual([R.u10.id]);
    expect(namedRefs(d, "plan")).toEqual([R.plan]);
    expect(namedRefs(null, "team")).toEqual([]);
    expect(
      namedRefs(
        {
          defaultLocale: "en",
          menus: { header: [], footer: [] },
          pages: [{ path: "/", title: { en: "x" }, sections: [] }],
          seo: {},
        },
        "team",
      ),
    ).toEqual([]);
  });
});

describe("presence: the site room's admission (plan §3)", () => {
  it("admits an editor of the caller's own academy only", async () => {
    expect(await marketing.siteRecordAccess({ id: A.tenantId }, { authData: A.admin })).toEqual({
      readable: true,
    });
    expect(await marketing.siteRecordAccess({ id: B.tenantId }, { authData: A.admin })).toEqual({
      readable: false,
    });
    expect(await marketing.siteRecordAccess({ id: A.tenantId }, { authData: A.coach })).toEqual({
      readable: false,
    });
  });
});

describe("pure: the console origin a preview is bound to", () => {
  const prod = {
    name: "production" as const,
    consoleUrl: "https://console.academorix.com",
    sessionCookieDomain: "academorix.com",
  };
  const staging = {
    name: "staging" as const,
    consoleUrl: "https://staging.console.academorix.com",
    sessionCookieDomain: "",
  };
  const local = {
    name: "local" as const,
    consoleUrl: "http://localhost:3200",
    sessionCookieDomain: "",
  };

  it("production: console. and the caller's own workspace host only", () => {
    for (const o of ["https://console.academorix.com", "https://falcons.academorix.com"])
      expect(previewConsoleOrigin(o, prod, "falcons"), o).toBe(o);
    for (const o of [
      // app. is retired (owner 25 Nov): it only 301s to console., so it frames nothing.
      "https://app.academorix.com",
      "https://eagles.academorix.com",
      "https://falcons.sites.academorix.com",
      "https://academorix.com",
      "https://console.academorix.com/",
      "https://CONSOLE.academorix.com",
      "https://console.academorix.com:443",
      "http://console.academorix.com",
      "http://localhost:3200",
      "https://console.academorix.com.evil.example",
      "null",
      "",
    ])
      expect(previewConsoleOrigin(o, prod, "falcons"), o).toBeNull();
    expect(previewConsoleOrigin(undefined, prod, "falcons")).toBeNull();
    expect(previewConsoleOrigin("https://-x.academorix.com", prod, "-x")).toBeNull();
  });

  it("staging: the staging console host only; local: localhost ports", () => {
    expect(previewConsoleOrigin(staging.consoleUrl, staging, "falcons")).toBe(staging.consoleUrl);
    expect(
      previewConsoleOrigin("https://falcons.staging.console.academorix.com", staging, "falcons"),
    ).toBeNull();
    expect(previewConsoleOrigin("https://falcons.academorix.com", staging, "falcons")).toBeNull();
    expect(previewConsoleOrigin("http://localhost:5173", local, null)).toBe(
      "http://localhost:5173",
    );
    expect(previewConsoleOrigin("http://127.0.0.1:3200", local, null)).toBeNull();
    expect(previewConsoleOrigin("https://localhost:3200", local, null)).toBeNull();
  });

  it("token hashes: stable, never the token", () => {
    expect(tokenHash("abc")).toBe(tokenHash("abc"));
    expect(tokenHash("abc")).not.toContain("abc");
    expect(PREVIEW_TTL_SECONDS).toBe(600);
  });
});
