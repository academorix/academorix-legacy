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
  OVERSIGHT_WRITES,
  readOversightSwitches,
  type Count,
  type OversightApi,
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

  it("can be asked to fail a call, with the same error model as the server", async () => {
    const api = createFixtureOversightApi({ latencyMs: 0, failures: { getWall: "unavailable" } });
    const { profile } = await api.getSignInContext();
    await api.startSignIn({ method: profile.signInMethods[0]!.key, idempotencyKey: key() });
    await expect(api.getWall()).rejects.toSatisfy((e) => isApiError(e, "unavailable"));
  });
});
