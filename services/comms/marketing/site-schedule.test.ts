import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import type { PublicSiteDocument, SiteDocumentV2, SiteSectionV2 } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, tenancy } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
import { getOrm } from "./orm";
import { failureEmail, runDueSchedule } from "./site-schedule";
import { publishSiteV2 } from "./test-fixtures";

/*
 * Scheduled publishing (canvas EditorSchedule): a schedule publishes the draft as it was when set;
 * later changes show as drift until included; cancelling can be undone; the minute runner makes it
 * live like a publish (a version is kept) or marks it failed when the site was taken offline;
 * unapproved AI drafts are left out; another academy sees none of it (endpoints and RLS).
 */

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
}

async function world(tag: string): Promise<World> {
  const w = await opsWorld(tag);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  return { ...w, host: `${academy!.slug}.sites.academorix.test` };
}

const hero = (title: string): SiteSectionV2 => ({ id: "hero", kind: "hero", title: { en: title } });
const text = (body: string): SiteSectionV2 => ({ id: "intro", kind: "text", body: { en: body } });

const doc = (sections: SiteSectionV2[]): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [{ id: "home", path: "/", title: { en: "Home" }, sections }],
  seo: {},
});

async function save(w: World, d: SiteDocumentV2): Promise<number> {
  const v = await marketing.siteEditorV2({ authData: w.owner });
  const s = await marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: d },
    { authData: w.owner },
  );
  return s.version;
}

/** A whole minute, `min` minutes from now. */
const inMinutes = (min: number) => {
  const d = new Date(Date.now() + min * 60_000);
  d.setUTCSeconds(0, 0);
  return d;
};

const schedule = (w: World, version: number, at = inMinutes(10)) =>
  marketing.setSiteSchedule(
    { idempotencyKey: idem(), runAt: at.toISOString(), version },
    { authData: w.owner },
  );

const titles = async (w: World) => {
  const site = await marketing.resolveSite({ host: w.host, accept: "v2" });
  return (site.site as PublicSiteDocument).pages[0]!.sections.map(
    (s) => (s as { title?: { en?: string } }).title?.en ?? s.id,
  );
};

let A: World;
let B: World;

beforeAll(async () => {
  A = await world("sca");
  B = await world("scb");
  const v = await save(A, doc([hero("Live words")]));
  await publishSiteV2({ idempotencyKey: idem(), version: v }, { authData: A.owner });
});

describe("set, drift, include, cancel and undo", () => {
  it("refuses times that are past, not whole minutes or too far ahead, and non-editors", async () => {
    const v = await save(A, doc([hero("Next words")]));
    expect(await code(schedule(A, v, inMinutes(-5)))).toBe("invalid_argument");
    expect(await code(schedule(A, v, new Date(inMinutes(10).getTime() + 15_000)))).toBe(
      "invalid_argument",
    );
    expect(await code(schedule(A, v, inMinutes(91 * 24 * 60)))).toBe("invalid_argument");
    expect(
      await code(
        marketing.setSiteSchedule(
          { idempotencyKey: idem(), runAt: inMinutes(10).toISOString(), version: v },
          { authData: A.headCoach },
        ),
      ),
    ).toBe("permission_denied");
    // A stale editor gets the save's refusal.
    expect(await code(schedule(A, v - 1))).toBe("aborted");
  });

  it("takes the draft as it is now; later changes are drift until included (same time)", async () => {
    const v = await save(A, doc([hero("Next words")]));
    const at = inMinutes(30);
    const set = await schedule(A, v, at);
    expect(set.schedule).toMatchObject({ status: "scheduled", changes: 1, draftVersion: v });
    expect(set.schedule!.runAt).toBe(at.toISOString());
    expect(set.drift).toBe(0);

    const v2 = await save(A, doc([hero("Next words"), text("Added later")]));
    // Counted as the editor's top bar counts: the section added, and its page's list changed.
    expect((await marketing.siteSchedule({ authData: A.owner })).drift).toBe(2);
    const inc = await marketing.includeInSiteSchedule(
      { idempotencyKey: idem(), version: v2 },
      { authData: A.owner },
    );
    expect(inc.drift).toBe(0);
    expect(inc.schedule!.runAt).toBe(at.toISOString());
    expect(inc.schedule!.draftVersion).toBe(v2);
  });

  it("cancels, and Undo brings it back", async () => {
    const view = await marketing.siteSchedule({ authData: A.owner });
    const id = view.schedule!.id;
    const off = await marketing.cancelSiteSchedule(
      { idempotencyKey: idem() },
      { authData: A.owner },
    );
    expect(off.schedule).toMatchObject({ id, status: "cancelled" });
    const back = await marketing.restoreSiteSchedule(
      { idempotencyKey: idem(), id },
      { authData: A.owner },
    );
    expect(back.schedule).toMatchObject({ id, status: "scheduled" });
  });
});

