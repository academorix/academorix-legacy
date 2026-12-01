import {
  Y,
  fromBase64,
  readSite,
  siteDocFrom,
  toBase64,
  writeSite,
} from "@academorix/collaboration";
import { fromPublicId, withTenant } from "@academorix/db";
import type { SiteDocumentV2, SiteQuoteItem } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { config, iam, identity, marketing, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { operatorAuth } from "../../../../../../platform/config/src/__tests__/test-world";
import { opsWorld, type OpsWorld } from "../../../../../scheduling/src/__tests__/test-world";
import { getOrm } from "../../../database/orm";
import { withoutGuardianWords } from "../actions/site-asks.action";
import { ERASED_QUOTE, onAccountErasedSiteAsks } from "../listeners/site-asks-erasure.listener";
import { COMPACT_MIN_BYTES, liveState } from "../actions/site-live.action";
import { scrubSiteDoc } from "../actions/site-live-scrub";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The website's shared live draft, marketing's side (plan sites-builder-2026-11-12 §18): who is
 * admitted (own academy, `site.content.edit` re-read from iam, `sites.builder` + `sites.coedit`),
 * the snapshot (merged, never replaced; written only when it passes the checks of a v2 save, under
 * an optimistic version), a draft saved elsewhere folded in, compaction, and tenant isolation.
 */

const SENTINEL = "ZZLIVEDRAFTzz";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

interface World extends OpsWorld {
  /** A member with a real admin grant in iam (admission re-reads grants from iam). */
  admin: AuthData;
  admin2: AuthData;
}

async function member(w: OpsWorld, name: string): Promise<AuthData> {
  const u = await identity.createUser({
    email: `${testSlug("sld")}@example.test`,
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
    name,
    grants: [grant("admin", w.rootPath)],
  });
}

const flag = (tenantId: string, key: string, value: boolean) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operatorAuth() },
  );

async function world(tag: string, coedit = true): Promise<World> {
  const w = await opsWorld(tag);
  const admin = await member(w, "Sara Admin");
  const admin2 = await member(w, "Nour Admin");
  await flag(w.tenantId, "sites.builder", true);
  // sites.coedit is on by default from day 1 (owner, 15 Nov): "off" is an explicit override.
  await flag(w.tenantId, "sites.coedit", coedit);
  return { ...w, admin, admin2 };
}

/** A member's copy of the shared document, as site-sync would hold it. */
async function open(a: AuthData) {
  const r = await marketing.siteLiveDocument({ compact: false }, { authData: a });
  const doc = new Y.Doc();
  Y.applyUpdate(doc, fromBase64(r.state));
  return { doc, version: r.version, readOnly: r.readOnly };
}

/** Edit the copy; the update holds only this edit (what the hub would merge). */
function edit(doc: Y.Doc, f: (d: SiteDocumentV2) => SiteDocumentV2): string {
  const sv = Y.encodeStateVector(doc);
  const now = readSite<SiteDocumentV2>(doc);
  writeSite(doc, now, f(structuredClone(now)), "local");
  return toBase64(Y.encodeStateAsUpdate(doc, sv));
}

const homeSections = (d: SiteDocumentV2) => d.pages.find((p) => p.path === "/")?.sections ?? [];

const addText = (id: string, words: string) => (d: SiteDocumentV2) => ({
  ...d,
  pages: d.pages.map((p, i) =>
    i === 0
      ? { ...p, sections: [...p.sections, { id, kind: "text" as const, body: { en: words } }] }
      : p,
  ),
});

const draftOf = async (a: AuthData) => (await marketing.siteEditorV2({ authData: a })).draft;

let A: World;
let B: World;

beforeAll(async () => {
  A = await world("sla");
  B = await world("slb");
});

