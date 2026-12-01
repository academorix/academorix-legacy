import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import type {
  PublicSiteDocument,
  SiteDocument,
  SiteDocumentV2,
  SiteSectionV2,
} from "@academorix/domain";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { config, iam, identity, marketing, tenancy } from "~encore/clients";

import { idem } from "#lib/testing";
import { opsWorld, type OpsWorld } from "../../../../../scheduling/src/__tests__/test-world";
import { getOrm } from "../../../database/orm";
import {
  dueScheduleTenants,
  failureEmail,
  reconcileScheduleDue,
  runDueSchedule,
} from "../actions/site-schedule.action";
import { publishSiteV2, withPrivacyPolicy } from "../../../__tests__/test-fixtures";

/*
 * Scheduled publishing (canvas EditorSchedule): a schedule publishes the draft as it was when set;
 * later changes show as drift until included; cancelling can be undone; the minute runner makes it
 * live like a publish (a version is kept) or marks it failed when the site was taken offline;
 * unapproved AI drafts are left out; a publish by hand, a take-down or a revert cancels a waiting
 * schedule; another academy sees none of it (endpoints and RLS).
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

/** A classic (v1) site, so a revert has somewhere to go back to. */
const classic: SiteDocument = {
  defaultLocale: "en",
  menus: { header: [], footer: [] },
  pages: [
    { path: "/", title: { en: "Classic" }, sections: [{ kind: "hero", title: { en: "Classic" } }] },
  ],
  seo: {},
};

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
  // The test academy has no stored grants: say who holds `site.content.edit` (the runner asks iam
  // for the effective holders, the same test as the set-time gate: custom roles and direct grants
  // count, a narrowed grant does not). `permissionHolders` (built-in role keys, any scope) is a trap:
  // the runner must never rely on it.
  vi.spyOn(iam, "effectiveHolders").mockImplementation(
    async () => ({ userIds: [A.owner.userID] }) as never,
  );
  vi.spyOn(iam, "permissionHolders").mockImplementation(async () => ({ holders: [] }) as never);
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

  it("keeps the due list in step with the schedules, and the cron reads only due academies in pages", async () => {
    const dueRow = async (tenantId: string) =>
      (
        await withGlobal(await getOrm(), (em) =>
          em.execute<{ run_at: Date }[]>(
            `SELECT run_at FROM site_schedule_due WHERE tenant_id = ?::uuid`,
            [fromPublicId("tenant", tenantId)],
          ),
        )
      )[0];
    // A's waiting schedule is on the list at its time (the trigger, migration 39).
    const view = await marketing.siteSchedule({ authData: A.owner });
    expect(view.schedule!.status).toBe("scheduled");
    expect(new Date((await dueRow(A.tenantId))!.run_at).toISOString()).toBe(view.schedule!.runAt);
    // B has none: not on the list.
    expect(await dueRow(B.tenantId)).toBeUndefined();

    // Not due before its time, due after it.
    const at = new Date(view.schedule!.runAt);
    const before = await dueScheduleTenants(new Date(at.getTime() - 60_000), null, 500);
    expect(before.map((r) => r.tenantId)).not.toContain(A.tenantId);
    const after = await dueScheduleTenants(new Date(at.getTime() + 60_000), null, 500);
    expect(after.map((r) => r.tenantId)).toContain(A.tenantId);

    // Cancelling takes it off the list; Undo puts it back.
    await marketing.cancelSiteSchedule({ idempotencyKey: idem() }, { authData: A.owner });
    expect(await dueRow(A.tenantId)).toBeUndefined();
    await marketing.restoreSiteSchedule(
      { idempotencyKey: idem(), id: view.schedule!.id },
      { authData: A.owner },
    );
    expect(await dueRow(A.tenantId)).toBeDefined();

    // Pages with a cursor: three stand-in academies at one instant, walked two at a time.
    const { randomUUID } = await import("node:crypto");
    const fake: string[] = [randomUUID(), randomUUID(), randomUUID()].sort();
    const when = new Date("2031-05-01T00:00:00Z");
    const orm = await getOrm();
    await withGlobal(orm, async (em) => {
      for (const id of fake)
        await em.execute(`INSERT INTO site_schedule_due (tenant_id, run_at) VALUES (?::uuid, ?)`, [
          id,
          when,
        ]);
    });
    try {
      const now = new Date("2031-05-02T00:00:00Z");
      const seen: string[] = [];
      let cursor: { runAt: Date; tenantId: string } | null = null;
      for (let guard = 0; guard < 2000; guard++) {
        const page: { tenantId: string; runAt: Date }[] = await dueScheduleTenants(now, cursor, 2);
        if (!page.length) break;
        seen.push(...page.map((r) => fromPublicId("tenant", r.tenantId)));
        const last = page[page.length - 1]!;
        cursor = { runAt: last.runAt, tenantId: fromPublicId("tenant", last.tenantId) };
      }
      // Every row once, in order, and the stand-ins last (the latest time).
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen.filter((x) => fake.includes(x))).toEqual(fake);
      expect(seen.slice(-3)).toEqual(fake);
    } finally {
      await withGlobal(orm, (em) =>
        em.execute(`DELETE FROM site_schedule_due WHERE tenant_id = ANY(?::uuid[])`, [
          `{${fake.join(",")}}`,
        ]),
      );
    }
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

  it("taking the website offline cancels a waiting schedule; a restored one never goes live", async () => {
    const v = await save(A, doc([hero("Never live")]));
    const set = await schedule(A, v, inMinutes(5));
    await marketing.unpublishSite(
      { idempotencyKey: idem() },
      { authData: { ...A.owner, secondFactorAt: new Date().toISOString() } },
    );
    expect((await marketing.siteSchedule({ authData: A.owner })).schedule).toMatchObject({
      status: "cancelled",
    });
    expect(await runDueSchedule(A.tenantId, new Date(Date.now() + 3_600_000))).toBeNull();
    // Brought back by hand, it still doesn't run: the site was taken down after it was set.
    await marketing.restoreSiteSchedule(
      { idempotencyKey: idem(), id: set.schedule!.id },
      { authData: A.owner },
    );
    const out = await runDueSchedule(A.tenantId, new Date(Date.now() + 3_600_000));
    expect(out?.outcome).toBe("offline");
    const view = await marketing.siteSchedule({ authData: A.owner });
    expect(view.schedule).toMatchObject({ status: "failed", failure: "offline" });
  });

  it("a due row that went missing is put back, so the schedule still runs (follow-up 18)", async () => {
    const v = await save(A, doc([hero("Reconciled")]));
    await schedule(A, v, inMinutes(5));
    const orm = await getOrm();
    // As after a restore: the schedule is there, its due row is not.
    await withGlobal(orm, async (em) => {
      await em.execute(`SELECT set_config('app.bypass_rls', 'on', true)`);
      await em.execute(`DELETE FROM site_schedule_due WHERE tenant_id = ?::uuid`, [
        fromPublicId("tenant", A.tenantId),
      ]);
    });
    const far = new Date(Date.now() + 3_600_000);
    expect((await dueScheduleTenants(far, null)).map((d) => d.tenantId)).not.toContain(A.tenantId);
    expect(await reconcileScheduleDue()).toBeGreaterThanOrEqual(1);
    expect((await dueScheduleTenants(far, null)).map((d) => d.tenantId)).toContain(A.tenantId);
    expect(await reconcileScheduleDue()).toBe(0);
    expect((await runDueSchedule(A.tenantId, far))?.outcome).toBe("published");
  });

  it("a publish by hand cancels a waiting schedule (it would put the older page back)", async () => {
    const v = await save(A, doc([hero("Old plan")]));
    await schedule(A, v, inMinutes(5));
    const v2 = await save(A, doc([hero("Correction")]));
    await publishSiteV2({ idempotencyKey: idem(), version: v2 }, { authData: A.owner });
    expect((await marketing.siteSchedule({ authData: A.owner })).schedule).toMatchObject({
      status: "cancelled",
    });
    expect(await runDueSchedule(A.tenantId, new Date(Date.now() + 3_600_000))).toBeNull();
    expect(await titles(A)).toEqual(["Correction"]);
  });

  it("a revert to the classic site cancels a waiting schedule (it would put the newer page back)", async () => {
    const C = await world("scr");
    await withPrivacyPolicy(C.owner);
    await marketing.saveSite(
      { idempotencyKey: idem(), version: 0, draft: classic },
      { authData: C.owner },
    );
    await marketing.publishSite({ idempotencyKey: idem(), version: 1 }, { authData: C.owner });
    const v = await save(C, doc([hero("Redesign")]));
    await publishSiteV2({ idempotencyKey: idem(), version: v }, { authData: C.owner });
    const v2 = await save(C, doc([hero("Waiting redesign")]));
    await schedule(C, v2, inMinutes(5));
    await marketing.revertSite(
      { idempotencyKey: idem() },
      { authData: { ...C.owner, secondFactorAt: new Date().toISOString() } },
    );
    expect((await marketing.siteSchedule({ authData: C.owner })).schedule).toMatchObject({
      status: "cancelled",
    });
    // The minute runner finds nothing waiting: the classic site stays what visitors see.
    expect(await runDueSchedule(C.tenantId, new Date(Date.now() + 3_600_000))).toBeNull();
    const live = await marketing.resolveSite({ host: C.host, accept: "v2" });
    expect(live.renderer).toBeUndefined();
    expect(JSON.stringify(live.site)).not.toContain("Waiting redesign");
    expect(JSON.stringify(live.site)).toContain("Classic");
  });

  it("fails when the person who set it no longer may publish, or the builder is off", async () => {
    const v = await save(A, doc([hero("Set by a removed editor")]));
    await schedule(A, v, inMinutes(5));
    const holders = vi.mocked(iam.effectiveHolders);
    holders.mockImplementationOnce(async () => ({ userIds: [] }) as never);
    const out = await runDueSchedule(A.tenantId, new Date(Date.now() + 3_600_000));
    expect(out?.outcome).toBe("error");
    expect(await titles(A)).not.toContain("Set by a removed editor");
    const v2 = await save(A, doc([hero("Builder switched off")]));
    await schedule(A, v2, inMinutes(5));
    const flag = vi
      .spyOn(config, "capabilityFlag")
      .mockResolvedValueOnce({ on: false, source: "store" } as never);
    const out2 = await runDueSchedule(A.tenantId, new Date(Date.now() + 3_600_000));
    flag.mockRestore();
    expect(out2?.outcome).toBe("error");
    expect(await titles(A)).not.toContain("Builder switched off");
  });

  it("runs for a setter effectiveHolders returns (custom role or direct grant), whatever permissionHolders says", async () => {
    const v = await save(A, doc([hero("Set by a custom-role editor")]));
    await schedule(A, v, inMinutes(5));
    // The built-in-role answer (`permissionHolders`) is empty, as it is for a custom-role or
    // direct-grant holder; the effective answer names the setter.
    const out = await runDueSchedule(A.tenantId, new Date(Date.now() + 3_600_000));
    expect(out?.outcome).toBe("published");
    expect(vi.mocked(iam.permissionHolders)).not.toHaveBeenCalled();
    expect(await titles(A)).toEqual(["Set by a custom-role editor"]);
  });

  it("fails for a setter whose grant was narrowed (not in effectiveHolders) even if permissionHolders lists them, and mails the effective holders", async () => {
    const other = A.headCoach.userID;
    const v = await save(A, doc([hero("Set before the grant was narrowed")]));
    await schedule(A, v, inMinutes(5));
    // permissionHolders ignores scope, so it would still list the setter: it must not be asked.
    vi.mocked(iam.permissionHolders).mockImplementation(
      async () => ({ holders: [{ userId: A.owner.userID, role: "owner" }] }) as never,
    );
    vi.mocked(iam.effectiveHolders).mockImplementation(async () => ({ userIds: [other] }) as never);
    const contacts = vi.spyOn(identity, "contacts").mockResolvedValue({ contacts: [] } as never);
    try {
      const out = await runDueSchedule(A.tenantId, new Date(Date.now() + 3_600_000));
      expect(out?.outcome).toBe("error");
      expect(await titles(A)).not.toContain("Set before the grant was narrowed");
      // The failure notice goes to whoever effectiveHolders returned.
      expect(contacts).toHaveBeenCalledTimes(1);
      expect(contacts.mock.calls[0]![0]).toEqual({ userIds: [other] });
    } finally {
      contacts.mockRestore();
      vi.mocked(iam.effectiveHolders).mockImplementation(
        async () => ({ userIds: [A.owner.userID] }) as never,
      );
      vi.mocked(iam.permissionHolders).mockImplementation(async () => ({ holders: [] }) as never);
    }
    vi.mocked(iam.permissionHolders).mockClear();
  });

  it("include hands the schedule to the including editor (whose words go live), same time", async () => {
    const v = await save(A, doc([hero("Included by the owner")]));
    const at = inMinutes(40);
    await schedule(A, v, at);
    const someoneElse = "00000000-0000-4000-8000-000000000001";
    const orm = await getOrm();
    await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE site_publish_schedules SET set_by = ?::uuid, set_at = now() - interval '1 day'
          WHERE tenant_id = ?::uuid AND status = 'scheduled'`,
        [someoneElse, fromPublicId("tenant", A.tenantId)],
      ),
    );
    const v2 = await save(A, doc([hero("Included by the owner"), text("Later words")]));
    const inc = await marketing.includeInSiteSchedule(
      { idempotencyKey: idem(), version: v2 },
      { authData: A.owner },
    );
    expect(inc.schedule!.runAt).toBe(at.toISOString());
    const [row] = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute<{ set_by: string; fresh: boolean }[]>(
        `SELECT set_by::text AS set_by, set_at > now() - interval '1 hour' AS fresh
           FROM site_publish_schedules WHERE tenant_id = ?::uuid AND status = 'scheduled'`,
        [fromPublicId("tenant", A.tenantId)],
      ),
    );
    expect(row!.set_by).toBe(fromPublicId("user", A.owner.userID));
    expect(row!.fresh).toBe(true);
  });

  it("a discarded placed AI draft stays out of a scheduled publish while its words stand", async () => {
    const v = await save(A, doc([hero("Discarded draft"), text("Words from the model")]));
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_assistant_drafts
           (tenant_id, id, kind, status, page_id, section_id, locale, field, text, placed_text,
            created_by)
         VALUES (?::uuid, 'sad_testdraft002', 'section', 'discarded', 'home', 'intro', 'en', 'body',
                 'Words from the model', 'Words from the model', ?::uuid)`,
        [fromPublicId("tenant", A.tenantId), fromPublicId("user", A.owner.userID)],
      ),
    );
    await schedule(A, v, inMinutes(5));
    const out = await runDueSchedule(A.tenantId, new Date(Date.now() + 3_600_000));
    expect(out?.outcome).toBe("published");
    expect(await titles(A)).toEqual(["Discarded draft"]);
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