describe("the runner", () => {
  it("publishes what was scheduled, keeps a version, and shows it in the history", async () => {
    const view = await marketing.siteSchedule({ authData: A.owner });
    expect(view.schedule!.status).toBe("scheduled");
    expect(await runDueSchedule(A.tenantId, new Date())).toBeNull(); // not due yet
    const out = await runDueSchedule(A.tenantId, new Date(Date.now() + 3 * 3_600_000));
    expect(out?.outcome).toBe("published");
    expect(await titles(A)).toEqual(["Next words", "intro"]);
    const after = await marketing.siteSchedule({ authData: A.owner });
    expect(after.schedule).toMatchObject({ status: "published" });
    expect(after.history[0]!.ranAt).not.toBeNull();
    const versions = await marketing.siteVersions({ authData: A.owner });
    expect(versions.versions[0]!.live).toBe(true);
    // It ran once.
    expect(await runDueSchedule(A.tenantId, new Date(Date.now() + 3 * 3_600_000))).toBeNull();
  });

  it("leaves out a section still showing an unapproved AI draft", async () => {
    const v = await save(A, doc([hero("With a draft"), text("The AI's words")]));
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_assistant_drafts
           (tenant_id, id, kind, status, page_id, section_id, locale, field, text, placed_text,
            created_by)
         VALUES (?::uuid, 'sad_testdraft001', 'section', 'placed', 'home', 'intro', 'en', 'body',
                 'The AI''s words', 'The AI''s words', ?::uuid)`,
        [fromPublicId("tenant", A.tenantId), fromPublicId("user", A.owner.userID)],
      ),
    );
    await schedule(A, v, inMinutes(5));
    const out = await runDueSchedule(A.tenantId, new Date(Date.now() + 3_600_000));
    expect(out?.outcome).toBe("published");
    expect(await titles(A)).toEqual(["With a draft"]);
  });

  it("a member's Publish leaves the unapproved AI draft out too", async () => {
    const v = await save(A, doc([hero("Published by hand"), text("The AI's words")]));
    await publishSiteV2({ idempotencyKey: idem(), version: v }, { authData: A.owner });
    expect(await titles(A)).toEqual(["Published by hand"]);
    // The draft keeps the section for the member to approve or change.
    const ed = await marketing.siteEditorV2({ authData: A.owner });
    expect((ed.draft as SiteDocumentV2).pages[0]!.sections.map((s) => s.id)).toEqual([
      "hero",
      "intro",
    ]);
  });

  it("doesn't run when the website was taken offline after scheduling", async () => {
    const v = await save(A, doc([hero("Never live")]));
    await schedule(A, v, inMinutes(5));
    await marketing.unpublishSite(
      { idempotencyKey: idem() },
      { authData: { ...A.owner, secondFactorAt: new Date().toISOString() } },
    );
    const out = await runDueSchedule(A.tenantId, new Date(Date.now() + 3_600_000));
    expect(out?.outcome).toBe("offline");
    const view = await marketing.siteSchedule({ authData: A.owner });
    expect(view.schedule).toMatchObject({ status: "failed", failure: "offline" });
  });
});

describe("tenant isolation", () => {
  it("B sees none of A's schedules and can't change them", async () => {
    const mine = await marketing.siteSchedule({ authData: A.owner });
    expect(mine.history.length).toBeGreaterThan(0);
    const theirs = await marketing.siteSchedule({ authData: B.owner });
    expect(theirs).toEqual({ schedule: null, drift: 0, history: [] });
    expect(
      await code(marketing.cancelSiteSchedule({ idempotencyKey: idem() }, { authData: B.owner })),
    ).toBe("failed_precondition");
    expect(
      await code(
        marketing.restoreSiteSchedule(
          { idempotencyKey: idem(), id: mine.history[0]!.id },
          { authData: B.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(await runDueSchedule(B.tenantId, new Date(Date.now() + 86_400_000))).toBeNull();
  });

  it("RLS is fail-closed: a query outside withTenant sees no schedules", async () => {
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM site_publish_schedules`),
    );
    expect(rows[0]!.n).toBe(0);
  });
});

describe("failure email words", () => {
  it("say what happened in the reader's language", () => {
    expect(failureEmail("en", "offline", "08:00").body).toBe(
      "At 08:00 the website was offline, so nothing was published. Your draft is safe.",
    );
    expect(failureEmail("ar", "error", "08:00").subject).toBe("لم يُنفَّذ النشر المجدول");
    expect(failureEmail("ru", "offline", "08:00").body).toContain("08:00");
  });
});
