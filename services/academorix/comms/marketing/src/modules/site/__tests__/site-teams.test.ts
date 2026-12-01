import { fromPublicId, withTenant } from "@academorix/db";
import type { SiteDocumentV2 } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { competitions as competition, marketing, scheduling, settings, tenancy } from "~encore/clients";

import {
  world,
  type World,
} from "../../../../../../coaching/competitions/src/__tests__/test-world";
import { idem } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import { liveData } from "../actions/site-v2.action";
import { declareStaff, publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * The Teams page of the Website editor (board TeamWebsiteSwitches): one read for every team, a
 * staged write (nothing changes on the site until Publish changes), Discard, a coach only after
 * their own yes, results never for under-9, who may, and one academy never reading another's.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: World;
let B: World;

const doc = (refs: string[]): SiteDocumentV2 => ({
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
        {
          id: "teams",
          kind: "programmes",
          title: { en: "Our teams" },
          items: refs.map((ref, i) => ({ ref, label: { en: `Team ${i + 1}` } })),
        },
      ],
    },
  ],
  seo: {},
});

beforeAll(async () => {
  A = await world("tmsa");
  B = await world("tmsb");
  await declareStaff(A.tenantId);
  const v = await marketing.siteEditorV2({ authData: A.owner });
  const saved = await marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: doc([A.u10.id]) },
    { authData: A.owner },
  );
  await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: A.owner });
});

afterEach(() => vi.restoreAllMocks());

const view = () => marketing.siteTeams({ authData: A.owner });
const stage = (changes: Parameters<typeof marketing.stageSiteTeams>[0]["changes"]) =>
  marketing.stageSiteTeams({ idempotencyKey: idem(), changes }, { authData: A.owner });
const row = (v: Awaited<ReturnType<typeof view>>, id: string) =>
  v.teams.find((t) => t.teamId === id)!;