describe("admission (§18.3)", () => {
  it("lets in a member with site.content.edit while both flags are on", async () => {
    expect(await marketing.siteLiveAccess({ authData: A.admin })).toEqual({
      readable: true,
      readOnly: false,
    });
    const { version } = await open(A.admin);
    expect(version).toBeGreaterThanOrEqual(1);
  });

  it("refuses a member without site.content.edit, with the same not_found", async () => {
    expect(await marketing.siteLiveAccess({ authData: A.coach })).toEqual({
      readable: false,
      readOnly: false,
    });
    expect(await code(marketing.siteLiveDocument({ compact: false }, { authData: A.coach }))).toBe(
      "not_found",
    );
    expect(
      await code(marketing.saveSiteLiveDocument({ update: "AAA=" }, { authData: A.coach })),
    ).toBe("not_found");
  });

  it("flag off: refused, and the 3a save behaves as before", async () => {
    const E = await world("sle", false);
    expect(await marketing.siteLiveAccess({ authData: E.admin })).toEqual({
      readable: false,
      readOnly: false,
    });
    expect(await code(marketing.siteLiveDocument({ compact: false }, { authData: E.admin }))).toBe(
      "not_found",
    );
    expect(
      await code(marketing.saveSiteLiveDocument({ update: "AAA=" }, { authData: E.admin })),
    ).toBe("not_found");
    // The Website editor's own autosave is untouched by the new flag.
    const v = await marketing.siteEditorV2({ authData: E.admin });
    const saved = await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: addText("t1", "Hello")(v.draft) },
      { authData: E.admin },
    );
    expect(saved.version).toBe(v.version + 1);
    // sites.builder off closes it too, even with sites.coedit on.
    await flag(E.tenantId, "sites.coedit", true);
    expect(await marketing.siteLiveAccess({ authData: E.admin })).toEqual({
      readable: true,
      readOnly: false,
    });
    await flag(E.tenantId, "sites.builder", false);
    expect(await marketing.siteLiveAccess({ authData: E.admin })).toEqual({
      readable: false,
      readOnly: false,
    });
  });

  it("a removed grant drops the member at the next re-admission", async () => {
    const C = await world("slc");
    const u = await identity.createUser({
      email: `${testSlug("sld")}@example.test`,
      name: "Omar Admin",
      password: null,
      givenName: "Omar",
      familyName: "Admin",
    });
    await identity.addMembership({
      userId: u.userId,
      tenantId: C.tenantId,
      personas: [],
      requireVerified: false,
    });
    const g = await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: u.userId,
        role: "admin",
        permission: null,
        scopeId: C.rootScopeId,
      },
      { authData: C.owner },
    );
    // The connection's AuthData still says admin; iam no longer does.
    const stale = authAs({
      tenantID: C.tenantId,
      userID: u.userId,
      name: "Omar Admin",
      grants: [grant("admin", C.rootPath)],
    });
    expect(await marketing.siteLiveAccess({ authData: stale })).toEqual({
      readable: true,
      readOnly: false,
    });
    await iam.revokeGrant({ id: g.id }, { authData: C.owner });
    expect(await marketing.siteLiveAccess({ authData: stale })).toEqual({
      readable: false,
      readOnly: false,
    });
  });
});

