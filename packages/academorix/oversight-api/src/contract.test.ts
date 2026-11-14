import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "./fixture/index";
import { createHttpOversightApi } from "./http/index";
import {
  composeOversightApi,
  isApiError,
  OVERSIGHT_DOMAINS,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
  readOversightSwitches,
  type Count,
  type OversightApi,
  type OversightTextKeyGroup,
  type Rate,
} from "./index";

/*
 * The contract suite. It is written against `OversightApi`, not against the fixture: every
 * adapter in ADAPTERS must pass it. Today that is the fixture adapter; the HTTP adapter joins the
 * list when `services/oversight` exists (docs/specs/oversight-api.md), pointed at a seeded
 * environment that holds the same sample world.
 */

interface AdapterUnderTest {
  name: string;
  /**
   * A fresh client with nobody signed in, and a way to sign a sample official in by role (the
   * `nth` official with that role, for a role several officials hold).
   */
  make(): { api: OversightApi; signInAs(role: string, nth?: number): Promise<void> };
}

/** The fixture adapter as the host of one sample authority (their floors and levels differ). */
const fixtureAs = (authorityId: string): AdapterUnderTest => ({
  name: `fixture (${authorityId})`,
  make() {
    const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
    return {
      api,
      async signInAs(role, nth = 0) {
        const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
        if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
        await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      },
    };
  },
});

const ADAPTERS: AdapterUnderTest[] = [fixtureAs("auth_nysa"), fixtureAs("auth_cryso")];

const key = (() => {
  let n = 0;
  return () => `test-${(n += 1)}`;
})();

/** Every value in an answer, with its path. */
function walk(value: unknown, path = "$"): { path: string; value: unknown }[] {
  if (value === null || typeof value !== "object") return [{ path, value }];
  return [{ path, value }, ...Object.entries(value).flatMap(([k, v]) => walk(v, `${path}.${k}`))];
}
const counts = (answer: unknown) =>
  walk(answer)
    .map((n) => n.value)
    .filter(
      (v): v is Count =>
        typeof v === "object" &&
        v !== null &&
        "kind" in v &&
        ((v as Count).kind === "suppressed" || ((v as Count).kind === "value" && "n" in v)),
    );
const rates = (answer: unknown) =>
  walk(answer)
    .map((n) => n.value)
    .filter(
      (v): v is Rate =>
        typeof v === "object" &&
        v !== null &&
        "kind" in v &&
        ((v as Rate).kind === "tooFew" || ((v as Rate).kind === "value" && "pct" in v)),
    );

/** Field names that would hold a child's identity. None may appear at levels A to C. */
const CHILD_FIELDS = /^(athleteName|childName|firstName|lastName|dateOfBirth|dob|guardian.*)$/i;