describe("the teams page", () => {
  it("lists every active team, says which the published site chooses, and counts what is shown", async () => {
    const v = await view();
    expect(v.teams.map((t) => t.teamId).sort()).toEqual([A.u10.id, A.u12.id, A.swim.id].sort());
    expect(row(v, A.u10.id)).toMatchObject({
      chosen: true,
      editable: true,
      changed: false,
      switches: { onSite: true, showCoach: true, showTimetable: true, showResults: true },
      live: { onSite: true, showTimetable: true, showResults: true },
    });
    expect(row(v, A.u12.id)).toMatchObject({ chosen: false, next: { onSite: false } });
    expect(v).toMatchObject({ total: 3, shown: 1, changes: 0, canEdit: true });
    expect(JSON.stringify(v)).not.toMatch(/ath_|P0/);
  });

  it("a coach shows only after their own yes; the switch cannot override it", async () => {
    vi.spyOn(tenancy, "teamCoaches").mockResolvedValue({
      coaches: [
        {
          teamRef: A.u10.id,
          staffId: "stf_aaaaaaaaaaaa",
          userId: "usr_cccccccccccc",
          name: "Omar",
        },
      ],
    } as never);
    const answers = (value: unknown) =>
      vi.spyOn(settings, "memberAnswers").mockResolvedValue({
        answers:
          value === undefined
            ? []
            : [{ userId: "usr_cccccccccccc", value, at: "2026-11-14T09:00:00.000Z" }],
      } as never);
    answers(true);
    let r = row(await view(), A.u10.id);
    expect(r.coach).toEqual({
      name: "Omar",
      userId: "usr_cccccccccccc",
      answer: "yes",
      answeredAt: "2026-11-14T09:00:00.000Z",
    });
    expect(r.next.showCoach).toBe(true);
    answers(undefined);
    r = row(await view(), A.u10.id);
    expect(r.coach).toMatchObject({ answer: "waiting", answeredAt: null });
    expect(r.switches.showCoach).toBe(true);
    expect(r.next.showCoach).toBe(false);
    answers(false);
    expect(row(await view(), A.u10.id).coach?.answer).toBe("no");
  });

  it("staging changes nothing on the site; Discard drops it; Publish changes makes it live", async () => {
    // The team the site lists, as the live read sees it.
    vi.spyOn(tenancy, "siteTeams").mockResolvedValue({
      teams: [{ ref: A.u10.id, minAge: 9, maxAge: 10, fee: null, availability: null }],
    } as never);
    vi.spyOn(scheduling, "siteWeeklySlots").mockResolvedValue({
      teams: [{ teamRef: A.u10.id, slots: [{ day: 2, from: "17:00", to: "18:00" }] }],
    } as never);
    const live = async () =>
      (await liveData(A.tenantId, doc([A.u10.id]), "salt", "Asia/Dubai")).sections[0]!.items;

    expect((await live())[0]!.slots).toHaveLength(1);
    const staged = await stage([{ teamId: A.u10.id, showTimetable: false, onSite: false }]);
    expect(staged).toMatchObject({ changes: 1, shown: 0 });
    expect(row(staged, A.u10.id)).toMatchObject({
      changed: true,
      published: { onSite: true, showTimetable: true },
      switches: { onSite: false, showTimetable: false },
      live: { onSite: true },
      next: { onSite: false },
    });
    // Nothing moved on the site.
    expect(await live()).toHaveLength(1);

    const discarded = await marketing.discardSiteTeams(
      { idempotencyKey: idem() },
      { authData: A.owner },
    );
    expect(discarded.changes).toBe(0);
    expect(row(discarded, A.u10.id).switches.onSite).toBe(true);

    await stage([{ teamId: A.u10.id, showTimetable: false }]);
    const published = await marketing.publishSiteTeams(
      { idempotencyKey: idem() },
      { authData: A.owner },
    );
    expect(published.changes).toBe(0);
    expect(row(published, A.u10.id)).toMatchObject({ published: { showTimetable: false } });
    // The card stays, its timetable is gone; switching the team off removes the card.
    const [card] = await live();
    expect(card!.slots).toEqual([]);
    await stage([{ teamId: A.u10.id, onSite: false }]);
    await marketing.publishSiteTeams({ idempotencyKey: idem() }, { authData: A.owner });
    expect(await live()).toEqual([]);
    // Back on: the same two steps.
    await stage([{ teamId: A.u10.id, onSite: true, showTimetable: true }]);
    await marketing.publishSiteTeams({ idempotencyKey: idem() }, { authData: A.owner });
    expect((await live())[0]!.slots).toHaveLength(1);
  });

  it("Discard and Publish clear only the staged rows of teams the member can see (SI22)", async () => {
    // Another editor's staged work on a team outside this member's reach (not in their list).
    const stray = "tea_strayteam0000";
    const keep = async () =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
        const [r] = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM site_team_staged WHERE team_ref = ?`,
          [stray],
        );
        return r!.n;
      });
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_team_staged (tenant_id, team_ref, on_site, show_coach, show_timetable, show_results, staged_by)
         VALUES (?::uuid, ?, false, true, true, true, ?::uuid)
         ON CONFLICT DO NOTHING`,
        [fromPublicId("tenant", A.tenantId), stray, fromPublicId("user", A.owner.userID)],
      ),
    );
    await stage([{ teamId: A.u10.id, showTimetable: true }]);
    await marketing.discardSiteTeams({ idempotencyKey: idem() }, { authData: A.owner });
    expect(await keep()).toBe(1);
    await stage([{ teamId: A.u10.id, showTimetable: false }]);
    await marketing.publishSiteTeams({ idempotencyKey: idem() }, { authData: A.owner });
    expect(await keep()).toBe(1);
    await stage([{ teamId: A.u10.id, showTimetable: true }]);
    await marketing.publishSiteTeams({ idempotencyKey: idem() }, { authData: A.owner });
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(`DELETE FROM site_team_staged WHERE team_ref = ?`, [stray]),
    );
  });

  describe("Results is competition's: publish writes it only when the editor changed it (hr-36)", () => {
    const compResults = async () =>
      (await competition.siteResultTeams({ authData: A.owner })).teams.find(
        (t) => t.teamId === A.u10.id,
      )!;
    // A competition manager sets the team's Results switch (not through the Teams page).
    const setComp = async (showResults: boolean) =>
      competition.saveTeamSite(
        {
          idempotencyKey: idem(),
          teamId: A.u10.id,
          showResults,
          hideScores: (await compResults()).hideScores,
        },
        { authData: A.owner },
      );
    const publish = () =>
      marketing.publishSiteTeams({ idempotencyKey: idem() }, { authData: A.owner });

    it("a staged change to another switch never writes Results back after competition hid it", async () => {
      await setComp(true);
      await stage([{ teamId: A.u10.id, showCoach: false }]);
      // The manager hides the results after staging.
      await setComp(false);
      // The row follows the live Results value: it is not a staged change.
      expect(row(await view(), A.u10.id)).toMatchObject({
        changed: true,
        switches: { showCoach: false, showResults: false },
        published: { showResults: false },
      });
      const published = await publish();
      expect((await compResults()).showResults).toBe(false);
      expect(row(published, A.u10.id)).toMatchObject({
        published: { showCoach: false, showResults: false },
      });
      expect(published.changes).toBe(0);
      // The other way round: competition turned it on after staging, a coach-only publish leaves it on.
      await stage([{ teamId: A.u10.id, showCoach: true }]);
      await setComp(true);
      await publish();
      expect((await compResults()).showResults).toBe(true);
    });

    it("a Results change the editor staged is written at publish, and only then", async () => {
      await stage([{ teamId: A.u10.id, showResults: false }]);
      expect((await compResults()).showResults).toBe(true);
      await publish();
      expect((await compResults()).showResults).toBe(false);
      await stage([{ teamId: A.u10.id, showResults: true }]);
      expect((await compResults()).showResults).toBe(false);
      await publish();
      expect((await compResults()).showResults).toBe(true);
    });

    it("a row with no record of what the editor changed never writes Results", async () => {
      await setComp(false);
      // A row as an older version wrote it: a full snapshot, Results on, no list of changes.
      await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute(
          `INSERT INTO site_team_staged (tenant_id, team_ref, on_site, show_coach, show_timetable, show_results, touched, staged_by)
           VALUES (?::uuid, ?, true, false, true, true, NULL, ?::uuid)
           ON CONFLICT (tenant_id, team_ref) DO UPDATE SET show_coach = false, show_results = true, touched = NULL`,
          [fromPublicId("tenant", A.tenantId), A.u10.id, fromPublicId("user", A.owner.userID)],
        ),
      );
      const r = row(await view(), A.u10.id);
      expect(r).toMatchObject({
        changed: true,
        switches: { showCoach: false, showResults: false },
      });
      await publish();
      expect((await compResults()).showResults).toBe(false);
      expect(row(await view(), A.u10.id).published.showCoach).toBe(false);
      // Put the team back as the other tests expect it.
      await stage([{ teamId: A.u10.id, showCoach: true }]);
      await publish();
      await setComp(true);
    });

    it("a switch put back as published stops being a staged change, the others stay", async () => {
      await stage([{ teamId: A.u10.id, showCoach: false, showResults: false }]);
      await stage([{ teamId: A.u10.id, showResults: true }]);
      const r = row(await view(), A.u10.id);
      expect(r).toMatchObject({ changed: true, switches: { showCoach: false, showResults: true } });
      await publish();
      expect((await compResults()).showResults).toBe(true);
      await stage([{ teamId: A.u10.id, showCoach: true }]);
      await publish();
    });
  });

  it("a Results section can't name a team the member may not choose, like a programme's team (SI22)", async () => {
    const withResults = (ref: string): SiteDocumentV2 => {
      const d = doc([A.u10.id]);
      d.pages[0]!.sections.push({
        id: "res",
        kind: "results",
        items: [{ ref, label: { en: "Under 10" } }],
      } as never);
      return d;
    };
    const save = async (d: SiteDocumentV2) => {
      const v = await marketing.siteEditorV2({ authData: A.owner });
      return marketing.saveSiteV2(
        { idempotencyKey: idem(), version: v.version, draft: d },
        { authData: A.owner },
      );
    };
    const allowed = vi
      .spyOn(tenancy, "siteChoicesAllowed")
      .mockResolvedValue({ allowed: [] } as never);
    await expect(save(withResults(A.u10.id))).rejects.toMatchObject({ code: "permission_denied" });
    allowed.mockResolvedValue({ allowed: [A.u10.id] } as never);
    await expect(save(withResults(A.u10.id))).resolves.toBeDefined();
    // Put the saved draft back as the other tests expect it.
    await save(doc([A.u10.id]));
  });

  it("staging back to what is published leaves no change waiting", async () => {
    await stage([{ teamId: A.u10.id, showCoach: false }]);
    expect((await view()).changes).toBe(1);
    await stage([{ teamId: A.u10.id, showCoach: true }]);
    expect((await view()).changes).toBe(0);
  });

  it("refuses a team that is not chosen on the site, a bad request and anyone who may not edit", async () => {
    expect(await code(stage([{ teamId: A.u12.id, onSite: true }]))).toBe("failed_precondition");
    expect(await code(stage([{ teamId: "nope" }]))).toBe("invalid_argument");
    expect(await code(stage([]))).toBe("invalid_argument");
    expect(await code(stage([{ teamId: "tea_notarealteam00", showCoach: false }]))).toBe(
      "not_found",
    );
    expect(await code(marketing.siteTeams({ authData: A.guardian }))).toBe("permission_denied");
    expect(
      await code(
        marketing.stageSiteTeams(
          { idempotencyKey: idem(), changes: [{ teamId: A.u10.id, showCoach: false }] },
          { authData: A.guardian },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("another academy reads none of these teams and cannot stage them", async () => {
    const other = await marketing.siteTeams({ authData: B.owner });
    expect(other.teams.map((t) => t.teamId)).not.toContain(A.u10.id);
    expect(
      await code(
        marketing.stageSiteTeams(
          { idempotencyKey: idem(), changes: [{ teamId: A.u10.id, showCoach: false }] },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });
});