describe("the snapshot (§18.4)", () => {
  it("two members' edits converge into the stored draft, under a new version", async () => {
    const one = await open(A.admin);
    const two = await open(A.admin2);
    const u1 = edit(one.doc, addText("live-a1", `From Sara ${SENTINEL}`));
    const u2 = edit(two.doc, addText("live-b1", "From Nour"));
    const r1 = await marketing.saveSiteLiveDocument({ update: u1 }, { authData: A.admin });
    expect(r1).toMatchObject({
      saved: true,
      current: true,
      problem: null,
      version: one.version + 1,
    });
    const r2 = await marketing.saveSiteLiveDocument({ update: u2 }, { authData: A.admin2 });
    expect(r2).toMatchObject({ saved: true, problem: null, version: one.version + 2 });
    // The second member's copy lacked the first one's edit: it comes back to be applied.
    Y.applyUpdate(two.doc, fromBase64(r2.lack));
    const ids = homeSections(await draftOf(A.admin)).map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["live-a1", "live-b1"]));
    expect(homeSections(readSite<SiteDocumentV2>(two.doc)).map((s) => s.id)).toEqual(
      expect.arrayContaining(["live-a1", "live-b1"]),
    );
    // The editor's GET reads the snapshot like any save.
    expect((await marketing.siteEditorV2({ authData: A.admin })).version).toBe(r2.version);
  });

  it("an unchanged projection writes nothing", async () => {
    const one = await open(A.admin);
    const r = await marketing.saveSiteLiveDocument(
      { update: toBase64(Y.encodeStateAsUpdate(one.doc)) },
      { authData: A.admin },
    );
    expect(r).toMatchObject({ saved: false, current: true, problem: null, version: one.version });
  });

  it("an unsafe projection is refused: the draft stays, the state is kept", async () => {
    const one = await open(A.admin);
    const before = await draftOf(A.admin);
    const bad = edit(one.doc, (d) => ({
      ...d,
      header: { ...d.header, button: { label: { en: "Go" }, href: "javascript:alert(1)" } },
    }));
    const r = await marketing.saveSiteLiveDocument({ update: bad }, { authData: A.admin });
    expect(r.saved).toBe(false);
    expect(r.problem?.code).toBe("invalid_argument");
    expect(r.version).toBe(one.version);
    expect(await draftOf(A.admin)).toEqual(before);
    // Kept, not lost: the next open still has it, and fixing it saves.
    const again = await open(A.admin);
    expect(readSite<SiteDocumentV2>(again.doc).header.button?.href).toBe("javascript:alert(1)");
    const fix = edit(again.doc, (d) => ({
      ...d,
      header: { ...d.header, button: { label: { en: "Go" }, href: "/" } },
    }));
    const ok = await marketing.saveSiteLiveDocument({ update: fix }, { authData: A.admin });
    expect(ok).toMatchObject({ saved: true, problem: null });
  });

  it("a projection over 256 KB is refused with the size problem", async () => {
    const one = await open(A.admin);
    const big = edit(one.doc, addText("huge", "x".repeat(270 * 1024)));
    const r = await marketing.saveSiteLiveDocument({ update: big }, { authData: A.admin });
    expect(r.saved).toBe(false);
    expect(r.problem).toEqual({
      code: "invalid_argument",
      message: "document: larger than 256 KB",
    });
    const fix = edit(one.doc, (d) => ({
      ...d,
      pages: d.pages.map((p) => ({ ...p, sections: p.sections.filter((s) => s.id !== "huge") })),
    }));
    expect(
      (await marketing.saveSiteLiveDocument({ update: fix }, { authData: A.admin })).problem,
    ).toBeNull();
  });

  it("the size cap is measured on the kept state, not on the unmerged updates (a large swap saves)", async () => {
    const one = await open(A.admin);
    // A refused 300 KB section is kept in the state; replacing its text with another 300 KB one
    // makes the unmerged updates ~600 KB while the state itself stays ~300 KB.
    const first = edit(one.doc, addText("swap", "a".repeat(300 * 1024)));
    const r1 = await marketing.saveSiteLiveDocument({ update: first }, { authData: A.admin });
    expect(r1.problem?.message).toBe("document: larger than 256 KB");
    const swap = edit(one.doc, (d) => ({
      ...d,
      pages: d.pages.map((p) => ({
        ...p,
        sections: p.sections.map((s) =>
          s.id === "swap" ? { ...s, body: { en: "b".repeat(300 * 1024) } } : s,
        ),
      })),
    }));
    const r2 = await marketing.saveSiteLiveDocument({ update: swap }, { authData: A.admin });
    expect(r2.problem?.message).toBe("document: larger than 256 KB");
    const drop = edit(one.doc, (d) => ({
      ...d,
      pages: d.pages.map((p) => ({ ...p, sections: p.sections.filter((s) => s.id !== "swap") })),
    }));
    expect(
      (await marketing.saveSiteLiveDocument({ update: drop }, { authData: A.admin })).problem,
    ).toBeNull();
  });

  it("nothing is handed back when the stored state lacks nothing the sender has", async () => {
    // As the hub sends it: the hub's whole merged copy (site-sync fanout.ts), not one edit.
    const one = await open(A.admin);
    edit(one.doc, addText("quiet", "Quiet edit"));
    const r = await marketing.saveSiteLiveDocument(
      { update: toBase64(Y.encodeStateAsUpdate(one.doc)) },
      { authData: A.admin },
    );
    expect(r.problem).toBeNull();
    // The sender already holds everything stored: nothing new goes back.
    expect(fromBase64(r.lack).length).toBeLessThanOrEqual(2);
    edit(one.doc, (d) => ({
      ...d,
      pages: d.pages.map((p) => ({ ...p, sections: p.sections.filter((s) => s.id !== "quiet") })),
    }));
    const r2 = await marketing.saveSiteLiveDocument(
      { update: toBase64(Y.encodeStateAsUpdate(one.doc)) },
      { authData: A.admin },
    );
    expect(fromBase64(r2.lack).length).toBeLessThanOrEqual(2);
  });

  it("a read-only academy cannot write the draft through co-editing, and the status is read fresh", async () => {
    // The status comes from tenancy's plan record now, not from the stream's AuthData: the
    // academy turns read-only while the member's session (the same AuthData) stays open.
    const C = await world("slro");
    await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: C.owner });
    const one = await open(C.admin);
    expect(one.readOnly).toBe(false);
    const before = await draftOf(C.admin);
    // Writable: the snapshot saves.
    const ok = await marketing.saveSiteLiveDocument(
      { update: edit(one.doc, addText("rw-1", "Writable")) },
      { authData: C.admin },
    );
    expect(ok.saved).toBe(true);

    await tenancy.devExpireTrial({ authData: C.owner });
    expect(await marketing.siteLiveAccess({ authData: C.admin })).toEqual({
      readable: true,
      readOnly: true,
    });
    const afterOk = await draftOf(C.admin);
    expect(afterOk).not.toEqual(before);
    const r = await marketing.saveSiteLiveDocument(
      { update: edit(one.doc, addText("ro-1", "Read only")) },
      { authData: C.admin },
    );
    expect(r).toMatchObject({ saved: false, current: false });
    expect(r.problem?.code).toBe("failed_precondition");
    expect(await draftOf(C.admin)).toEqual(afterOk);
    // Not kept either: a later open does not carry the edit, and says read-only.
    const again = await open(C.admin);
    expect(again.readOnly).toBe(true);
    expect(JSON.stringify(readSite(again.doc))).not.toContain("ro-1");

    // A plan chosen: writes resume without the member reconnecting.
    await tenancy.choosePlan({ idempotencyKey: idem(), plan: "pro" }, { authData: C.owner });
    expect(await marketing.siteLiveAccess({ authData: C.admin })).toEqual({
      readable: true,
      readOnly: false,
    });
    // As the hub sends it, the whole copy: this one holds the refused "ro-1" edit, which the next
    // edit builds on, so a lone edit would wait on a change the server never kept.
    edit(one.doc, addText("rw-2", "Writable again"));
    const back = await marketing.saveSiteLiveDocument(
      { update: toBase64(Y.encodeStateAsUpdate(one.doc)) },
      { authData: C.admin },
    );
    expect(back.problem).toBeNull();
    expect(back.saved).toBe(true);
    expect(JSON.stringify(await draftOf(C.admin))).toContain("Writable again");
  });

  it("a suspended academy is refused at admission and by the snapshot, read fresh (M1)", async () => {
    const C = await world("slsus");
    const one = await open(C.admin);
    expect(await marketing.siteLiveAccess({ authData: C.admin })).toEqual({
      readable: true,
      readOnly: false,
    });
    await tenancy.opsSuspendTenant({ id: C.tenantId, reason: "Fraud review" });
    // The stream's AuthData still says nothing is wrong: the status is re-read.
    expect(await marketing.siteLiveAccess({ authData: C.admin })).toEqual({
      readable: false,
      readOnly: false,
    });
    expect(
      await code(
        marketing.saveSiteLiveDocument(
          { update: edit(one.doc, addText("sus-1", "Suspended")) },
          { authData: C.admin },
        ),
      ),
    ).toBe("not_found");
    expect(await code(marketing.siteLiveDocument({ compact: false }, { authData: C.admin }))).toBe(
      "not_found",
    );
  });

  it("a choice the member may not make is refused as in a v2 save", async () => {
    const one = await open(A.admin);
    const r = await marketing.saveSiteLiveDocument(
      {
        update: edit(one.doc, (d) => ({
          ...d,
          pages: d.pages.map((p, i) =>
            i === 0
              ? {
                  ...p,
                  sections: [
                    ...p.sections,
                    { id: "progs-b", kind: "programmes", items: [{ ref: B.u10.id, label: {} }] },
                  ],
                }
              : p,
          ),
        })),
      },
      { authData: A.admin },
    );
    expect(r.saved).toBe(false);
    expect(r.problem?.code).toBe("permission_denied");
    // Taking the choice out again saves (and leaves the shared state clean for the next tests).
    const undo = edit(one.doc, (d) => ({
      ...d,
      pages: d.pages.map((p) => ({ ...p, sections: p.sections.filter((s) => s.id !== "progs-b") })),
    }));
    expect(
      (await marketing.saveSiteLiveDocument({ update: undo }, { authData: A.admin })).problem,
    ).toBeNull();
  });

  it("a draft saved outside the live session is folded in, not lost", async () => {
    const one = await open(A.admin);
    const v = await marketing.siteEditorV2({ authData: A.admin });
    await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: addText("from-3a", "Old tab")(v.draft) },
      { authData: A.admin },
    );
    const mine = edit(one.doc, addText("from-live", "Live"));
    const r = await marketing.saveSiteLiveDocument({ update: mine }, { authData: A.admin });
    expect(r.problem).toBeNull();
    Y.applyUpdate(one.doc, fromBase64(r.lack));
    const ids = homeSections(readSite<SiteDocumentV2>(one.doc)).map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["from-3a", "from-live"]));
    expect(homeSections(await draftOf(A.admin)).map((s) => s.id)).toEqual(
      expect.arrayContaining(["from-3a", "from-live"]),
    );
  });
});