for (const adapter of ADAPTERS) {
  describe(`OversightApi contract: ${adapter.name} adapter`, () => {
    describe("session", () => {
      it("answers unauthenticated when nobody is signed in", async () => {
        const { api } = adapter.make();
        await expect(api.getSession()).rejects.toSatisfy((e) => isApiError(e, "unauthenticated"));
        await expect(api.getWall()).rejects.toSatisfy((e) => isApiError(e, "unauthenticated"));
      });

      it("gives the sign-in page the authority and its profile without a session", async () => {
        const { api } = adapter.make();
        const ctx = await api.getSignInContext();
        expect(ctx.authority.shortName).toBeTruthy();
        expect(ctx.profile.signInMethods.length).toBeGreaterThan(0);
        expect(ctx.profile.levels.length).toBeGreaterThan(0);
        expect(ctx.profile.minCount).toBeGreaterThanOrEqual(6);
      });

      it("signs in with a method of the profile, and refuses one that is not", async () => {
        const { api } = adapter.make();
        const { profile } = await api.getSignInContext();
        await expect(
          api.startSignIn({ method: "not-a-method", idempotencyKey: key() }),
        ).rejects.toSatisfy((e) => isApiError(e, "invalid_argument"));
        await api.startSignIn({ method: profile.signInMethods[0]!.key, idempotencyKey: key() });
        const session = await api.getSession();
        expect(session.official.name.en).toBeTruthy();
        expect(session.profile.country).toBe(profile.country);
        await api.signOut({ idempotencyKey: key() });
        await expect(api.getSession()).rejects.toSatisfy((e) => isApiError(e, "unauthenticated"));
      });

      it("carries capabilities and reach as the server's answers", async () => {
        const t = adapter.make();
        await t.signInAs("safeguarding_lead");
        const lead = await t.api.getSession();
        expect(lead.can.viewSafeguardingByAcademy).toBe(true);
        expect(lead.reach.all).toBe(true);
        await t.signInAs("inspector");
        const inspector = await t.api.getSession();
        expect(inspector.can.viewSafeguardingByAcademy).toBe(false);
        expect(inspector.can.approveRequests).toBe(false);
        expect(inspector.reach.all).toBe(false);
        expect(inspector.reach.officeIds.length).toBe(1);
        expect(inspector.counts.requests).toBeNull();
      });

      it("replays a write with the same idempotency key instead of doing it twice", async () => {
        const { api } = adapter.make();
        const { profile } = await api.getSignInContext();
        const idempotencyKey = key();
        const method = profile.signInMethods[0]!.key;
        const first = await api.startSignIn({ method, idempotencyKey });
        await api.signOut({ idempotencyKey: key() });
        const replay = await api.startSignIn({ method, idempotencyKey });
        expect(replay).toEqual(first);
        // The replay returned the first result and did not sign anyone in again.
        await expect(api.getSession()).rejects.toSatisfy((e) => isApiError(e, "unauthenticated"));
      });
    });

    describe("reach (AGENTS.md rule 10)", () => {
      it("cuts the figures, the map and the feeds to the official's reach", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const all = await t.api.getOverview();
        const allWall = await t.api.getWall();
        // Each inspector holds one office: nothing they receive may come from another.
        for (const nth of [0, 1]) {
          await t.signInAs("inspector", nth);
          const session = await t.api.getSession();
          const [officeId] = session.reach.officeIds;
          const mine = await t.api.getOverview();
          const wall = await t.api.getWall();
          const office = session.profile.organisation.offices.find((o) => o.id === officeId)!;
          expect(mine.kpis.academies.total).toBeLessThan(all.kpis.academies.total);
          expect(mine.scoresByOffice.map((o) => o.officeId)).toEqual([officeId]);
          expect(mine.inspections.correctiveOverdue.byOffice.map((o) => o.officeId)).toEqual([
            officeId,
          ]);
          expect(wall.regions.map((r) => r.areaId).sort()).toEqual([...office.areaIds].sort());
          // Late academies are counted inside reach only, and the wall and the overview agree.
          expect(wall.late.count).toBeLessThan(allWall.late.count);
          expect(wall.asOf.lateAcademies).toBe(wall.late.count);
          expect(mine.asOf.lateAcademies).toBe(wall.late.count);
          // The same view asked for by name by an official with the whole jurisdiction.
          await t.signInAs("head_of_licensing");
          const asked = await t.api.getWall({ scope: officeId });
          expect(wall.alerts.top.map((a) => a.id)).toEqual(asked.alerts.top.map((a) => a.id));
          expect(wall.inspectionsToday.map((i) => i.id)).toEqual(
            asked.inspectionsToday.map((i) => i.id),
          );
          expect(wall.emergencies.map((e) => e.id)).toEqual(asked.emergencies.map((e) => e.id));
          expect(wall.inspectionsToday.length).toBeLessThan(allWall.inspectionsToday.length);
        }
        // The offices' late academies add up to the jurisdiction's.
        let late = 0;
        for (const office of (await t.api.getSession()).profile.organisation.offices)
          late += (await t.api.getWall({ scope: office.id })).late.count;
        expect(late).toBe(allWall.late.count);
      });

      it("refuses a section the official's role does not include, whatever the app shows", async () => {
        const t = adapter.make();
        await t.signInAs("call_centre");
        const session = await t.api.getSession();
        expect(session.can.sections).not.toContain("wall");
        expect(session.can.sections).not.toContain("overview");
        await expect(t.api.getWall()).rejects.toSatisfy((e) => isApiError(e, "permission_denied"));
        await expect(t.api.getOverview()).rejects.toSatisfy((e) =>
          isApiError(e, "permission_denied"),
        );
        await t.signInAs("analyst");
        await expect(t.api.getWall()).rejects.toSatisfy((e) => isApiError(e, "permission_denied"));
        expect((await t.api.getOverview()).kpis.academies.total).toBeGreaterThan(0);
      });

      it("gives null for every queue count the official may not see", async () => {
        const t = adapter.make();
        await t.signInAs("analyst");
        const session = await t.api.getSession();
        expect(session.can.sections).not.toContain("alerts");
        expect(session.counts).toEqual({
          alerts: null,
          evidence: null,
          cases: null,
          requests: null,
        });
      });

      it("answers not_found for an office or area outside reach, the same as for one that does not exist", async () => {
        const t = adapter.make();
        await t.signInAs("inspector");
        const session = await t.api.getSession();
        const other = session.profile.organisation.offices.find(
          (o) => !session.reach.officeIds.includes(o.id),
        )!;
        const outside = await t.api.getOverview({ scope: other.id }).catch((e: unknown) => e);
        const missing = await t.api
          .getOverview({ scope: "off_does_not_exist" })
          .catch((e: unknown) => e);
        expect(isApiError(outside, "not_found")).toBe(true);
        expect(isApiError(missing, "not_found")).toBe(true);
        expect((outside as Error).message).toBe((missing as Error).message);
        const wallOutside = await t.api
          .getWall({ scope: other.areaIds[0] })
          .catch((e: unknown) => e);
        const wallMissing = await t.api
          .getWall({ scope: "area_does_not_exist" })
          .catch((e: unknown) => e);
        expect(isApiError(wallOutside, "not_found")).toBe(true);
        expect((wallOutside as Error).message).toBe((wallMissing as Error).message);
        // An area only partly inside reach is outside it: a wider area that also holds another
        // office's areas answers not_found too.
        const mine = session.profile.organisation.offices
          .filter((o) => session.reach.officeIds.includes(o.id))
          .flatMap((o) => o.areaIds);
        const childrenOf = (id: string) =>
          session.profile.areas.filter((a) => a.parentId === id).map((a) => a.id);
        const straddling = session.profile.areas.filter((a) => {
          const kids = childrenOf(a.id);
          return kids.some((k) => mine.includes(k)) && kids.some((k) => !mine.includes(k));
        });
        for (const area of straddling)
          await expect(t.api.getOverview({ scope: area.id })).rejects.toSatisfy((e) =>
            isApiError(e, "not_found"),
          );
      });

      it("honours an office or an area inside reach as a view filter", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        const all = await t.api.getOverview();
        let sum = 0;
        for (const office of profile.organisation.offices) {
          const one = await t.api.getOverview({ scope: office.id });
          expect(one.scope).toBe(office.id);
          sum += one.kpis.academies.total;
        }
        expect(sum).toBe(all.kpis.academies.total);
        const leafLevel = Math.max(...profile.levels.map((l) => l.level));
        let byArea = 0;
        for (const area of profile.areas.filter((a) => a.level === leafLevel))
          byArea += (await t.api.getWall({ scope: area.id })).licensed.of;
        expect(byArea).toBe(all.kpis.academies.total);
      });
    });

    describe("figures agree with each other at every scope", () => {
      it("adds bands up to scored, the histograms to scored and the map's clusters to the bands", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        const scopes = [
          undefined,
          ...profile.organisation.offices.map((o) => o.id),
          ...profile.areas.map((a) => a.id),
        ];
        const wrong: string[] = [];
        for (const scope of scopes) {
          const o = await t.api.getOverview({ scope });
          const w = await t.api.getWall({ scope });
          const bands = o.bands.meets + o.bands.improving + o.bands.below;
          if (bands !== o.bands.scored)
            wrong.push(`${scope}: bands ${bands} ≠ scored ${o.bands.scored}`);
          if (o.kpis.medianScore.scored !== o.bands.scored) wrong.push(`${scope}: kpi scored`);
          for (const office of o.scoresByOffice) {
            const sum = office.histogram.reduce((a, b) => a + b, 0);
            if (sum !== office.scored)
              wrong.push(`${scope}: histogram ${sum} ≠ scored ${office.scored}`);
          }
          for (const band of ["meets", "improving", "below", "provisional"] as const) {
            const clusters = w.regions.reduce((n, r) => n + r.bands[band], 0);
            if (clusters !== w.bands[band])
              wrong.push(`${scope}: clusters ${band} ${clusters} ≠ ${w.bands[band]}`);
          }
          if (w.regions.reduce((n, r) => n + r.academies, 0) !== w.licensed.of)
            wrong.push(`${scope}: academies`);
        }
        expect(wrong).toEqual([]);
      });
    });

    describe("privacy", () => {
      it("never sends a count of children under the profile's floor, at any filter", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        const scopes = [
          undefined,
          ...profile.organisation.offices.map((o) => o.id),
          ...profile.areas.map((a) => a.id),
        ];
        const shown: string[] = [];
        for (const scope of scopes) {
          for (const answer of [
            await t.api.getOverview({ scope }),
            await t.api.getWall({ scope }),
          ]) {
            for (const c of counts(answer))
              if (c.kind === "value" && c.n < profile.minCount)
                shown.push(`${scope}: count ${c.n}`);
            for (const r of rates(answer))
              if (r.kind === "value" && r.base < profile.rateBase)
                shown.push(`${scope}: rate on a base of ${r.base}`);
          }
        }
        expect(shown).toEqual([]);
      });

      it("hides a second cell when exactly one cell of a breakdown is hidden", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        for (const area of profile.areas) {
          const o = await t.api.getOverview({ scope: area.id });
          for (const line of [
            o.byAge.map((a) => a.athletes),
            o.bySport.map((s) => s.athletes),
            [o.byGender.girls, o.byGender.boys],
          ]) {
            const hidden = line.filter((c) => c.kind === "suppressed").length;
            expect(hidden).not.toBe(1);
          }
          // A hidden cell never travels with a rate that would give it back.
          const pairs = [
            ...o.byAge.map((a) => [a.athletes, a.share] as const),
            ...o.bySport.map((s) => [s.athletes, s.share] as const),
            [o.byGender.girls, o.byGender.girlsShare] as const,
            [o.byGender.boys, o.byGender.boysShare] as const,
          ];
          for (const [cell, share] of pairs)
            expect(cell.kind === "suppressed" && share.kind === "value").toBe(false);
        }
      });

      it("carries no field that could hold a child's identity (levels A to C)", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        for (const answer of [
          await t.api.getSession(),
          await t.api.getOverview(),
          await t.api.getWall(),
        ])
          for (const node of walk(answer)) {
            const field = node.path.split(".").pop()!;
            expect(field, node.path).not.toMatch(CHILD_FIELDS);
          }
      });

      it("tells only the safeguarding lead which academy a safeguarding alert is about", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const licensing = (await t.api.getWall()).alerts.top.find(
          (a) => a.signal === "safeguarding_alert",
        )!;
        expect(licensing.restricted).toBe(true);
        expect(licensing.academy).toBeNull();
        expect(licensing.canOpen).toBe(false);
        await t.signInAs("safeguarding_lead");
        const lead = (await t.api.getWall()).alerts.top.find(
          (a) => a.signal === "safeguarding_alert",
        )!;
        expect(lead.restricted).toBe(false);
        expect(lead.academy).not.toBeNull();
      });

      it("gives the Assistant's brief only where the official may use the Assistant", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        expect((await t.api.getOverview()).brief).not.toBeNull();
        await t.signInAs("inspector");
        expect((await t.api.getOverview()).brief).toBeNull();
      });
    });

    describe("small safety counts", () => {
      it("are exact at an office and above, and banded at a single area", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        const whole = await t.api.getOverview();
        expect(whole.safety.concernsRaised30Days.kind).toBe("exact");
        expect(whole.safety.referrals.made.kind).toBe("exact");
        for (const office of profile.organisation.offices) {
          const o = await t.api.getOverview({ scope: office.id });
          expect(o.safety.incidents.total.kind).toBe("exact");
          expect(
            (await t.api.getWall({ scope: office.id })).safeguarding.concernsRaised30Days.kind,
          ).toBe("exact");
        }
        const leafLevel = Math.max(...profile.levels.map((l) => l.level));
        const single = profile.organisation.offices.find((o) => o.areaIds.length > 1)!;
        for (const areaId of single.areaIds) {
          const o = await t.api.getOverview({ scope: areaId });
          const counts = [
            o.safety.concernsRaised30Days,
            o.safety.referrals.made,
            o.safety.emergencyAlertsToday,
            ...Object.values(o.safety.incidents),
          ];
          expect(counts.every((c) => c.kind === "band")).toBe(true);
          const floor = Math.max(6, profile.minCount);
          expect(counts.every((c) => c.kind === "band" && c.floor === floor)).toBe(true);
        }
        expect(profile.areas.some((a) => a.level === leafLevel)).toBe(true);
      });
    });

    describe("map", () => {
      it("shows academies as counts per area that add up, and pins only for branches in view", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const all = await t.api.getMapAcademies();
        expect(all.total).toBe(214);
        expect(all.matching).toBe(214);
        expect(all.areas.reduce((n, a) => n + a.academies, 0)).toBe(214);
        const areaIds = all.areas.map((a) => a.areaId);
        expect(all.branches.every((b) => areaIds.includes(b.areaId))).toBe(true);
        // A filter keeps a part, never more, and the parts add up to what matches.
        const swimming = await t.api.getMapAcademies({ sport: "swimming" });
        expect(swimming.matching).toBe(38);
        expect(swimming.areas.reduce((n, a) => n + a.academies, 0)).toBe(38);
        for (const a of swimming.areas) {
          const before = all.areas.find((x) => x.areaId === a.areaId)!;
          expect(a.academies).toBeLessThanOrEqual(before.academies);
          const bands = a.bands.meets + a.bands.improving + a.bands.below + a.bands.provisional;
          expect(bands).toBeLessThanOrEqual(a.academies);
        }
        await expect(t.api.getMapAcademies({ sport: "chess" as never })).rejects.toSatisfy((e) =>
          isApiError(e, "invalid_argument"),
        );
      });

      it("lists an area's academies lowest band first, in pages, and nothing outside reach", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        const leafLevel = Math.max(...profile.levels.map((l) => l.level));
        const order = ["below", "improving", "provisional", "none", "meets"];
        let named = 0;
        for (const area of profile.areas.filter((a) => a.level === leafLevel)) {
          const page = await t.api.listMapAreaAcademies({ areaId: area.id, limit: 2 });
          const rows = [...page.items];
          let cursor = page.nextCursor;
          while (cursor) {
            const next = await t.api.listMapAreaAcademies({ areaId: area.id, limit: 2, cursor });
            rows.push(...next.items);
            cursor = next.nextCursor;
          }
          expect(new Set(rows.map((r) => r.academy.id)).size).toBe(rows.length);
          expect(page.total).toBeGreaterThanOrEqual(rows.length);
          const ranks = rows.map((r) => order.indexOf(r.band));
          expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
          named += rows.filter((r) => r.areaId === area.id).length;
        }
        // Every named academy of the sample world is listed in its own area once.
        expect(named).toBe(12);
        await expect(t.api.listMapAreaAcademies({ areaId: "area_none" })).rejects.toSatisfy((e) =>
          isApiError(e, "not_found"),
        );
        await expect(
          t.api.listMapAreaAcademies({ areaId: profile.areas[0]!.id, limit: 500 }),
        ).rejects.toSatisfy((e) => isApiError(e, "invalid_argument"));
        await t.signInAs("inspector");
        const session = await t.api.getSession();
        const outside = profile.organisation.offices.find(
          (o) => !session.reach.officeIds.includes(o.id),
        )!;
        await expect(t.api.listMapAreaAcademies({ areaId: outside.areaIds[0]! })).rejects.toSatisfy(
          (e) => isApiError(e, "not_found"),
        );
        const mine = await t.api.getMapAcademies();
        const reach = profile.organisation.offices
          .filter((o) => session.reach.officeIds.includes(o.id))
          .flatMap((o) => o.areaIds);
        expect(mine.areas.every((a) => reach.includes(a.areaId))).toBe(true);
        expect(mine.branches.every((b) => reach.includes(b.areaId))).toBe(true);
        expect(mine.inspections.length).toBeLessThan(4);
      });

      it("draws the heat map from suppressed cells: no value on a hidden cell, in any month or sport", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        const floor = Math.max(6, profile.minCount);
        const first = await t.api.getHeatmap({ metric: "participation" });
        expect(first.cells.length).toBeGreaterThan(20);
        expect(first.months.length).toBe(11);
        const wrong: string[] = [];
        let hiddenSeen = 0;
        for (const sport of [undefined, "swimming", "handball"] as const) {
          for (const month of [first.months[0]!, first.month]) {
            const view = await t.api.getHeatmap({ metric: "participation", sport, month });
            expect(view.hidden).toBe(view.cells.filter((c) => c.state !== "value").length);
            // Per area: never exactly one hidden cell (its total shows).
            const perArea = new Map<string, number>();
            for (const c of view.cells) {
              const d = c.detail!;
              const at = `${sport ?? "all"} ${month} ${c.id}`;
              if (c.state !== "value") {
                hiddenSeen += 1;
                if (c.value !== undefined || c.level !== undefined)
                  wrong.push(`${at}: a hidden cell carries a value`);
                if (c.state !== "noBase" && d.athletes.kind === "value")
                  wrong.push(`${at}: athletes shown`);
                if (d.changePct !== undefined) wrong.push(`${at}: a change on a hidden cell`);
                if (
                  [d.girls, d.boys, ...d.byAge.map((a) => a.athletes)].some(
                    (x) => x.kind === "value",
                  )
                )
                  wrong.push(`${at}: a part of a hidden cell is shown`);
                if (c.state !== "noBase") perArea.set(c.areaId, (perArea.get(c.areaId) ?? 0) + 1);
              } else {
                if (d.athletes.kind !== "value" || d.athletes.n < floor)
                  wrong.push(`${at}: small count shown`);
                const parts = [d.girls, d.boys, ...d.byAge.map((a) => a.athletes)];
                if (parts.some((x) => x.kind === "value" && x.n < floor))
                  wrong.push(`${at}: small part shown`);
                if ([d.girls, d.boys].filter((x) => x.kind === "suppressed").length === 1)
                  wrong.push(`${at}: one of two hidden`);
                if (d.byAge.filter((x) => x.athletes.kind === "suppressed").length === 1)
                  wrong.push(`${at}: one age hidden`);
              }
              if (c.polygon.length !== 7 || c.polygon[0]!.join() !== c.polygon[6]!.join())
                wrong.push(`${at}: outline not closed`);
            }
            for (const [areaId, n] of perArea)
              if (n === 1) wrong.push(`${sport} ${month} ${areaId}: one hidden cell`);
          }
        }
        expect(wrong).toEqual([]);
        // The sample world does hide cells here, so the checks above are not vacuous.
        expect(hiddenSeen).toBeGreaterThan(0);
        await expect(
          t.api.getHeatmap({ metric: "participation", month: "1999-01-01" }),
        ).rejects.toSatisfy((e) => isApiError(e, "invalid_argument"));
      });

      it("keeps the safety layers by area, a month behind, and bands concerns for all but the safeguarding lead", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const incidents = await t.api.getHeatmap({ metric: "incidents", showAs: "cells" });
        expect(incidents.showAs).toBe("areas");
        expect(incidents.cells).toEqual([]);
        expect(incidents.month < (await t.api.getHeatmap({ metric: "participation" })).month).toBe(
          true,
        );
        expect(incidents.nextMonthOn).toBeTruthy();
        for (const a of incidents.areas)
          expect(
            a.incidents!.kind === "value" ? a.value !== undefined : a.value === undefined,
          ).toBe(true);
        expect(incidents.areas.filter((a) => a.state !== "value").length).not.toBe(1);
        const banded = await t.api.getHeatmap({ metric: "safeguarding" });
        expect(
          banded.areas.every((a) => a.concerns!.kind === "band" && a.value === undefined),
        ).toBe(true);
        await t.signInAs("safeguarding_lead");
        const exact = await t.api.getHeatmap({ metric: "safeguarding" });
        expect(exact.areas.every((a) => a.concerns!.kind === "exact")).toBe(true);
      });

      it("works coverage out from venues and estimates, and keeps the licence plan", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const twenty = await t.api.getCoverage({ sport: "swimming", minutes: 20 });
        expect(twenty.licensedAcademies).toBe(38);
        expect(twenty.venues).toHaveLength(38);
        expect(twenty.within).toEqual({ children: 1_523_600, of: 1_620_000, pct: 94 });
        expect(twenty.outside).toEqual({ children: 96_400, places: 22 });
        expect(twenty.gaps.map((g) => g.children)).toEqual([
          11400, 8900, 7600, 6200, 3900, 3600, 3100, 2100,
        ]);
        expect(twenty.gaps.every((g) => g.nearestMinutes > 20)).toBe(true);
        expect(twenty.plan).toBeNull();
        const thirty = await t.api.getCoverage({ sport: "swimming", minutes: 30 });
        expect(thirty.gaps.every((g) => g.nearestMinutes > 30)).toBe(true);
        expect(thirty.outside.children).toBeLessThan(twenty.outside.children);
        expect(thirty.within.pct).toBe(97);
        const ten = await t.api.getCoverage({ sport: "swimming", minutes: 10 });
        expect(ten.within.pct).toBe(86);

        const chosen = twenty.gaps.slice(0, 3).map((g) => g.id);
        const area = await t.api.getCoverageArea({
          sport: "swimming",
          minutes: 20,
          gapIds: chosen,
        });
        expect(area.children).toBe(27_900);
        expect(area.licensedVenues).toBe(0);
        expect(area.athletes.kind).toBe("suppressed");

        const idempotencyKey = key();
        await t.api.saveLicencePlan({ sport: "swimming", gapIds: chosen, idempotencyKey });
        const saved = await t.api.getCoverage({ sport: "swimming", minutes: 20 });
        expect(saved.plan?.gapIds).toEqual(chosen);
        expect(saved.plan?.children).toBe(27_900);
        expect(saved.gaps.filter((g) => g.inPlan).map((g) => g.id)).toEqual(chosen);
        expect(saved.plan?.savedBy.id).toBe((await t.api.getSession()).official.id);
        // A replay of the same key changes nothing, even after the plan was cleared.
        await t.api.saveLicencePlan({ sport: "swimming", gapIds: [], idempotencyKey: key() });
        expect((await t.api.getCoverage({ sport: "swimming", minutes: 20 })).plan).toBeNull();
        await t.api.saveLicencePlan({ sport: "swimming", gapIds: chosen, idempotencyKey });
        expect((await t.api.getCoverage({ sport: "swimming", minutes: 20 })).plan).toBeNull();
        await expect(
          t.api.saveLicencePlan({ sport: "swimming", gapIds: ["gap_none"], idempotencyKey: key() }),
        ).rejects.toSatisfy((e) => isApiError(e, "not_found"));
      });

      it("lets only a role with the capability change the licence plan, and only inside reach", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const all = await t.api.getCoverage({ sport: "swimming", minutes: 20 });
        expect(all.canPlan).toBe(true);
        await t.signInAs("inspector");
        const mine = await t.api.getCoverage({ sport: "swimming", minutes: 20 });
        expect(mine.canPlan).toBe(false);
        expect(mine.gaps.length).toBeLessThan(all.gaps.length);
        expect(mine.within.of).toBeLessThan(all.within.of);
        await expect(
          t.api.saveLicencePlan({
            sport: "swimming",
            gapIds: mine.gaps.map((g) => g.id),
            idempotencyKey: key(),
          }),
        ).rejects.toSatisfy((e) => isApiError(e, "permission_denied"));
        const outside = all.gaps.find((g) => !mine.gaps.some((m) => m.id === g.id))!;
        await expect(
          t.api.getCoverageArea({ sport: "swimming", minutes: 20, gapIds: [outside.id] }),
        ).rejects.toSatisfy((e) => isApiError(e, "not_found"));
        await t.signInAs("call_centre");
        await expect(t.api.getMapAcademies()).rejects.toSatisfy((e) =>
          isApiError(e, "permission_denied"),
        );
        await expect(t.api.getHeatmap({ metric: "participation" })).rejects.toSatisfy((e) =>
          isApiError(e, "permission_denied"),
        );
      });
    });

    describe("entities (drawers)", () => {
      it("answers an academy with its pillars, standing and related things, and no child", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const map = await t.api.getMapAcademies();
        const ids = [...new Set(map.branches.map((b) => b.academy.id))];
        expect(ids.length).toBe(11);
        for (const id of ids) {
          const e = await t.api.getEntity({ kind: "academy", id });
          if (e.kind !== "academy") throw new Error("wrong kind");
          if (e.pillars) {
            expect(e.pillars.reduce((n, p) => n + p.points, 0)).toBe(e.score);
            expect(e.pillars.reduce((n, p) => n + p.weight, 0)).toBe(100);
            expect(e.pillars.every((p) => p.points <= p.weight)).toBe(true);
            // A failed gate puts the academy in the lowest band whatever its score.
            if (e.pillars.some((p) => p.gateFailed)) expect(e.band).toBe("below");
          } else expect(e.score).toBeNull();
          expect(e.incidents12Months.kind).toBe("band");
          for (const node of walk(e))
            expect(node.path.split(".").pop()!, node.path).not.toMatch(CHILD_FIELDS);
          // Everything it relates to opens.
          for (const ref of e.related) expect((await t.api.getEntity(ref)).kind).toBe(ref.kind);
        }
      });

      it("answers an office and an area with figures that match the overview of the same scope", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        for (const office of profile.organisation.offices) {
          const e = await t.api.getEntity({ kind: "office", id: office.id });
          const o = await t.api.getOverview({ scope: office.id });
          if (e.kind !== "office") throw new Error("wrong kind");
          expect(e.figures.academies).toBe(o.kpis.academies.total);
          expect(e.figures.athletes).toEqual(o.kpis.athletes.total);
          expect(e.figures.medianScore).toBe(o.kpis.medianScore.median);
          expect(e.figures.incidents30Days.kind).toBe("exact");
          expect(e.academies.total).toBe(o.kpis.academies.total);
        }
        const area = profile.organisation.offices.find((o) => o.areaIds.length > 1)!.areaIds[0]!;
        const e = await t.api.getEntity({ kind: "area", id: area });
        if (e.kind !== "area") throw new Error("wrong kind");
        expect(e.figures.concerns30Days.kind).toBe("band");
        // An id of the other kind is not found: an office is not an area.
        await expect(
          t.api.getEntity({ kind: "area", id: profile.organisation.offices[0]!.id }),
        ).rejects.toSatisfy((x) => isApiError(x, "not_found"));
      });

      it("answers not_found outside reach or role, the same as for a thing that does not exist", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const wall = await t.api.getWall();
        const safeguarding = wall.alerts.top.find((a) => a.signal === "safeguarding_alert")!;
        const open = wall.alerts.top.find((a) => a.canOpen)!;
        expect((await t.api.getEntity({ kind: "alert", id: open.id })).kind).toBe("alert");
        // Licensing knows the safeguarding alert exists and nothing more.
        const refused = await t.api
          .getEntity({ kind: "alert", id: safeguarding.id })
          .catch((e: unknown) => e);
        const missing = await t.api
          .getEntity({ kind: "alert", id: "alr_none" })
          .catch((e: unknown) => e);
        expect(isApiError(refused, "not_found")).toBe(true);
        expect((refused as Error).message).toBe((missing as Error).message);
        await t.signInAs("safeguarding_lead");
        const forLead = await t.api.getEntity({ kind: "alert", id: safeguarding.id });
        expect(forLead.kind === "alert" && forLead.academy).not.toBeNull();

        await t.signInAs("inspector");
        const session = await t.api.getSession();
        const other = session.profile.organisation.offices.find(
          (o) => !session.reach.officeIds.includes(o.id),
        )!;
        await expect(t.api.getEntity({ kind: "office", id: other.id })).rejects.toSatisfy((e) =>
          isApiError(e, "not_found"),
        );
        await expect(t.api.getEntity({ kind: "area", id: other.areaIds[0]! })).rejects.toSatisfy(
          (e) => isApiError(e, "not_found"),
        );
        await expect(t.api.getEntity({ kind: "academy", id: "aca_none" })).rejects.toSatisfy((e) =>
          isApiError(e, "not_found"),
        );
        // An analyst has no alerts section: an alert is not theirs to open.
        await t.signInAs("analyst");
        await expect(t.api.getEntity({ kind: "alert", id: open.id })).rejects.toSatisfy((e) =>
          isApiError(e, "not_found"),
        );
      });

      it("answers an inspection with its academy, branch and checklist", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const wall = await t.api.getWall();
        for (const i of wall.inspectionsToday) {
          const e = await t.api.getEntity({ kind: "inspection", id: i.id });
          if (e.kind !== "inspection") throw new Error("wrong kind");
          expect(e.academy.id).toBe(i.academy.id);
          expect(e.status).toBe(i.status);
          expect(e.checklist.onFile).toBeLessThanOrEqual(e.checklist.items);
        }
      });
    });

    describe("academies (register, page, scorecard, people)", () => {
      it("lists the register lowest band first, in pages, with filters whose totals add up across offices", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        const all = await t.api.listAcademies();
        expect(all.total).toBe(214);
        expect(all.items).toHaveLength(12);
        expect(all.items[0]!.band).toBe("below");
        expect(all.items.every((r) => r.canOpen)).toBe(true);
        // Pages: every named academy once, the total unchanged.
        const seen: string[] = [];
        let cursor: string | undefined;
        let pages = 0;
        do {
          const page = await t.api.listAcademies({ limit: 5, cursor });
          expect(page.total).toBe(all.total);
          expect(page.items.length).toBeLessThanOrEqual(5);
          seen.push(...page.items.map((r) => r.academy.id));
          cursor = page.nextCursor;
          pages += 1;
        } while (cursor);
        expect(pages).toBe(3);
        expect(seen).toEqual(all.items.map((r) => r.academy.id));
        await expect(t.api.listAcademies({ limit: 0 })).rejects.toSatisfy((e) =>
          isApiError(e, "invalid_argument"),
        );
        await expect(t.api.listAcademies({ cursor: "99" })).rejects.toSatisfy((e) =>
          isApiError(e, "invalid_argument"),
        );

        // The head's figures are the board's, and each one's filter gives the same total.
        const summary = await t.api.getRegisterSummary();
        expect(summary).toMatchObject({
          total: 214,
          licensed: 201,
          expiringIn30Days: 9,
          belowStandard: 16,
          pausedOrSuspended: 2,
          applicants: 7,
        });
        const through = summary.reportsThrough;
        expect(through.academorix + through.portal + through.import).toBe(summary.total);
        for (const figure of summary.figures) {
          const list = await t.api.listAcademies(figure.filter);
          expect(list.total, figure.key).toBe(figure.count);
          // Every row the filter keeps matches it.
          if (figure.filter.band)
            expect(list.items.every((r) => r.band === figure.filter.band)).toBe(true);
        }

        // Totals add up across offices, for the register and for every filter.
        const offices = profile.organisation.offices;
        const filters = [
          {},
          { band: "below" },
          { band: "provisional" },
          { licenceStatus: "any_licensed" },
          { licenceStatus: "expiring" },
          { licenceStatus: "applicant" },
          { sport: "swimming" },
          { reportsThrough: "portal" },
        ] as const;
        for (const filter of filters) {
          const whole = await t.api.listAcademies(filter);
          let sum = 0;
          for (const office of offices)
            sum += (await t.api.listAcademies({ ...filter, scope: office.id })).total;
          expect(sum, JSON.stringify(filter)).toBe(whole.total);
        }
        let licensed = 0;
        for (const office of offices)
          licensed += (await t.api.getRegisterSummary({ scope: office.id })).licensed;
        expect(licensed).toBe(summary.licensed);

        // A search finds a named academy by part of its name or of its licence number.
        const one = all.items.find((r) => r.licence.status === "expiring")!;
        const byNumber = await t.api.listAcademies({ q: one.licence.number.slice(-6) });
        expect(byNumber.items.map((r) => r.academy.id)).toEqual([one.academy.id]);
        expect(byNumber.total).toBe(1);
      });

      it("cuts the register to reach and answers not_found for an academy outside it", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const everyone = (await t.api.listAcademies()).items;
        await t.signInAs("inspector");
        const session = await t.api.getSession();
        const mine = session.profile.organisation.offices
          .filter((o) => session.reach.officeIds.includes(o.id))
          .flatMap((o) => o.areaIds);
        const list = await t.api.listAcademies();
        expect(list.total).toBeLessThan(214);
        expect(list.items.length).toBeGreaterThan(0);
        for (const row of list.items) {
          const page = await t.api.getAcademy({ academyId: row.academy.id });
          expect(page.areaIds.some((id) => mine.includes(id))).toBe(true);
        }
        const outside = everyone.find(
          (r) => !list.items.some((x) => x.academy.id === r.academy.id),
        )!;
        const other = session.profile.organisation.offices.find(
          (o) => !session.reach.officeIds.includes(o.id),
        )!;
        const missing = await t.api.getAcademy({ academyId: "aca_none" }).catch((e: unknown) => e);
        expect(isApiError(missing, "not_found")).toBe(true);
        const calls = [
          () => t.api.getAcademy({ academyId: outside.academy.id }),
          () => t.api.getScorecard({ academyId: outside.academy.id }),
          () => t.api.listAcademyStaff({ academyId: outside.academy.id }),
          () => t.api.listAcademies({ scope: other.id }),
          () => t.api.getRegisterSummary({ scope: other.id }),
        ];
        for (const call of calls) {
          const refused = await call().catch((e: unknown) => e);
          expect(isApiError(refused, "not_found")).toBe(true);
          expect((refused as Error).message).toBe((missing as Error).message);
        }
      });

      it("answers an academy's page with its licence, requirements, staff, branches and visits", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const rows = (await t.api.listAcademies()).items;
        for (const row of rows) {
          const page = await t.api.getAcademy({ academyId: row.academy.id });
          const r = page.requirements;
          expect(r.approved + r.needsAcademy + r.inReview + r.notYet).toBe(r.total);
          expect(page.branches.length).toBeGreaterThan(0);
          expect(page.band).toBe(row.band);
          expect(page.licence.number).toBe(row.licence.number);
          if (page.licence.history.length)
            expect(page.licence.history[page.licence.history.length - 1]!.kind).toBe("first_issue");
          if (page.staff)
            expect(page.staff.fullyVerified + page.staff.notVerified).toBe(page.staff.total);
          // Everything the activity opens is there.
          for (const entry of page.activity)
            if (entry.opens)
              expect((await t.api.getEntity(entry.opens)).kind).toBe(entry.opens.kind);
        }
        // The board's own academy.
        const first = rows.find((r) => r.score === 86)!;
        const page = await t.api.getAcademy({ academyId: first.academy.id });
        expect(page.requirements).toMatchObject({
          total: 28,
          approved: 26,
          needsAcademy: 1,
          inReview: 1,
        });
        expect(page.staff).toMatchObject({
          total: 14,
          fullyVerified: 11,
          expiring: 2,
          notVerified: 3,
        });
        expect(page.licence).toMatchObject({ validFrom: "2026-07-01", validTo: "2027-06-30" });
        expect(page.licence.history.filter((h) => h.kind === "renewal")).toHaveLength(3);
        expect(page.licence.conditions).toEqual([]);
        expect(page.branches.map((b) => b.premises.status)).toEqual([
          "approved",
          "approved",
          "in_review",
        ]);
        expect(page.lastInspection).toMatchObject({ date: "2026-06-03", findings: { minor: 1 } });
        expect(page.nextInspection).toMatchObject({
          date: "2026-11-18",
          time: "10:00",
          checklist: { items: 32, onFile: 18 },
        });
        expect(page.scoreHistory.map((m) => m.score)).toEqual([79, 81, 82, 84, 87, 86]);
        expect(page.counts).toEqual({ inspections: 6, openFindings: 0, cases: 0 });
        expect(page.can).toEqual({ planInspection: true, requestRecords: true, openCase: true });
        // The paused academy carries its measure and the case it comes from.
        const paused = rows.find((r) => r.licence.status === "paused")!;
        const pausedPage = await t.api.getAcademy({ academyId: paused.academy.id });
        expect(pausedPage.licence.measure).toMatchObject({
          kind: "pause_new_members",
          until: "2027-02-14",
          appealInProgress: true,
        });
        expect(pausedPage.licence.measure!.caseId).toMatch(/-2026-027$/);
        // A role without the cases section learns no case from the page.
        await t.signInAs("safeguarding_lead");
        const forLead = await t.api.getAcademy({ academyId: paused.academy.id });
        expect(forLead.counts.cases).toBeNull();
        expect(forLead.licence.measure!.caseId).toBeUndefined();
        expect(forLead.can).toEqual({
          planInspection: false,
          requestRecords: false,
          openCase: false,
        });
      });

      it("gives scorecards that add up, with a failed gate first and no number for a provisional academy", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const rows = (await t.api.listAcademies()).items;
        let withGate = 0;
        let provisional = 0;
        for (const row of rows) {
          const card = await t.api.getScorecard({ academyId: row.academy.id });
          expect(card.pack).toEqual({
            version: "3",
            inForceFrom: "2026-09-01",
            standards: 28,
            gates: 6,
          });
          if (!card.pillars) {
            expect(card.score).toBeNull();
            if (card.band === "provisional") {
              provisional += 1;
              expect(card.provisional!.pillars).toHaveLength(7);
              expect(card.provisional!.scoreOn > card.provisional!.linkedOn).toBe(true);
            } else expect(card.provisional).toBeUndefined();
            continue;
          }
          // Points add up to the score, weights to 100, standards to their pillar.
          expect(card.pillars.reduce((n, p) => n + p.points, 0)).toBe(card.score);
          expect(card.pillars.reduce((n, p) => n + p.weight, 0)).toBe(100);
          expect(card.pillars.flatMap((p) => p.standards)).toHaveLength(28);
          expect(card.pillars.flatMap((p) => p.standards).filter((s) => s.gate)).toHaveLength(6);
          for (const pillar of card.pillars) {
            expect(
              pillar.standards.reduce((n, s) => n + s.points, 0),
              pillar.key,
            ).toBe(pillar.points);
            expect(
              pillar.standards.reduce((n, s) => n + s.weight, 0),
              pillar.key,
            ).toBe(pillar.weight);
            expect(pillar.why.lost).toBe(pillar.weight - pillar.points);
            expect(pillar.why.reasons.reduce((n, r) => n + r.lost, 0)).toBe(pillar.why.lost);
            for (const s of pillar.standards) {
              expect(s.points).toBeGreaterThanOrEqual(0);
              expect(s.points).toBeLessThanOrEqual(s.weight);
              expect(Boolean(s.whatWouldRaise)).toBe(s.points < s.weight);
              if (s.whatWouldRaise) expect(s.whatWouldRaise.points).toBe(s.weight - s.points);
              if (s.gateFailed) expect(s.gate && s.points === 0).toBe(true);
            }
          }
          expect(card.history[card.history.length - 1]!.score).toBe(card.score);
          expect(card.history.find((m) => m.packChange)?.month).toBe("2026-09-01");
          // A failed gate means the lowest band, and its pillar comes first.
          const failed = card.pillars.some((p) => p.gateFailed);
          expect(Boolean(card.failedGate)).toBe(failed);
          if (failed) {
            withGate += 1;
            expect(card.band).toBe("below");
            expect(card.pillars[0]!.gateFailed).toBe(true);
            expect(card.pillars[0]!.standards.some((s) => s.gateFailed)).toBe(true);
            expect(card.failedGate!.caseId).toMatch(/-2026-027$/);
            expect(card.failedGate!.ifResolved).toEqual({ score: 53, band: "improving" });
          }
          // The drawer shows the same pillars.
          const e = await t.api.getEntity({ kind: "academy", id: row.academy.id });
          if (e.kind !== "academy") throw new Error("wrong kind");
          for (const p of e.pillars!)
            expect(card.pillars.find((x) => x.key === p.key)).toMatchObject(p);
        }
        expect(withGate).toBe(1);
        expect(provisional).toBe(2);
        const first = await t.api.getScorecard({
          academyId: rows.find((r) => r.score === 86)!.academy.id,
        });
        expect(first.history.map((m) => m.score)).toEqual([79, 81, 82, 84, 87, 86]);
        expect(first.change).toEqual({ points: -1, pillar: "family" });
        expect(first.pillars!.map((p) => p.points)).toEqual([14, 17, 19, 13, 8, 8, 7]);
        const people = first.pillars!.find((p) => p.key === "people")!;
        expect(people.standards.map((s) => s.points)).toEqual([6, 4, 2, 3, 2]);
        expect(people.standards[2]).toMatchObject({
          value: { kind: "of", met: 13, of: 14, unit: "staff" },
          whatWouldRaise: { points: 2 },
        });
      });

      it("bands an academy's safeguarding count on its scorecard for everyone but the safeguarding lead", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const id = (await t.api.listAcademies()).items.find((r) => r.score === 86)!.academy.id;
        const triage = async () =>
          (await t.api.getScorecard({ academyId: id })).pillars!.find(
            (p) => p.key === "safeguarding",
          )!;
        const forLicensing = await triage();
        expect(forLicensing.why.askOfficial).toBeTruthy();
        const banded = forLicensing.standards.find((s) => s.safety)!;
        expect(banded.safety!.kind).toBe("band");
        expect(banded.value).toEqual({ kind: "rate", rate: { kind: "tooFew" } });
        await t.signInAs("safeguarding_lead");
        const forLead = await triage();
        expect(forLead.why.askOfficial).toBeUndefined();
        expect(forLead.standards.find((s) => s.safety)!.safety!.kind).toBe("exact");
      });

      it("names an academy's staff as adults with credential statuses and masked references only", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const rows = (await t.api.listAcademies()).items;
        const statuses = [
          "valid",
          "expiring",
          "expired",
          "missing",
          "in_review",
          "unverified",
          "not_required",
        ];
        for (const row of rows) {
          const staff = await t.api.listAcademyStaff({ academyId: row.academy.id });
          const page = await t.api.getAcademy({ academyId: row.academy.id });
          expect(staff.total).toBe(page.staff?.total ?? 0);
          expect(staff.items.length).toBeLessThanOrEqual(staff.total);
          // Under the rate base a share is never shown, only the counts.
          if (staff.total < 20) expect(staff.summary.verifiedShare.kind).toBe("tooFew");
          for (const m of staff.items) {
            expect(m.name.en).toBeTruthy();
            expect(m.initials).toMatch(/^[A-Z]{2}$/);
            for (const c of Object.values(m.credentials)) {
              expect(statuses).toContain(c.status);
              if (c.maskedReference) expect(c.maskedReference).toMatch(/^[A-Z0-9]{4}$/);
            }
          }
          // Not verified first.
          const order = staff.items.map((m) => m.fullyVerified);
          expect(order).toEqual([...order].sort((x, y) => Number(x) - Number(y)));
          for (const node of walk(staff))
            expect(node.path.split(".").pop()!, node.path).not.toMatch(CHILD_FIELDS);
        }
        const first = await t.api.listAcademyStaff({
          academyId: rows.find((r) => r.score === 86)!.academy.id,
        });
        expect(first.items).toHaveLength(14);
        expect(first.summary).toMatchObject({
          total: 14,
          fullyVerified: 11,
          expiring: 2,
          notVerified: 3,
          coaches: 10,
          onCoachRegister: 9,
          inGrace: 1,
        });
        expect(first.items.filter((m) => !m.fullyVerified)).toHaveLength(3);
        const expired = first.items.find((m) => m.credentials.first_aid.status === "expired")!;
        expect(expired.credentials.first_aid).toMatchObject({
          date: "2026-11-09",
          maskedReference: "4K8P",
        });
      });
    });

    describe("inspections (calendar, plan, risk)", () => {
      const MONTH = { from: "2026-11-01", to: "2026-11-30" };
      /** A weekday with nothing planned in the sample world. */
      const FREE_DAY = "2026-11-20";

      it("lists the month's visits with the board's counts, adding up across offices", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        const month = await t.api.listInspections(MONTH);
        expect(month.summary).toEqual({ total: 23, done: 14, today: 4, unannounced: 5 });
        expect(month.items).toHaveLength(23);
        expect(month.items.every((i) => /^[A-Z]+-2026-0\d{3}$/.test(i.number))).toBe(true);
        expect(new Set(month.items.map((i) => i.id)).size).toBe(23);
        const dates = month.items.map((i) => `${i.date} ${i.time}`);
        expect(dates).toEqual([...dates].sort());
        // Today's four are the wall's and the overview's.
        const wall = await t.api.getWall();
        expect(month.items.filter((i) => i.date === month.today).map((i) => i.id)).toEqual(
          wall.inspectionsToday.map((i) => i.id),
        );
        const overview = await t.api.getOverview();
        expect(overview.inspections).toMatchObject({
          thisMonth: 23,
          done: 14,
          today: 4,
          unannounced: 5,
        });
        // The planned visit and the one done with a finding.
        expect(month.items.find((i) => i.date === "2026-11-18")).toMatchObject({
          time: "10:00",
          kind: "planned",
          status: "planned",
        });
        expect(
          month.items.find((i) => i.date === "2026-11-10" && i.time === "10:00"),
        ).toMatchObject({
          status: "done",
          findings: { minor: 1 },
        });
        // Two things to sort out: an inspector on leave and a clash.
        expect(month.problems.map((p) => p.kind).sort()).toEqual(["clash", "inspector_on_leave"]);
        expect(month.inspectors.reduce((n, i) => n + i.visits, 0)).toBe(23);
        // Each office's calendar is its overview's count, and they add up.
        let total = 0;
        for (const office of profile.organisation.offices) {
          const own = await t.api.listInspections({ ...MONTH, scope: office.id });
          const o = await t.api.getOverview({ scope: office.id });
          expect(own.summary).toEqual({
            total: o.inspections.thisMonth,
            done: o.inspections.done,
            today: o.inspections.today,
            unannounced: o.inspections.unannounced,
          });
          expect(own.items.every((i) => i.officeId === office.id)).toBe(true);
          total += own.summary.total;
        }
        expect(total).toBe(23);
        // Filters keep the summary of the whole period.
        const one = month.inspectors[0]!;
        const theirs = await t.api.listInspections({ ...MONTH, inspectorId: one.inspector.id });
        expect(theirs.items.every((i) => i.inspector.id === one.inspector.id)).toBe(true);
        expect(theirs.summary.total).toBe(23);
        const unannounced = await t.api.listInspections({ ...MONTH, kind: "unannounced" });
        expect(unannounced.items).toHaveLength(5);
        await expect(
          t.api.listInspections({ from: "2026-11-30", to: "2026-11-01" }),
        ).rejects.toSatisfy((e) => isApiError(e, "invalid_argument"));
        // Every listed visit opens as a drawer.
        for (const i of month.items) {
          const e = await t.api.getEntity({ kind: "inspection", id: i.id });
          expect(e.kind === "inspection" && e.number).toBe(i.number);
        }
      });

      it("cuts the calendar and the risk list to reach, and refuses a role without the section", async () => {
        const t = adapter.make();
        await t.signInAs("inspector");
        const session = await t.api.getSession();
        const month = await t.api.listInspections(MONTH);
        expect(month.items.length).toBeGreaterThan(0);
        expect(month.items.length).toBeLessThan(23);
        expect(month.items.every((i) => session.reach.officeIds.includes(i.officeId))).toBe(true);
        const risk = await t.api.getRiskList();
        expect(risk.every((r) => session.reach.officeIds.includes(r.officeId))).toBe(true);
        const other = session.profile.organisation.offices.find(
          (o) => !session.reach.officeIds.includes(o.id),
        )!;
        const missing = await t.api
          .listInspections({ ...MONTH, scope: "off_none" })
          .catch((e: unknown) => e);
        for (const call of [
          () => t.api.listInspections({ ...MONTH, scope: other.id }),
          () => t.api.getRiskList({ scope: other.id }),
        ]) {
          const refused = await call().catch((e: unknown) => e);
          expect(isApiError(refused, "not_found")).toBe(true);
          expect((refused as Error).message).toBe((missing as Error).message);
        }
        await t.signInAs("chairman");
        await expect(t.api.listInspections(MONTH)).rejects.toSatisfy((e) =>
          isApiError(e, "permission_denied"),
        );
        await expect(t.api.getRiskList()).rejects.toSatisfy((e) =>
          isApiError(e, "permission_denied"),
        );
      });

      it("orders academies due by risk as the board does", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const risk = await t.api.getRiskList();
        expect(risk.slice(0, 3).map((r) => r.academy.id)).toEqual([
          "aca_falcons",
          "aca_karate",
          "aca_volleyball",
        ]);
        expect(risk.slice(0, 3).every((r) => r.level === "high" && r.reasons.length > 0)).toBe(
          true,
        );
        expect(risk[0]!.next).toMatchObject({ time: "17:30" });
        expect(risk[1]).toMatchObject({ lastInspected: "2026-10-21", next: null, canPlan: true });
        expect(risk[2]).toMatchObject({ lastInspected: "2026-03-12", next: null });
      });

      it("gives the plan drawer its branches, inspectors, kinds and checklist", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const rows = (await t.api.listAcademies()).items;
        const first = rows.find((r) => r.score === 86)!;
        const options = await t.api.getInspectionPlanOptions({ academyId: first.academy.id });
        expect(options.checklist).toEqual({ packVersion: "3", items: 32, onFile: 18, onSite: 14 });
        expect(options.kinds.map((k) => k.kind)).toEqual([
          "planned",
          "unannounced",
          "follow_up",
          "thematic",
        ]);
        expect(options.kinds.find((k) => k.kind === "unannounced")).toMatchObject({
          noticeToAcademy: false,
          noticeWorkingDays: 0,
        });
        expect(options.branches).toHaveLength(3);
        expect(options.branches[0]!.planned).toMatchObject({ date: "2026-11-18" });
        expect(options.branches[2]).toMatchObject({ lastInspected: null, planned: null });
        expect(options.branches[2]!.closedOn.map((c) => c.date)).toEqual(["2026-11-26"]);
        expect(options.inspectors.length).toBeGreaterThan(0);
        expect(
          options.inspectors.every((i) => i.visits.every((v) => v.date >= options.today)),
        ).toBe(true);
        // An inspector away on some days says so.
        const all = (
          await Promise.all(
            rows.map((r) =>
              r.canPlanInspection
                ? t.api.getInspectionPlanOptions({ academyId: r.academy.id })
                : null,
            ),
          )
        ).filter((o) => o !== null);
        expect(all.some((o) => o.inspectors.some((i) => i.leave.length > 0))).toBe(true);
        // The paused academy: planning stays possible, with its measure and open finding.
        const paused = rows.find((r) => r.licence.status === "paused")!;
        const forPaused = await t.api.getInspectionPlanOptions({ academyId: paused.academy.id });
        expect(forPaused.standing.measure).toMatchObject({
          kind: "pause_new_members",
          until: "2027-02-14",
        });
        expect(forPaused.standing.appealDecisionDue).toBe("2026-12-06");
        expect(forPaused.openFindings).toMatchObject([{ severity: "critical", count: 1 }]);
      });

      it("refuses to plan without the capability, outside reach, in the past or when the inspector is busy", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const rows = (await t.api.listAcademies()).items;
        const month = await t.api.listInspections(MONTH);
        const first = rows.find((r) => r.score === 86)!;
        const options = await t.api.getInspectionPlanOptions({ academyId: first.academy.id });
        const good = {
          academyId: first.academy.id,
          branchId: options.branches[0]!.id,
          kind: "planned" as const,
          date: FREE_DAY,
          time: "09:00",
          inspectorId: options.inspectors[0]!.inspector.id,
        };
        const refusedWith = async (input: typeof good, code: string, reason?: string) => {
          const e = await t.api
            .planInspection({ ...input, idempotencyKey: key() })
            .catch((x: unknown) => x);
          expect(isApiError(e), JSON.stringify(input)).toBe(true);
          expect((e as { code: string }).code).toBe(code);
          if (reason) expect((e as { reason?: string }).reason).toBe(reason);
        };
        await refusedWith({ ...good, date: "2026-11-13" }, "invalid_argument");
        await refusedWith({ ...good, date: month.today, time: "08:00" }, "invalid_argument");
        await refusedWith({ ...good, branchId: "br_none" }, "invalid_argument");
        await refusedWith({ ...good, inspectorId: "ofc_none" }, "invalid_argument");
        await refusedWith({ ...good, academyId: "aca_none" }, "not_found");
        // The inspector already has a visit at that time, or is away that day.
        const taken = month.items.find((i) => i.status === "planned" && !i.problem)!;
        await refusedWith(
          { ...good, date: taken.date, time: taken.time, inspectorId: taken.inspector.id },
          "failed_precondition",
          "inspector_busy",
        );
        const away = month.inspectors.find((i) => i.leave.length > 0)!;
        const theirs = rows.find(
          (r) => r.canPlanInspection && away.officeIds.includes(r.officeId),
        )!;
        const theirOptions = await t.api.getInspectionPlanOptions({ academyId: theirs.academy.id });
        await refusedWith(
          {
            ...good,
            academyId: theirs.academy.id,
            branchId: theirOptions.branches[0]!.id,
            date: away.leave[0]!.from,
            inspectorId: away.inspector.id,
          },
          "failed_precondition",
          "inspector_on_leave",
        );
        // An applicant is not planned from here.
        const applicant = rows.find((r) => r.licence.status === "applicant")!;
        expect(applicant.canPlanInspection).toBe(false);
        // Nothing was added by any refusal.
        expect((await t.api.listInspections(MONTH)).summary.total).toBe(23);

        // An inspector cannot plan for an academy outside their reach: not_found, as for no academy.
        await t.signInAs("inspector");
        const session = await t.api.getSession();
        const outside = rows.find(
          (r) => !session.reach.officeIds.includes(r.officeId) && r.sports.length === 1,
        )!;
        await refusedWith({ ...good, academyId: outside.academy.id }, "not_found");
        await expect(
          t.api.getInspectionPlanOptions({ academyId: outside.academy.id }),
        ).rejects.toSatisfy((e) => isApiError(e, "not_found"));
        // A role without the capability is refused whatever it asks for.
        for (const role of ["chairman", "safeguarding_lead", "analyst"]) {
          await t.signInAs(role);
          await refusedWith(good, "permission_denied");
          await expect(
            t.api.getInspectionPlanOptions({ academyId: first.academy.id }),
          ).rejects.toSatisfy((e) => isApiError(e, "permission_denied"));
        }
      });

      it("plans a visit once, however often the same key is sent, and shows it everywhere", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const risk = await t.api.getRiskList();
        const target = risk.find((r) => r.next === null && r.canPlan)!;
        const options = await t.api.getInspectionPlanOptions({ academyId: target.academy.id });
        const branch = options.branches[0]!;
        const before = {
          overview: await t.api.getOverview(),
          office: await t.api.getEntity({ kind: "office", id: branch.officeId }),
          map: await t.api.getMapAcademies(),
        };
        const input = {
          academyId: target.academy.id,
          branchId: branch.id,
          kind: "follow_up" as const,
          date: FREE_DAY,
          time: "14:00",
          inspectorId: options.inspectors[0]!.inspector.id,
          idempotencyKey: key(),
        };
        const planned = await t.api.planInspection(input);
        const replay = await t.api.planInspection(input);
        expect(replay).toEqual(planned);
        expect(planned.inspection).toMatchObject({
          date: FREE_DAY,
          time: "14:00",
          status: "planned",
        });
        expect(planned.inspection.number).toMatch(/^[A-Z]+-2026-0\d{3}$/);
        expect(planned.noticeToAcademy).toBe(true);
        // Told two working days before a follow-up.
        expect(planned.academyToldOn).toBe("2026-11-18");
        // A measure is in force there: planning is allowed, flagged and added to its case.
        expect(planned.measureInForce).toBe(true);
        expect(planned.addedToCaseId).toMatch(/-2026-027$/);

        // The second call added nothing.
        const month = await t.api.listInspections(MONTH);
        expect(month.summary).toEqual({ total: 24, done: 14, today: 4, unannounced: 5 });
        expect(month.items.filter((i) => i.id === planned.inspection.id)).toHaveLength(1);
        expect(month.items.find((i) => i.id === planned.inspection.id)!.plannedBy).toBeTruthy();
        // The overview, the map and the office count it.
        const after = await t.api.getOverview();
        expect(after.inspections.thisMonth).toBe(before.overview.inspections.thisMonth + 1);
        const office = await t.api.getEntity({ kind: "office", id: branch.officeId });
        if (office.kind !== "office" || before.office.kind !== "office")
          throw new Error("wrong kind");
        expect(office.figures.inspectionsDue).toBe(before.office.figures.inspectionsDue + 1);
        const due = (m: typeof before.map) => m.areas.reduce((n, a) => n + a.inspectionsDue, 0);
        expect(due(await t.api.getMapAcademies())).toBe(due(before.map) + 1);
        // The academy's page, its drawer and the risk list show it as the next visit.
        const page = await t.api.getAcademy({ academyId: target.academy.id });
        expect(page.nextInspection).toMatchObject({ id: planned.inspection.id, date: FREE_DAY });
        expect(page.activity.some((a) => a.opens?.id === planned.inspection.id)).toBe(true);
        const drawer = await t.api.getEntity({ kind: "academy", id: target.academy.id });
        if (drawer.kind !== "academy") throw new Error("wrong kind");
        expect(drawer.nextInspection).toMatchObject({ id: planned.inspection.id });
        expect(drawer.related).toContainEqual({ kind: "inspection", id: planned.inspection.id });
        const visit = await t.api.getEntity({ kind: "inspection", id: planned.inspection.id });
        expect(visit).toMatchObject({ kind: "inspection", status: "planned", date: FREE_DAY });
        const row = (await t.api.getRiskList()).find((r) => r.academy.id === target.academy.id)!;
        expect(row.next).toMatchObject({ id: planned.inspection.id });
        // The inspector is now busy at that time.
        await expect(
          t.api.planInspection({ ...input, time: "15:00", idempotencyKey: key() }),
        ).rejects.toSatisfy(
          (e) => isApiError(e, "failed_precondition") && e.reason === "inspector_busy",
        );
        expect((await t.api.listInspections(MONTH)).summary.total).toBe(24);
      });

      it("keeps an unannounced visit from everyone who does not plan inspections until it happens", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const risk = await t.api.getRiskList();
        const target = risk.filter((r) => r.next === null && r.canPlan)[1]!;
        const options = await t.api.getInspectionPlanOptions({ academyId: target.academy.id });
        const planned = await t.api.planInspection({
          academyId: target.academy.id,
          branchId: options.branches[0]!.id,
          kind: "unannounced",
          date: "2026-11-18",
          time: "10:00",
          inspectorId: options.inspectors[0]!.inspector.id,
          idempotencyKey: key(),
        });
        expect(planned.noticeToAcademy).toBe(false);
        expect(planned.academyToldOn).toBeUndefined();
        expect(planned.inspection.noticeToAcademy).toBe(false);
        const month = await t.api.listInspections(MONTH);
        expect(month.summary).toMatchObject({ total: 24, unannounced: 6 });
        expect((await t.api.getOverview()).inspections.unannounced).toBe(6);
        const id = planned.inspection.id;
        expect((await t.api.getEntity({ kind: "inspection", id })).kind).toBe("inspection");
        // The safeguarding lead does not plan inspections: the visit does not exist for them.
        await t.signInAs("safeguarding_lead");
        const missing = await t.api
          .getEntity({ kind: "inspection", id: "ins_none" })
          .catch((e: unknown) => e);
        const hidden = await t.api.getEntity({ kind: "inspection", id }).catch((e: unknown) => e);
        expect(isApiError(hidden, "not_found")).toBe(true);
        expect((hidden as Error).message).toBe((missing as Error).message);
        const drawer = await t.api.getEntity({ kind: "academy", id: target.academy.id });
        if (drawer.kind !== "academy") throw new Error("wrong kind");
        expect(drawer.nextInspection).toBeNull();
        expect(drawer.related).not.toContainEqual({ kind: "inspection", id });
        const page = await t.api.getAcademy({ academyId: target.academy.id });
        expect(page.nextInspection).toBeNull();
        expect(page.activity.some((a) => a.opens?.id === id)).toBe(false);
        expect(page.branches.every((b) => b.nextInspection === null)).toBe(true);
      });
    });

    describe("cases (list, timeline, steps)", () => {
      const REASON = "The corrective period ended and nothing reached us.";
      const openCases = async (api: OversightApi) => (await api.listCases()).items;

      it("lists cases with the board's counts, adding up across offices and agreeing with the overview", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const session = await t.api.getSession();
        const list = await t.api.listCases();
        expect(list.summary).toEqual({
          open: 14,
          byStep: { notice: 6, warning: 4, fine_reference: 2, measure: 2 },
          appeals: 1,
          measuresInForce: 2,
          closedThisYear: 31,
        });
        expect(list.total).toBe(14);
        expect(list.canIssueSteps).toBe(true);
        expect(list.items.length).toBeGreaterThanOrEqual(2);
        expect(
          list.items.every((c) => /^[A-Z]+-2026-\d{3}$/.test(c.id) && c.step !== "closed"),
        ).toBe(true);
        const ids = list.items.map((c) => c.id);
        expect(ids).toEqual([...ids].sort());
        const flagship = list.items.find((c) => c.id.endsWith("-2026-027"))!;
        expect(flagship).toMatchObject({
          academy: { id: "aca_karate" },
          standardKey: "people.background_check",
          gate: true,
          origin: "finding",
          opened: "2026-10-21",
          step: "appeal",
          ladderStep: "measure",
          measure: { kind: "pause_new_members", until: "2027-02-14" },
          appeal: { status: "in_progress", decisionDue: "2026-12-06" },
          nextDeadline: { kind: "appeal_decision", date: "2026-12-06", passed: false },
        });
        expect(list.items.find((c) => c.id.endsWith("-2026-031"))).toMatchObject({
          academy: { id: "aca_falcons" },
          standardKey: "health_safety.sessions_within_ratio",
          ladderStep: "warning",
          nextDeadline: { passed: true },
        });
        // The rail's badge, the wall and the overview count the same cases.
        expect(session.counts.cases).toBe(14);
        expect((await t.api.getOverview()).cases).toMatchObject({
          open: 14,
          notice: 6,
          appeals: 1,
        });
        expect((await t.api.getWall()).cases).toEqual({ open: 14, appeals: 1 });
        // Filters by step.
        for (const step of ["notice", "warning", "fine_reference", "measure"] as const) {
          const part = await t.api.listCases({ step });
          expect(part.total, step).toBe(list.summary.byStep[step]);
          expect(part.items.every((c) => c.ladderStep === step)).toBe(true);
        }
        const closed = await t.api.listCases({ step: "closed" });
        expect(closed.total).toBe(31);
        expect(closed.items.length).toBeGreaterThan(0);
        expect(closed.items.every((c) => c.step === "closed" && c.nextDeadline === null)).toBe(
          true,
        );
        const mine = await t.api.listCases({ ownerId: session.official.id });
        expect(mine.items.every((c) => c.owner.id === session.official.id)).toBe(true);
        expect(mine.total).toBe(mine.items.length);
        // Pages.
        const page = await t.api.listCases({ limit: 2 });
        expect(page.items).toHaveLength(2);
        expect(page.nextCursor).toBeTruthy();
        const next = await t.api.listCases({ limit: 2, cursor: page.nextCursor });
        expect(next.items[0]!.id).toBe(list.items[2]!.id);
        await expect(t.api.listCases({ limit: 101 })).rejects.toSatisfy((e) =>
          isApiError(e, "invalid_argument"),
        );
        // Offices add up, and each agrees with its own overview.
        let open = 0;
        let closedThisYear = 0;
        for (const office of session.profile.organisation.offices) {
          const own = await t.api.listCases({ scope: office.id });
          expect(own.total).toBe(own.summary.open);
          expect(own.summary.open).toBe((await t.api.getOverview({ scope: office.id })).cases.open);
          expect(own.items.every((c) => c.officeId === office.id)).toBe(true);
          open += own.summary.open;
          closedThisYear += own.summary.closedThisYear;
        }
        expect(open).toBe(14);
        expect(closedThisYear).toBe(31);
      });

      it("answers the board's case entry by entry, with the fine as a reference in minor units", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        const id = (await openCases(t.api)).find((c) => c.id.endsWith("-2026-027"))!.id;
        const c = await t.api.getCase({ caseId: id });
        expect(c.timeline.map((e) => [e.at.slice(0, 16), e.kind])).toEqual([
          ["2026-10-21T10:20", "finding"],
          ["2026-10-21T11:40", "opened"],
          ["2026-10-22T09:00", "notice"],
          ["2026-10-29T14:00", "recheck"],
          ["2026-11-04T10:15", "measure"],
          ["2026-11-04T10:40", "fine_reference"],
          ["2026-11-06T13:02", "appeal"],
          ["2026-11-07T08:15", "evidence"],
          ["2026-11-09T09:30", "committee"],
        ]);
        const by = (kind: string) => c.timeline.find((e) => e.kind === kind)!;
        const inspector = by("opened").by;
        expect(c.openedBy.id).toBe(inspector.kind === "official" ? inspector.official.id : "");
        expect(c.openedFromInspection!.number).toMatch(/-2026-0311$/);
        expect(
          (await t.api.getEntity({ kind: "inspection", id: c.openedFromInspection!.id })).kind,
        ).toBe("inspection");
        // The measure: issued by the head of licensing, approved by another official.
        const measure = by("measure");
        expect(measure.measure).toEqual({ kind: "pause_new_members", until: "2027-02-14" });
        expect(measure.by).toMatchObject({ kind: "official", official: { id: c.owner.id } });
        expect(measure.approvedBy!.id).not.toBe(c.owner.id);
        expect(measure.documents).toMatchObject([{ kind: "measure_decision" }]);
        // The fine: a reference, an amount in integer minor units, the authority's currency.
        const fine = by("fine_reference").fine!;
        expect(fine.reference).toMatch(/-2026-11873$/);
        expect(fine.amountMinor).toBe(1_000_000);
        expect(Number.isInteger(fine.amountMinor)).toBe(true);
        expect(fine.currency).toBe(profile.fineCurrency);
        expect(by("fine_reference").approvedBy).toBeTruthy();
        expect(c.fine).toEqual(fine);
        expect(by("appeal").by).toEqual({ kind: "academy" });
        expect(by("committee").members).toHaveLength(3);
        expect(c).toMatchObject({
          step: "appeal",
          ladderStep: "measure",
          appeal: { status: "in_progress", filedOn: "2026-11-06", decisionDue: "2026-12-06" },
          nextDeadline: { kind: "appeal_decision", date: "2026-12-06" },
          standard: { key: "people.background_check", gate: true, pillar: "people" },
          academyStanding: { band: "below", gateFailed: true, licenceStatus: "paused" },
          publicRegister: {
            licenceStatus: "paused",
            measure: { until: "2027-02-14" },
            appealInProgress: true,
          },
          can: { issueStep: true, approve: true },
        });
        // The law is the authority's own words; documents are names only.
        expect(c.legal.references.length).toBeGreaterThan(0);
        expect(c.legal.references.every((r) => r.en.length > 0)).toBe(true);
        expect(c.legal.pack.en).toBeTruthy();
        expect(c.approvers.length).toBeGreaterThan(0);
        expect(c.approvers.every((o) => o.id !== c.owner.id)).toBe(true);
        expect(c.deadlines.map((d) => d.date)).toEqual(c.deadlines.map((d) => d.date).sort());
        // The second named case stands at a warning.
        const second = (await openCases(t.api)).find((x) => x.id.endsWith("-2026-031"))!;
        const warning = await t.api.getCase({ caseId: second.id });
        expect(warning.ladderStep).toBe("warning");
        expect(warning.timeline.find((e) => e.kind === "warning")!.approvedBy).toBeTruthy();
        expect(warning.standard.key).toBe("health_safety.sessions_within_ratio");
      });

      it("answers not_found outside reach, and for a role without the cases section in a drawer", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const all = await openCases(t.api);
        await t.signInAs("inspector");
        const session = await t.api.getSession();
        const mine = await t.api.listCases();
        expect(mine.items.every((c) => session.reach.officeIds.includes(c.officeId))).toBe(true);
        expect(mine.summary.open).toBeLessThan(14);
        const outside = all.find((c) => !session.reach.officeIds.includes(c.officeId))!;
        const other = session.profile.organisation.offices.find(
          (o) => !session.reach.officeIds.includes(o.id),
        )!;
        const missing = await t.api.getCase({ caseId: "XX-2026-999" }).catch((e: unknown) => e);
        expect(isApiError(missing, "not_found")).toBe(true);
        for (const call of [
          () => t.api.getCase({ caseId: outside.id }),
          () => t.api.getEntity({ kind: "case", id: outside.id }),
          () => t.api.listCases({ scope: other.id }),
          () =>
            t.api.issueCaseStep({
              caseId: outside.id,
              kind: "close",
              reason: REASON,
              idempotencyKey: key(),
            }),
        ]) {
          const refused = await call().catch((e: unknown) => e);
          expect(isApiError(refused, "not_found")).toBe(true);
          expect((refused as Error).message).toBe((missing as Error).message);
        }
        // Without the cases section the list is refused, and a drawer address finds nothing.
        for (const role of ["safeguarding_lead", "analyst", "call_centre"]) {
          await t.signInAs(role);
          expect((await t.api.getSession()).counts.cases).toBeNull();
          await expect(t.api.listCases()).rejects.toSatisfy((e) =>
            isApiError(e, "permission_denied"),
          );
          await expect(t.api.getCase({ caseId: all[0]!.id })).rejects.toSatisfy((e) =>
            isApiError(e, "permission_denied"),
          );
          const drawer = await t.api
            .getEntity({ kind: "case", id: all[0]!.id })
            .catch((e: unknown) => e);
          expect(isApiError(drawer, "not_found")).toBe(true);
          expect((drawer as Error).message).toBe((missing as Error).message);
        }
        // An academy's drawer lists its cases only for a role that may open them.
        await t.signInAs("safeguarding_lead");
        const forLead = await t.api.getEntity({ kind: "academy", id: all[0]!.academy.id });
        expect(forLead.kind === "academy" && forLead.related.some((r) => r.kind === "case")).toBe(
          false,
        );
      });

      it("opens a case as a drawer with its latest steps, and lists it on its academy", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        for (const row of await openCases(t.api)) {
          const e = await t.api.getEntity({ kind: "case", id: row.id });
          if (e.kind !== "case") throw new Error("wrong kind");
          expect(e).toMatchObject({ id: row.id, step: row.step, standardKey: row.standardKey });
          expect(e.latest.length).toBeGreaterThan(0);
          expect(e.latest.length).toBeLessThanOrEqual(3);
          expect(e.nextSteps.length).toBeGreaterThan(0);
          expect(e.can).toEqual({ openPage: true, issueStep: true });
          for (const ref of e.related) expect((await t.api.getEntity(ref)).kind).toBe(ref.kind);
          const academy = await t.api.getEntity({ kind: "academy", id: row.academy.id });
          if (academy.kind !== "academy") throw new Error("wrong kind");
          expect(academy.related).toContainEqual({ kind: "case", id: row.id });
          expect(academy.open.cases).toBeGreaterThan(0);
        }
      });

      it("lets only a role with the capability issue a step, and checks what is sent", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const target = (await t.api.listCases({ step: "notice" })).items[0]!;
        const before = await t.api.getCase({ caseId: target.id });
        const approver = before.approvers[0]!;
        const refusedWith = async (
          input: Partial<Parameters<OversightApi["issueCaseStep"]>[0]>,
          code: string,
          more?: { reason?: string; field?: string },
        ) => {
          const e = await t.api
            .issueCaseStep({
              caseId: target.id,
              kind: "warning",
              reason: REASON,
              secondApproverId: approver.id,
              idempotencyKey: key(),
              ...input,
            })
            .catch((x: unknown) => x);
          expect(isApiError(e), JSON.stringify(input)).toBe(true);
          const error = e as { code: string; reason?: string; details: { field: string }[] };
          expect(error.code, JSON.stringify(input)).toBe(code);
          if (more?.reason) expect(error.reason).toBe(more.reason);
          if (more?.field) expect(error.details.map((d) => d.field)).toContain(more.field);
        };
        // The reason: 20 to 500 characters.
        await refusedWith({ reason: "Too short." }, "invalid_argument", { field: "reason" });
        await refusedWith({ reason: "x".repeat(501) }, "invalid_argument", { field: "reason" });
        await refusedWith({ correctivePeriodDays: 10 }, "invalid_argument", {
          field: "correctivePeriodDays",
        });
        await refusedWith({ kind: "fine_reference" }, "invalid_argument", {
          field: "fineReference.reference",
        });
        await refusedWith(
          { kind: "fine_reference", fineReference: { reference: "F-1", amountMinor: 10.5 } },
          "invalid_argument",
          { field: "fineReference.amountMinor" },
        );
        await refusedWith({ kind: "measure" }, "invalid_argument", { field: "measure.until" });
        // The ladder never runs back.
        await refusedWith({ kind: "notice" }, "failed_precondition", {
          reason: "step_not_allowed",
        });
        // Nothing was appended by any refusal.
        expect((await t.api.getCase({ caseId: target.id })).timeline).toHaveLength(
          before.timeline.length,
        );

        // The chairman approves but does not issue; other roles have no cases at all.
        await t.signInAs("chairman");
        const chair = await t.api.getCase({ caseId: target.id });
        expect(chair.can).toEqual({ issueStep: false, approve: true });
        expect((await t.api.listCases()).canIssueSteps).toBe(false);
        await refusedWith({}, "permission_denied");
        await refusedWith({ caseId: "XX-2026-999" }, "permission_denied");
      });

      it("keeps four eyes on a fine and a measure: a second approver, never the issuer", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const session = await t.api.getSession();
        const target = (await t.api.listCases({ step: "notice" })).items[0]!;
        const view = await t.api.getCase({ caseId: target.id });
        expect(view.approverNeededFor).toEqual(
          expect.arrayContaining(["fine_reference", "measure"]),
        );
        const inspector = (await t.api.demo!.listDemoOfficials()).find(
          (o) => o.role === "inspector",
        )!;
        const steps = [
          {
            kind: "measure" as const,
            measure: { kind: "suspension" as const, until: "2027-03-31" },
          },
          {
            kind: "fine_reference" as const,
            fineReference: { reference: "F-2026-00001", amountMinor: 500_000 },
          },
        ];
        for (const step of steps) {
          const attempt = (secondApproverId?: string) =>
            t.api
              .issueCaseStep({
                caseId: target.id,
                reason: REASON,
                secondApproverId,
                idempotencyKey: key(),
                ...step,
              })
              .catch((e: unknown) => e);
          const reasonOf = (e: unknown) =>
            isApiError(e, "failed_precondition") ? e.reason : `not refused: ${String(e)}`;
          expect(reasonOf(await attempt())).toBe("approver_required");
          expect(reasonOf(await attempt(session.official.id))).toBe("same_approver");
          // An official without the approver capability, and one who does not exist.
          expect(reasonOf(await attempt(inspector.id))).toBe("approver_not_allowed");
          expect(reasonOf(await attempt("ofc_none"))).toBe("approver_not_allowed");
        }
        expect((await t.api.getCase({ caseId: target.id })).timeline).toHaveLength(
          view.timeline.length,
        );
        // With another official who holds the capability, the measure is issued and named.
        const issued = await t.api.issueCaseStep({
          caseId: target.id,
          reason: REASON,
          secondApproverId: view.approvers[0]!.id,
          idempotencyKey: key(),
          ...steps[0]!,
        });
        const last = issued.timeline[issued.timeline.length - 1]!;
        expect(last).toMatchObject({
          kind: "measure",
          isStep: true,
          reason: REASON,
          by: { kind: "official", official: { id: session.official.id } },
          approvedBy: { id: view.approvers[0]!.id },
          measure: { kind: "suspension", until: "2027-03-31" },
        });
        expect(issued).toMatchObject({
          ladderStep: "measure",
          nextDeadline: { kind: "measure_ends", date: "2027-03-31" },
          publicRegister: { licenceStatus: "suspended", measure: { kind: "suspension" } },
        });
        expect((await t.api.listCases()).summary).toMatchObject({
          open: 14,
          byStep: { notice: 5, measure: 3 },
          measuresInForce: 3,
        });
      });

      it("appends a step once per key, moves the case and its deadline, and a closed case leaves every count", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const target = (await t.api.listCases({ step: "notice" })).items[0]!;
        const before = await t.api.getCase({ caseId: target.id });
        const academyBefore = await t.api.getEntity({ kind: "academy", id: target.academy.id });
        const input = {
          caseId: target.id,
          kind: "warning" as const,
          reason: `  ${REASON}  `,
          correctivePeriodDays: 14,
          secondApproverId: before.approvers[0]!.id,
          idempotencyKey: key(),
        };
        const first = await t.api.issueCaseStep(input);
        const replay = await t.api.issueCaseStep(input);
        expect(replay).toEqual(first);
        // One entry more, after the old ones, which are untouched.
        const now = await t.api.getCase({ caseId: target.id });
        expect(now.timeline).toHaveLength(before.timeline.length + 1);
        expect(now.timeline.slice(0, before.timeline.length)).toEqual(before.timeline);
        expect(now.timeline[now.timeline.length - 1]).toMatchObject({
          kind: "warning",
          reason: REASON,
          correctiveBy: "2026-11-28",
        });
        expect(now).toMatchObject({
          step: "warning",
          ladderStep: "warning",
          nextDeadline: { kind: "corrective_ends", date: "2026-11-28", passed: false },
        });
        expect(now.nextSteps).not.toContain("warning");
        const list = await t.api.listCases();
        expect(list.summary).toMatchObject({ open: 14, byStep: { notice: 5, warning: 5 } });
        expect(list.items.find((c) => c.id === target.id)).toMatchObject({ ladderStep: "warning" });
        expect((await t.api.getOverview()).cases).toMatchObject({
          open: 14,
          notice: 5,
          warning: 5,
        });

        // Closing it lowers "open" everywhere it is counted.
        const closed = await t.api.issueCaseStep({
          caseId: target.id,
          kind: "close",
          reason: "The approval arrived and was verified on site.",
          idempotencyKey: key(),
        });
        expect(closed).toMatchObject({ step: "closed", nextDeadline: null, nextSteps: [] });
        expect(closed.can.issueStep).toBe(false);
        expect(closed.timeline[closed.timeline.length - 1]!.kind).toBe("closed");
        const after = await t.api.listCases();
        expect(after.summary).toMatchObject({
          open: 13,
          closedThisYear: 32,
          byStep: { warning: 4 },
        });
        expect(after.total).toBe(13);
        expect(after.items.some((c) => c.id === target.id)).toBe(false);
        expect(
          (await t.api.listCases({ step: "closed" })).items.some((c) => c.id === target.id),
        ).toBe(true);
        expect((await t.api.getSession()).counts.cases).toBe(13);
        expect((await t.api.getOverview()).cases.open).toBe(13);
        expect((await t.api.getWall()).cases.open).toBe(13);
        const office = await t.api.getEntity({ kind: "office", id: target.officeId });
        expect(office.kind === "office" && office.figures.openCases).toBe(
          (await t.api.getOverview({ scope: target.officeId })).cases.open,
        );
        const academyAfter = await t.api.getEntity({ kind: "academy", id: target.academy.id });
        if (academyAfter.kind !== "academy" || academyBefore.kind !== "academy")
          throw new Error("wrong kind");
        expect(academyAfter.open.cases).toBe(academyBefore.open.cases - 1);
        expect(academyAfter.related).not.toContainEqual({ kind: "case", id: target.id });
        // A closed case takes no further step.
        await expect(
          t.api.issueCaseStep({
            caseId: target.id,
            kind: "warning",
            reason: REASON,
            secondApproverId: before.approvers[0]!.id,
            idempotencyKey: key(),
          }),
        ).rejects.toSatisfy(
          (e) => isApiError(e, "failed_precondition") && e.reason === "case_closed",
        );
      });
    });

    describe("privacy of the new domains", () => {
      it("carries no field that could hold a child's identity, and no count of children under the floor", async () => {
        const t = adapter.make();
        const answers: unknown[] = [];
        for (const role of ["head_of_licensing", "inspector", "safeguarding_lead"]) {
          await t.signInAs(role);
          const session = await t.api.getSession();
          const rows = await t.api.listAcademies();
          answers.push(rows, await t.api.getRegisterSummary());
          for (const row of rows.items) {
            const academyId = row.academy.id;
            answers.push(
              await t.api.getAcademy({ academyId }),
              await t.api.getScorecard({ academyId }),
              await t.api.listAcademyStaff({ academyId }),
            );
            if (session.can.planInspections && row.canPlanInspection)
              answers.push(await t.api.getInspectionPlanOptions({ academyId }));
          }
          if (session.can.sections.includes("inspections"))
            answers.push(
              await t.api.listInspections({ from: "2026-01-01", to: "2026-12-31" }),
              await t.api.getRiskList(),
            );
          if (session.can.sections.includes("cases")) {
            const cases = await t.api.listCases();
            answers.push(cases, await t.api.listCases({ step: "closed" }));
            for (const c of cases.items)
              answers.push(
                await t.api.getCase({ caseId: c.id }),
                await t.api.getEntity({ kind: "case", id: c.id }),
              );
          }
          const { profile } = session;
          for (const answer of answers) {
            for (const node of walk(answer))
              expect(node.path.split(".").pop()!, node.path).not.toMatch(CHILD_FIELDS);
            for (const c of counts(answer))
              if (c.kind === "value") expect(c.n).toBeGreaterThanOrEqual(profile.minCount);
          }
        }
        expect(answers.length).toBeGreaterThan(60);

        // The server sends catalogue keys, never wording: each one is in the published list,
        // under the field that carries it.
        const groupOf = (path: string): OversightTextKeyGroup | null => {
          if (/\.standards\.\d+\.detail$/.test(path)) return "standardDetail";
          if (/requirements\.open\.\d+\.detail$/.test(path)) return "requirementDetail";
          if (/licence\.conditions\.\d+$/.test(path)) return "licenceCondition";
          if (/licence\.history\.\d+\.note$/.test(path)) return "renewalNote";
          if (/provisional\.pillars\.\d+\.note$/.test(path)) return "provisionalNote";
          if (path.endsWith(".why.note")) return "pillarNote";
          if (/\.(reasons|risk)\.\d+$/.test(path)) return "riskReason";
          if (/\.(timeline|latest)\.\d+\.text$/.test(path)) return "caseText";
          if (/\.(timeline|latest)\.\d+\.note$/.test(path)) return "caseEntryNote";
          if (path.endsWith(".note")) return "caseNote";
          return null;
        };
        const listed = (group: OversightTextKeyGroup, k: string) =>
          (OVERSIGHT_TEXT_KEYS[group] as readonly string[]).includes(k);
        let textRefs = 0;
        for (const { path, value } of answers.flatMap((a) => walk(a))) {
          const name = path.split(".").pop()!;
          if (typeof value === "string") {
            if (name === "consequenceKey")
              expect(listed("inspectionConsequence", value), path).toBe(true);
            if (name === "reasonKey") expect(listed("closureReason", value), path).toBe(true);
            if (name === "standardKey" || name === "textKey")
              expect(listed("standard", value), `${path} ${value}`).toBe(true);
            if (name === "titleKey")
              expect(
                listed("standard", value) || listed("caseTitle", value),
                `${path} ${value}`,
              ).toBe(true);
            continue;
          }
          if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
          const fields = Object.keys(value);
          const text = value as { key?: unknown };
          if (typeof text.key !== "string" || !fields.every((f) => f === "key" || f === "params"))
            continue;
          const group = groupOf(path);
          expect(group, `${path} ${text.key}`).not.toBeNull();
          expect(listed(group!, text.key), `${path} ${text.key}`).toBe(true);
          textRefs += 1;
        }
        expect(textRefs).toBeGreaterThan(100);
      });
    });

    describe("figures agree with the sample world", () => {
      it("gives the board's national totals to an official with the whole jurisdiction", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const o = await t.api.getOverview();
        expect(o.kpis.academies).toEqual({ total: 214, licensed: 201, applicants: 7 });
        expect(o.kpis.athletes.total).toEqual({ kind: "value", n: 18460 });
        expect(o.kpis.medianScore).toEqual({ median: 74, scored: 178, provisional: 23 });
        expect(o.bands).toMatchObject({ meets: 121, improving: 41, below: 16, provisional: 23 });
        expect(o.safety.incidents.total).toEqual({ kind: "exact", n: 126 });
        expect(o.safety.triagedOnTime).toEqual({ kind: "value", pct: 94, base: 212 });
        expect(o.safety.signedOffInTime).toMatchObject({ kind: "value", pct: 91 });
        expect(o.safety.sessionsWithinRatio).toMatchObject({ kind: "value", pct: 97.8 });
        expect(o.kpis.athletes.girlsShare).toMatchObject({ kind: "value", pct: 39 });
        expect(o.bySport.map((s) => (s.athletes.kind === "value" ? s.athletes.n : null))).toEqual([
          7240, 3150, 1460, 1380, 1290, 1120, 2820,
        ]);
        expect(o.byAge.map((a) => (a.athletes.kind === "value" ? a.athletes.n : null))).toEqual([
          4120, 6980, 5410, 1950,
        ]);
        expect(o.cases.open).toBe(14);
        const w = await t.api.getWall();
        expect(w.live).toMatchObject({ sessionsNow: 96, reportingAcademies: 63 });
        expect(w.alerts).toMatchObject({ open: 23, serious: 4, warning: 13, info: 6 });
        expect(w.findings).toEqual({ open: 61, critical: 2, major: 17, minor: 42 });
        expect(w.inspectionsToday).toHaveLength(4);
        expect(w.regions.reduce((n, r) => n + r.academies, 0)).toBe(214);
      });
    });
  });
}