describe("tenant isolation (§18.3)", () => {
  it("each academy's member reaches only its own shared draft", async () => {
    const a = await open(A.admin);
    await marketing.saveSiteLiveDocument(
      { update: edit(a.doc, addText("only-a", `A only ${SENTINEL}`)) },
      { authData: A.admin },
    );
    const b = await open(B.admin);
    expect(JSON.stringify(readSite(b.doc))).not.toContain(SENTINEL);
    const bVersion = b.version;
    const aVersion = (await marketing.siteEditorV2({ authData: A.admin })).version;
    // B's snapshot lands in B's draft only, whatever it sends.
    await marketing.saveSiteLiveDocument(
      { update: edit(b.doc, addText("only-b", "B only")) },
      { authData: B.admin },
    );
    expect((await marketing.siteEditorV2({ authData: A.admin })).version).toBe(aVersion);
    expect(JSON.stringify(await draftOf(A.admin))).not.toContain("B only");
    expect((await marketing.siteEditorV2({ authData: B.admin })).version).toBe(bVersion + 1);
    // A member of A is not admitted to B's document by any request field: there is none.
    expect(await marketing.siteLiveAccess({ authData: A.coach })).toEqual({
      readable: false,
      readOnly: false,
    });
  });
});

describe("liveState (pure)", () => {
  const site = (words: string): SiteDocumentV2 => ({
    schema: 2,
    defaultLocale: "en",
    locales: ["en"],
    design: { preset: "clean", mode: "system" },
    announcement: null,
    header: { links: [], button: null },
    footer: { links: [] },
    pages: [
      {
        id: "home",
        path: "/",
        title: { en: "Home" },
        sections: [{ id: "t", kind: "text", body: { en: words } }],
      },
    ],
    seo: {},
  });

  it("seeds from the draft, keeps a current state, folds a newer draft in", () => {
    const first = liveState(site("one"), 1, null);
    expect(first.changed).toBe(true);
    const same = liveState(site("one"), 1, {
      state: first.state,
      draftVersion: 1,
      base: site("one"),
    });
    expect(same).toMatchObject({ changed: false, compacted: false });
    const folded = liveState(site("two"), 2, {
      state: first.state,
      draftVersion: 1,
      base: site("one"),
    });
    expect(folded.base).toEqual(site("two"));
    const d = new Y.Doc();
    Y.applyUpdate(d, folded.state);
    expect(readSite(d)).toEqual(site("two"));
  });

  it("the fold is three-way: a live edit not yet saved survives a draft saved elsewhere", () => {
    const doc = siteDocFrom(site("one"));
    // Live, not yet snapshotted: a new section.
    const now = readSite<SiteDocumentV2>(doc);
    writeSite(doc, now, {
      ...now,
      pages: now.pages.map((p) => ({
        ...p,
        sections: [...p.sections, { id: "live", kind: "text", body: { en: "Live" } }],
      })),
    });
    // Saved elsewhere meanwhile (version 2): the text changed.
    const r = liveState(site("two"), 2, {
      state: Y.encodeStateAsUpdate(doc),
      draftVersion: 1,
      base: site("one"),
    });
    const d = new Y.Doc();
    Y.applyUpdate(d, r.state);
    const sections = readSite<SiteDocumentV2>(d).pages[0]!.sections;
    expect(sections.map((x) => x.id)).toEqual(["t", "live"]);
    expect(sections[0]).toMatchObject({ body: { en: "two" } });
  });

  it("compaction waits while the state holds edits that are not in the draft", () => {
    const draft = site("kept");
    const doc = siteDocFrom(draft);
    // A snapshot that was refused: the state keeps an edit the stored draft never got.
    writeSite(doc, draft, {
      ...draft,
      pages: draft.pages.map((p) => ({
        ...p,
        sections: [...p.sections, { id: "refused", kind: "text", body: { en: "Kept" } }],
      })),
    });
    const state = Y.encodeStateAsUpdate(doc);
    const opts = { compact: true, minBytes: 0 };
    const same = liveState(draft, 3, { state, draftVersion: 3, base: draft }, opts);
    expect(same).toMatchObject({ compacted: false, changed: false });
    expect(same.state).toBe(state);
    // A draft saved elsewhere folds in as usual (the kept edit survives it too).
    const newer = liveState(site("elsewhere"), 4, { state, draftVersion: 3, base: draft }, opts);
    expect(newer.compacted).toBe(false);
    const d = new Y.Doc();
    Y.applyUpdate(d, newer.state);
    expect(readSite<SiteDocumentV2>(d).pages[0]!.sections.map((x) => x.id)).toEqual([
      "t",
      "refused",
    ]);
  });

  it("compacts only when asked and grown past the threshold", () => {
    // Two members overwriting one text in turn leave tombstones Yjs cannot merge away.
    const one = siteDocFrom(site("start"));
    const two = new Y.Doc();
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    let prev = readSite<SiteDocumentV2>(one);
    for (let i = 0; i < 400; i++) {
      const [from, to] = i % 2 ? [two, one] : [one, two];
      const sv = Y.encodeStateVector(to);
      const next = site(`v${i}`);
      writeSite(from, prev, next);
      Y.applyUpdate(to, Y.encodeStateAsUpdate(from, sv));
      prev = next;
    }
    const grown = Y.encodeStateAsUpdate(one);
    const live = { state: grown, draftVersion: 7, base: prev };
    expect(liveState(prev, 7, live, { compact: false, minBytes: 0 }).compacted).toBe(false);
    // The production floor keeps a small document as it is.
    expect(grown.length).toBeLessThan(COMPACT_MIN_BYTES);
    expect(liveState(prev, 7, live, { compact: true }).compacted).toBe(false);
    const c = liveState(prev, 7, live, { compact: true, minBytes: 0 });
    expect(c.compacted).toBe(true);
    expect(c.state.length).toBeLessThan(grown.length);
    const d = new Y.Doc();
    Y.applyUpdate(d, c.state);
    expect(readSite(d)).toEqual(prev);
  });
});