describe("jurisdiction: the same product for any authority", () => {
  it("re-words and re-structures the same world for the second authority", async () => {
    const api = createFixtureOversightApi({ latencyMs: 0 });
    const [first, second] = await api.demo!.listDemoAuthorities();
    const a = await api.getSignInContext();
    await api.demo!.switchAuthority({ authorityId: second!.id, idempotencyKey: key() });
    const b = await api.getSignInContext();
    expect(a.authority.id).toBe(first!.id);
    expect(b.authority.id).toBe(second!.id);
    expect(b.profile.country).not.toBe(a.profile.country);
    expect(b.profile.levels.length).not.toBe(a.profile.levels.length);
    expect(b.profile.terms).not.toEqual(a.profile.terms);
    expect(b.profile.minCount).toBeGreaterThan(a.profile.minCount);
    expect(b.profile.emergencyNumbers[0]!.number).not.toBe(a.profile.emergencyNumbers[0]!.number);
    expect(b.profile.fineCurrency).not.toBe(a.profile.fineCurrency);
    // Offices are organisation, not geography: they need not follow the area levels.
    const wider = b.profile.areas.filter((x) => x.level === 1).map((x) => x.id);
    const offices = b.profile.organisation.offices;
    expect(offices.some((o) => o.areaIds.some((id) => !wider.includes(id)))).toBe(true);
  });

  it("names no place, national scheme, currency or emergency number outside the authority definitions", () => {
    // The words of one jurisdiction. They may appear only in the two authority definitions
    // (fixture/authorities.ts) and in this list.
    const WORDS =
      /\b(emirates?|UAE|U\.A\.E|Dubai|Abu Dhabi|Sharjah|Ajman|Fujairah|Ras Al Khaimah|Umm Al Quwain|Al Ain|Hatta|UAE PASS|Nafath|eIDAS|Login\.gov|AED|SAR|EUR|999|911|112|Portugal|Lisboa|Porto|Faro)\b/;
    const ARABIC = /الإمارات|الإمارة|إمارة|دبي|أبوظبي|الشارقة|عجمان|الفجيرة|درهم/;
    const files: string[] = [];
    const collect = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name);
        if (entry.isDirectory()) collect(p);
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(p);
      }
    };
    collect(fileURLToPath(new URL(".", import.meta.url)));
    const allowed = [/fixture[\\/]authorities\.ts$/, /contract\.test\.ts$/];
    const found: string[] = [];
    for (const file of files.filter((f) => !allowed.some((a) => a.test(f)))) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (WORDS.test(line) || ARABIC.test(line)) found.push(`${file}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(found).toEqual([]);
  });
});

describe("switches and the HTTP stub", () => {
  it("maps every call to a domain and every domain to a switch", () => {
    const fixture = createFixtureOversightApi({ latencyMs: 0 });
    for (const method of Object.keys(OVERSIGHT_METHOD_DOMAINS))
      expect(typeof (fixture as unknown as Record<string, unknown>)[method]).toBe("function");
    for (const w of OVERSIGHT_WRITES) expect(OVERSIGHT_METHOD_DOMAINS[w]).toBeTruthy();
    const read = readOversightSwitches({ VITE_OVERSIGHT_DATA_OVERVIEW: "http" });
    expect(read).toEqual({
      ...Object.fromEntries(OVERSIGHT_DOMAINS.map((d) => [d, "fixture"])),
      overview: "http",
    });
  });

  it("sends a switched domain to the HTTP adapter, which is not bound yet, and leaves the rest", async () => {
    const api = composeOversightApi(
      { fixture: createFixtureOversightApi({ latencyMs: 0 }), http: createHttpOversightApi() },
      { overview: "http" },
    );
    expect(api.demo).not.toBeNull();
    const { profile } = await api.getSignInContext();
    await api.startSignIn({ method: profile.signInMethods[0]!.key, idempotencyKey: key() });
    await expect(api.getWall()).rejects.toSatisfy((e) => isApiError(e, "unavailable"));
    const adapters = () => ({
      fixture: createFixtureOversightApi({ latencyMs: 0 }),
      http: createHttpOversightApi(),
    });
    // A fixture domain cannot sit behind a real session.
    expect(() => composeOversightApi(adapters(), { session: "http" })).toThrow(
      /session is on http/,
    );
    const allHttp = composeOversightApi(
      adapters(),
      Object.fromEntries(OVERSIGHT_DOMAINS.map((d) => [d, "http"])),
    );
    // No demo extension on a real server.
    expect(allHttp.demo).toBeNull();
  });

  it("keeps demo writes between page loads and forgets them on reset", async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    const first = createFixtureOversightApi({ latencyMs: 0, storage });
    const { profile } = await first.getSignInContext();
    await first.startSignIn({ method: profile.signInMethods[0]!.key, idempotencyKey: key() });
    const again = createFixtureOversightApi({ latencyMs: 0, storage });
    expect((await again.getSession()).official.id).toBeTruthy();
    await again.demo!.resetDemoData({ idempotencyKey: key() });
    const fresh = createFixtureOversightApi({ latencyMs: 0, storage });
    await expect(fresh.getSession()).rejects.toSatisfy((e) => isApiError(e, "unauthenticated"));
  });

  it("keeps a planned inspection and a case step between page loads", async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    const first = createFixtureOversightApi({ latencyMs: 0, storage });
    const { profile } = await first.getSignInContext();
    await first.startSignIn({ method: profile.signInMethods[0]!.key, idempotencyKey: key() });
    const target = (await first.getRiskList()).find((r) => r.next === null && r.canPlan)!;
    const options = await first.getInspectionPlanOptions({ academyId: target.academy.id });
    const planned = await first.planInspection({
      academyId: target.academy.id,
      branchId: options.branches[0]!.id,
      kind: "planned",
      date: "2026-11-20",
      time: "09:00",
      inspectorId: options.inspectors[0]!.inspector.id,
      idempotencyKey: key(),
    });
    const notice = (await first.listCases({ step: "notice" })).items[0]!;
    await first.issueCaseStep({
      caseId: notice.id,
      kind: "close",
      reason: "The approval arrived and was verified on site.",
      idempotencyKey: key(),
    });
    // A state saved before these domains existed loads with nothing planned and no step.
    const older = new Map([
      ["academorix.oversight.demo.v1", JSON.stringify({ v: 1, officialId: "ofc_licensing" })],
    ]);
    const old = createFixtureOversightApi({
      latencyMs: 0,
      storage: { ...storage, getItem: (k: string) => older.get(k) ?? null },
    });
    expect((await old.listCases()).summary.open).toBe(14);
    expect(
      (await old.listInspections({ from: "2026-11-01", to: "2026-11-30" })).summary.total,
    ).toBe(23);

    const again = createFixtureOversightApi({ latencyMs: 0, storage });
    const month = await again.listInspections({ from: "2026-11-01", to: "2026-11-30" });
    expect(month.items.some((i) => i.id === planned.inspection.id)).toBe(true);
    expect((await again.listCases()).summary.open).toBe(13);
    expect((await again.getCase({ caseId: notice.id })).step).toBe("closed");
    await again.demo!.resetDemoData({ idempotencyKey: key() });
    const fresh = createFixtureOversightApi({ latencyMs: 0, storage });
    await fresh.startSignIn({ method: profile.signInMethods[0]!.key, idempotencyKey: key() });
    expect((await fresh.listCases()).summary.open).toBe(14);
    expect(
      (await fresh.listInspections({ from: "2026-11-01", to: "2026-11-30" })).summary.total,
    ).toBe(23);
  });

  it("can be asked to fail a call, with the same error model as the server", async () => {
    const api = createFixtureOversightApi({ latencyMs: 0, failures: { getWall: "unavailable" } });
    const { profile } = await api.getSignInContext();
    await api.startSignIn({ method: profile.signInMethods[0]!.key, idempotencyKey: key() });
    await expect(api.getWall()).rejects.toSatisfy((e) => isApiError(e, "unavailable"));
  });
});