describe("an erased guardian's words and the live copy (ACA-1182)", () => {
  const WORDS = "ZZERASEDWORDSzz";
  const AT = "2026-11-20T10:00:00.000Z";

  /** The document with one quotes section (last on the home page) holding `items`. */
  const withQuotes = (d: SiteDocumentV2, items: SiteQuoteItem[]): SiteDocumentV2 => ({
    ...d,
    pages: d.pages.map((p, i) =>
      i === 0
        ? {
            ...p,
            sections: [
              ...p.sections.filter((s) => s.id !== "erase-quotes"),
              { id: "erase-quotes", kind: "quotes" as const, items },
            ],
          }
        : p,
    ),
  });

  it("scrubbed in place, an older copy's merge never brings the words back (pure)", () => {
    const userId = "usr_erasedguardian";
    const keys = new Set([`${userId}|${AT}`]);
    const theirs: SiteQuoteItem = {
      quote: { en: WORDS },
      role: { en: "Parent" },
      permission: { recordedBy: userId, recordedAt: AT },
    };
    const home: SiteDocumentV2 = {
      schema: 2,
      defaultLocale: "en",
      locales: ["en"],
      design: { preset: "clean", mode: "system" },
      announcement: null,
      header: { links: [], button: null },
      footer: { links: [] },
      pages: [{ id: "home", path: "/", title: { en: "Home" }, sections: [] }],
      seo: {},
    };
    const start = withQuotes(home, [theirs]);
    const scrub = (d: object) => withoutGuardianWords(d, userId, ERASED_QUOTE, keys);
    // A rebuilt state lets the older copy win about half the time (each run has new client ids);
    // a scrub made as edits on the shared history never does.
    for (let i = 0; i < 50; i++) {
      const stored = siteDocFrom(start);
      const copy = Y.encodeStateAsUpdate(stored);
      expect(scrubSiteDoc(stored, scrub)).toBe(true);
      expect(Buffer.from(Y.encodeStateAsUpdate(stored)).includes(WORDS)).toBe(false);
      Y.applyUpdate(stored, copy);
      expect(JSON.stringify(readSite(stored))).not.toContain(WORDS);
    }
  });

  it("a copy opened before the erasure cannot bring the words back", async () => {
    const E = await world("sler");
    const orm = await getOrm();
    const guardian = await identity.createUser({
      email: `${testSlug("sler")}@example.test`,
      name: "Huda Guardian",
      password: null,
      givenName: "Huda",
      familyName: "Guardian",
    });
    const theirs: SiteQuoteItem = {
      quote: { en: WORDS, ar: WORDS },
      role: { en: "Parent" },
      permission: { recordedBy: guardian.userId, recordedAt: AT },
    };
    const kept: SiteQuoteItem = {
      quote: { en: "Kept words" },
      role: { en: "Parent" },
      permission: { recordedBy: E.admin.userID, recordedAt: AT },
    };
    // The member's open copy (as site-sync holds it), with the guardian's quote in the shared
    // draft: the stored draft, the stored state and its base all hold the words.
    const one = await open(E.admin);
    const seeded = withQuotes(readSite<SiteDocumentV2>(one.doc), [theirs, kept]);
    writeSite(one.doc, readSite(one.doc), seeded, "local");
    const stale = Y.encodeStateAsUpdate(one.doc);
    await withTenant(orm, { tenantID: E.tenantId }, async (em) => {
      const t = tid(em);
      await em.execute(
        `INSERT INTO site_quote_asks (tenant_id, id, guardian_id, quote, status, name_as,
           permission_at, asked_by)
         VALUES (?::uuid, 'qas_eraselive001', ?::uuid, ?, 'yes', 'full', ?::timestamptz, ?::uuid)`,
        [t, fromPublicId("user", guardian.userId), WORDS, AT, fromPublicId("user", E.admin.userID)],
      );
      await em.execute(
        `UPDATE site_documents SET draft = ?::jsonb, version = version + 1 WHERE tenant_id = ?::uuid`,
        [JSON.stringify(seeded), t],
      );
      await em.execute(
        `UPDATE site_live_documents SET ydoc_state = ?, size_bytes = ?, draft_base = ?::jsonb,
           draft_version = (SELECT version FROM site_documents WHERE tenant_id = ?::uuid)
         WHERE tenant_id = ?::uuid`,
        [Buffer.from(stale), stale.length, JSON.stringify(seeded), t, t],
      );
    });

    const stored = () =>
      withTenant(orm, { tenantID: E.tenantId }, async (em) => {
        const [live] = await em.execute<{ ydoc_state: Buffer; draft_base: unknown }[]>(
          `SELECT ydoc_state, draft_base FROM site_live_documents`,
        );
        const [row] = await em.execute<{ draft: unknown }[]>(`SELECT draft FROM site_documents`);
        const d = new Y.Doc();
        if (live) Y.applyUpdate(d, new Uint8Array(live.ydoc_state));
        return {
          bytes: live ? Buffer.from(live.ydoc_state) : Buffer.alloc(0),
          base: JSON.stringify(live?.draft_base ?? null),
          live: JSON.stringify(readSite(d)),
          draft: JSON.stringify(row?.draft ?? null),
        };
      });
    const expectClean = async () => {
      const s = await stored();
      for (const x of [s.live, s.base, s.draft]) expect(x).not.toContain(WORDS);
      expect(s.bytes.includes(WORDS)).toBe(false);
      // Another family's words, under a permission the erased member did not give, stay.
      expect(s.draft).toContain("Kept words");
      expect(s.live).toContain("Kept words");
    };
    expect((await stored()).live).toContain(WORDS);

    await onAccountErasedSiteAsks({ version: 1, userId: guardian.userId });
    // Scrubbed in place: the stored state keeps the history the open copy shares.
    await expectClean();
    expect((await stored()).bytes.length).toBeGreaterThan(0);

    // The open copy's next snapshot sends its whole pre-erasure state: merged, the words stay out,
    // and the answer hands the copy the deletion.
    const r = await marketing.saveSiteLiveDocument(
      { update: toBase64(stale) },
      { authData: E.admin },
    );
    await expectClean();
    Y.applyUpdate(one.doc, fromBase64(r.lack));
    expect(JSON.stringify(readSite(one.doc))).not.toContain(WORDS);

    // A copy opened before the erasure edits the same quotes list (its new value still carries the
    // words, made concurrently with the scrub, so plain merging would keep it about half the time):
    // every snapshot takes them out again. Eight copies, eight new client ids.
    for (let i = 0; i < 8; i++) {
      const copy = new Y.Doc();
      Y.applyUpdate(copy, stale);
      const before = readSite<SiteDocumentV2>(copy);
      const extra: SiteQuoteItem = { ...kept, quote: { en: `Another family ${i}` } };
      writeSite(copy, before, withQuotes(before, [theirs, kept, extra]), "local");
      await marketing.saveSiteLiveDocument(
        { update: toBase64(Y.encodeStateAsUpdate(copy)) },
        { authData: E.admin },
      );
      await expectClean();
    }
  });
});
