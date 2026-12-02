import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { AUTHORITY_DEFINITIONS } from "../authorities";
import { worldOf } from "../world";
import { DRAWN_CHARACTER_COUNT, DRAWN_CHARACTER_KEYS, characterIndex } from "../../people";
import { createFixtureOversightApi } from "../index";
import { createHttpOversightApi } from "../../http/index";
import { createMockFetch } from "../../http/mock-server";
import {
  composeOversightApi,
  isApiError,
  OVERSIGHT_DOMAINS,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
  readOversightSwitches,
  type AssistantAnswer,
  type Count,
  type EntityRef,
  type EntityView,
  type OversightApi,
  type OversightTextKeyGroup,
  type Rate,
} from "../../../index";
import { applied } from "../../../testing/approvals-test-kit";

/*
 * The contract suite. It is written against `OversightApi`, not against the fixture: every
 * adapter in ADAPTERS must pass it. Today that is the fixture adapter; the HTTP adapter joins the
 * list when `services/oversight` exists (apps/academorix/docs/src/internal/specs/oversight-api.md), pointed at a seeded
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

/**
 * The academy answers a request the authority approved: its owner signs in on the academy side
 * and shares the record the request names (the academy side's own call, not a shortcut).
 */
async function shareAsAcademy(api: OversightApi, requestId: string, academyId: string) {
  await api.demo!.signInAsAcademy({ academyId, role: "owner", idempotencyKey: key() });
  const detail = await api.getAcademyRequest({ requestId });
  return api.shareRequest({
    requestId,
    recordIds: [detail.askedRecordId],
    idempotencyKey: key(),
  });
}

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
/** The number in every count an answer shows (a suppressed cell has none). */
const shownCounts = (answer: unknown) =>
  counts(answer).flatMap((c) => (c.kind === "value" ? [c.n] : []));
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

      it("gives the sign-in page the host's presentation-safe context without a session, and the profile only behind one", async () => {
        const t = adapter.make();
        const ctx = await t.api.getSignInContext({ host: "localhost" });
        if (ctx.outcome !== "found") throw new Error("unreachable");
        expect(ctx.realm.shortName).toBeTruthy();
        expect(ctx.methods.sso.length).toBeGreaterThan(0);
        expect("profile" in ctx).toBe(false);
        await expect(t.api.getSession()).rejects.toSatisfy((e) => isApiError(e, "unauthenticated"));
        await t.signInAs("head_of_licensing");
        const session = await t.api.getSession();
        expect(session.profile.levels.length).toBeGreaterThan(0);
        expect(session.profile.minCount).toBeGreaterThanOrEqual(6);
        expect(session.profile.signInMethods.map((m) => m.key)).toEqual(
          ctx.methods.sso.map((m) => m.key),
        );
      });

      it("signs in with a method of the profile, and refuses one that is not", async () => {
        const { api } = adapter.make();
        const ctx = await api.getSignInContext({ host: "localhost" });
        await expect(
          api.startSignIn({ method: "not-a-method", idempotencyKey: key() }),
        ).rejects.toSatisfy((e) => isApiError(e, "invalid_argument"));
        await api.startSignIn({ method: ctx.methods!.sso[0]!.key, idempotencyKey: key() });
        const session = await api.getSession();
        expect(session.official.name.en).toBeTruthy();
        expect(session.profile.country).toBeTruthy();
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
        const ctx = await api.getSignInContext({ host: "localhost" });
        const idempotencyKey = key();
        const method = ctx.methods!.sso[0]!.key;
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
        // The analyst reads the approvals section (the sixth badge), so that count is a number; the four queues it cannot read are null.
        expect(session.can.sections).toContain("approvals");
        expect(session.counts).toEqual({
          alerts: null,
          evidence: null,
          cases: null,
          requests: null,
          approvals: expect.any(Number),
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
        const session = await t.api.getSession();
        // The Assistant is on only where the authority agreed to AI processing: its brief, the
        // capability and the Assistant's own answer say the same thing.
        const agreed = session.profile.assistant.enabled;
        expect(session.can.useAssistant).toBe(agreed);
        expect((await t.api.getOverview()).brief === null).toBe(!agreed);
        expect((await t.api.getAssistant()).enabled).toBe(agreed);
        // The brief is the whole jurisdiction's: an official who sees one office has none.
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
          const areaCounts = [
            o.safety.concernsRaised30Days,
            o.safety.referrals.made,
            o.safety.emergencyAlertsToday,
            ...Object.values(o.safety.incidents),
          ];
          expect(areaCounts.every((c) => c.kind === "band")).toBe(true);
          const floor = Math.max(6, profile.minCount);
          expect(areaCounts.every((c) => c.kind === "band" && c.floor === floor)).toBe(true);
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
        // The licence layer's number is the server's sum, never the screen's.
        for (const a of [
          ...all.areas,
          ...(await t.api.getMapAcademies({ sport: "swimming" })).areas,
        ])
          expect(a.licences.needsAttention).toBe(
            a.licences.expiring + a.licences.lapsed + a.licences.pausedOrSuspended,
          );
        expect(all.areas.some((a) => a.licences.needsAttention > 0)).toBe(true);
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

      it("filters the map as the register does, and adds every ring's number up by office", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const all = await t.api.getMapAcademies();
        // The band and licence filters keep what the register keeps.
        for (const filter of [
          { band: "below" as const },
          { licenceStatus: "expiring" as const },
          { licenceStatus: "any_licensed" as const },
          { band: "improving" as const, sport: "football" as const },
        ]) {
          const map = await t.api.getMapAcademies(filter);
          const register = await t.api.listAcademies(filter);
          expect(map.matching).toBe(register.total);
          expect(map.matching).toBeLessThan(all.matching);
          expect(map.branches.every((b) => !filter.band || b.band === filter.band)).toBe(true);
          for (const a of map.areas) {
            const bands = a.bands.meets + a.bands.improving + a.bands.below + a.bands.provisional;
            expect(bands).toBeLessThanOrEqual(a.academies);
          }
        }
        const below = await t.api.getMapAcademies({ band: "below" });
        expect(below.areas.every((a) => a.bands.meets === 0 && a.bands.improving === 0)).toBe(true);
        const expiring = await t.api.getMapAcademies({ licenceStatus: "expiring" });
        expect(expiring.areas.every((a) => a.licences.lapsed === 0)).toBe(true);
        // An office's ring carries the sum of its areas, for every number a layer can show.
        const { profile } = await t.api.getSession();
        for (const office of all.offices) {
          const areaIds = profile.organisation.offices.find(
            (o) => o.id === office.officeId,
          )!.areaIds;
          const own = all.areas.filter((a) => areaIds.includes(a.areaId));
          const sum = (pick: (a: (typeof own)[number]) => number) =>
            own.reduce((n, a) => n + pick(a), 0);
          expect(office.academies).toBe(sum((a) => a.academies));
          expect(office.openFindings).toBe(sum((a) => a.openFindings));
          expect(office.correctiveOverdue).toBe(sum((a) => a.correctiveOverdue));
          expect(office.openCases).toBe(sum((a) => a.openCases));
          expect(office.inspectionsDue).toBe(sum((a) => a.inspectionsDue));
          expect(office.licences.needsAttention).toBe(sum((a) => a.licences.needsAttention));
          // Overdue inspections are exact for a whole office.
          expect(office.inspectionsOverdue.kind).toBe("exact");
        }
        expect(all.work.openFindings).toBe(all.areas.reduce((n, a) => n + a.openFindings, 0));
        expect(all.work.criticalFindings).toBeLessThanOrEqual(all.work.openFindings);
        expect(all.work.inspectionsToday).toBe(all.inspections.length);
        expect(all.work.inspectionsOverdue).toEqual({ kind: "exact", n: 19 });
        // Below office level a small count shows as a band.
        expect(all.areas.some((a) => a.inspectionsOverdue.kind === "band")).toBe(true);
        // A pin says what its drawer would: the office, the score and the licence state.
        for (const b of all.branches) {
          expect(profile.organisation.offices.some((o) => o.id === b.officeId)).toBe(true);
          expect(typeof b.licence).toBe("string");
        }
        // A layer shown by area comes by office too; a layer of cells does not.
        const incidents = await t.api.getHeatmap({ metric: "incidents" });
        expect(incidents.offices.map((o) => o.officeId).sort()).toEqual(
          all.offices.map((o) => o.officeId).sort(),
        );
        for (const o of incidents.offices)
          expect(
            o.incidents!.kind === "value" ? o.value !== undefined : o.value === undefined,
          ).toBe(true);
        expect((await t.api.getHeatmap({ metric: "participation" })).offices).toEqual([]);
        // A whole office's concerns are exact; an area's stay banded for this role.
        const concerns = await t.api.getHeatmap({ metric: "safeguarding" });
        expect(concerns.offices.every((o) => o.concerns!.kind === "exact")).toBe(true);
        await t.signInAs("inspector");
        const mine = await t.api.getHeatmap({ metric: "incidents" });
        const session = await t.api.getSession();
        expect(mine.offices.map((o) => o.officeId)).toEqual(session.reach.officeIds);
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
        // A replay of the same key adds nothing and answers what the first call did.
        const replay = await t.api.saveLicencePlan({
          sport: "swimming",
          gapIds: chosen,
          idempotencyKey,
        });
        expect(replay.gapIds).toEqual(chosen);
        // Saving adds to the sport's plan: a place already in it stays once, nothing is replaced.
        const fourth = twenty.gaps[3]!.id;
        const grown = await t.api.saveLicencePlan({
          sport: "swimming",
          gapIds: [chosen[0]!, fourth],
          idempotencyKey: key(),
        });
        expect(grown.gapIds).toEqual([...chosen, fourth]);
        const after = await t.api.getCoverage({ sport: "swimming", minutes: 20 });
        expect(after.plan?.gapIds).toEqual([...chosen, fourth]);
        expect(after.plan?.children).toBe(27_900 + twenty.gaps[3]!.children);
        // Adding nothing leaves the plan as it was.
        const none = await t.api.saveLicencePlan({
          sport: "swimming",
          gapIds: [],
          idempotencyKey: key(),
        });
        expect(none.gapIds).toEqual([...chosen, fourth]);
        // Each sport has its own plan: another sport's coverage shows none of this one.
        const tennis = await t.api.getCoverage({ sport: "tennis", minutes: 20 });
        expect(tennis.plan).toBeNull();
        expect(tennis.gaps.some((g) => g.inPlan)).toBe(false);
        const fifth = twenty.gaps[4]!.id;
        await t.api.saveLicencePlan({ sport: "tennis", gapIds: [fifth], idempotencyKey: key() });
        expect((await t.api.getCoverage({ sport: "tennis", minutes: 20 })).plan?.gapIds).toEqual([
          fifth,
        ]);
        expect((await t.api.getCoverage({ sport: "swimming", minutes: 20 })).plan?.gapIds).toEqual([
          ...chosen,
          fourth,
        ]);
        await expect(
          t.api.saveLicencePlan({ sport: "swimming", gapIds: ["gap_none"], idempotencyKey: key() }),
        ).rejects.toSatisfy((e) => isApiError(e, "not_found"));
        await expect(
          t.api.saveLicencePlan({
            sport: "chess" as never,
            gapIds: chosen,
            idempotencyKey: key(),
          }),
        ).rejects.toSatisfy((e) => isApiError(e, "invalid_argument"));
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
          // Scored: the pillars add up to the score. Not scored yet: neither is there.
          const pillars = e.pillars ?? [];
          expect(e.pillars === null).toBe(e.score === null);
          expect(pillars.reduce((n, p) => n + p.points, 0)).toBe(e.score ?? 0);
          expect(pillars.reduce((n, p) => n + p.weight, 0)).toBe(e.pillars ? 100 : 0);
          expect(pillars.every((p) => p.points <= p.weight)).toBe(true);
          // A failed gate puts the academy in the lowest band whatever its score.
          expect(pillars.some((p) => p.gateFailed) && e.band !== "below").toBe(false);
          expect(e.incidents12Months.kind).toBe("band");
          for (const node of walk(e))
            expect(node.path.split(".").pop()!, node.path).not.toMatch(CHILD_FIELDS);
        }
      });

      /** Every id of every kind in the sample world, as the head of licensing lists them. */
      const everyRef = async (t: ReturnType<AdapterUnderTest["make"]>) => {
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        const wall = await t.api.getWall();
        const map = await t.api.getMapAcademies();
        const visits = await t.api.listInspections({ from: "2026-10-01", to: "2026-12-31" });
        const ids = (kind: EntityRef["kind"], list: readonly string[]): EntityRef[] =>
          [...new Set(list)].map((id) => ({ kind, id }));
        const refs = [
          ...ids(
            "academy",
            map.branches.map((b) => b.academy.id),
          ),
          ...ids(
            "office",
            profile.organisation.offices.map((o) => o.id),
          ),
          ...ids(
            "area",
            profile.areas.map((a) => a.id),
          ),
          ...ids(
            "alert",
            wall.alerts.top.map((a) => a.id),
          ),
          ...ids(
            "inspection",
            visits.items.map((i) => i.id),
          ),
          ...ids(
            "case",
            [
              ...(await t.api.listCases()).items,
              ...(await t.api.listCases({ step: "closed" })).items,
            ].map((c) => c.id),
          ),
          ...ids(
            "request",
            (await t.api.listRequests()).items.map((r) => r.id),
          ),
        ];
        for (const kind of ["academy", "office", "area", "alert", "inspection", "case", "request"])
          if (!refs.some((r) => r.kind === kind)) throw new Error(`no sample ${kind}`);
        return refs;
      };
      /** The entity, or `null` when the answer is `not_found`; any other failure fails the test. */
      const entityOrNull = async (api: OversightApi, ref: EntityRef) => {
        try {
          return await api.getEntity(ref);
        } catch (e) {
          if (isApiError(e, "not_found")) return null;
          throw e;
        }
      };
      const relatedOf = (e: EntityView): readonly EntityRef[] => ("related" in e ? e.related : []);
      /** The alerts an official can list and open, or none when their role has no such list. */
      const openableAlerts = async (api: OversightApi) => {
        try {
          return (await api.getWall()).alerts.top.filter((a) => a.canOpen);
        } catch (e) {
          if (isApiError(e, "permission_denied")) return [];
          throw e;
        }
      };

      it("relates only to things that open, for every sample official", async () => {
        const t = adapter.make();
        const refs = await everyRef(t);
        const officials = await t.api.demo!.listDemoOfficials();
        expect(officials.length).toBeGreaterThanOrEqual(7);
        for (const official of officials) {
          await t.api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
          const who = `${official.id} (${official.role})`;
          let opened = 0;
          for (const ref of refs) {
            const e = await entityOrNull(t.api, ref);
            if (!e) continue;
            opened += 1;
            expect(e.kind, who).toBe(ref.kind);
            // Everything it relates to opens.
            for (const r of relatedOf(e)) {
              const target = await entityOrNull(t.api, r);
              expect(
                target?.kind,
                `${who}: ${ref.kind} ${ref.id} relates to ${r.kind} ${r.id}`,
              ).toBe(r.kind);
            }
          }
          expect(opened, who).toBeGreaterThan(0);
        }
      });

      it("counts as open on an academy only what the official can list", async () => {
        const t = adapter.make();
        const academies = (await everyRef(t)).filter((r) => r.kind === "academy");
        for (const official of await t.api.demo!.listDemoOfficials()) {
          await t.api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
          const who = `${official.id} (${official.role})`;
          const { can } = await t.api.getSession();
          const alerts = await openableAlerts(t.api);
          const cases = can.sections.includes("cases") ? (await t.api.listCases()).items : [];
          const visits = can.sections.includes("inspections")
            ? (await t.api.listInspections({ from: "2026-10-01", to: "2026-12-31" })).items
            : [];
          for (const ref of academies) {
            const e = await entityOrNull(t.api, ref);
            if (!e) continue;
            if (e.kind !== "academy") throw new Error("wrong kind");
            const own = (kind: EntityRef["kind"]) => e.related.filter((r) => r.kind === kind);
            // A role with the wall lists its alerts there; a role without the section has none.
            const listed = alerts.filter((a) => a.academy?.id === ref.id);
            const comparable = can.sections.includes("wall") || !can.sections.includes("alerts");
            expect(!comparable || e.open.alerts === listed.length, who).toBe(true);
            expect(own("alert").length, who).toBe(e.open.alerts);
            expect(e.open.cases, who).toBe(cases.filter((c) => c.academy.id === ref.id).length);
            expect(own("case").length, who).toBe(e.open.cases);
            expect(
              own("inspection").every((r) => visits.some((i) => i.id === r.id)),
              who,
            ).toBe(true);
            expect(can.sections.includes("requests") || e.open.requests === 0, who).toBe(true);
          }
        }
      });

      it("gives the analyst's academies no alert to open: the role has no alerts section", async () => {
        const t = adapter.make();
        const refs = await everyRef(t);
        await t.signInAs("analyst");
        expect((await t.api.getSession()).can.sections).not.toContain("alerts");
        let seen = 0;
        for (const ref of refs.filter((r) => r.kind === "academy")) {
          const e = await t.api.getEntity(ref);
          if (e.kind !== "academy") throw new Error("wrong kind");
          seen += 1;
          expect(e.open.alerts).toBe(0);
          expect(e.open.cases).toBe(0);
          expect(e.open.requests).toBe(0);
          expect(
            e.related.map((r) => r.kind).filter((k) => k !== "area" && k !== "office"),
          ).toEqual([]);
          for (const r of e.related) expect((await t.api.getEntity(r)).kind).toBe(r.kind);
        }
        expect(seen).toBe(11);
        for (const ref of refs.filter((r) => r.kind === "alert"))
          expect(await entityOrNull(t.api, ref)).toBeNull();
      });

      it("answers the call centre not_found for every kind outside its sections", async () => {
        const t = adapter.make();
        const refs = await everyRef(t);
        await t.signInAs("call_centre");
        const { can } = await t.api.getSession();
        expect([...can.sections].sort()).toEqual(["academies", "alerts", "calls"]);
        const messageOf = async (ref: EntityRef) => {
          const e = await t.api.getEntity(ref).catch((x: unknown) => x);
          if (!isApiError(e, "not_found")) throw new Error(`${ref.kind} ${ref.id} answered`);
          return e.message;
        };
        for (const kind of ["office", "area", "inspection", "case", "request"] as const) {
          const unknown = await messageOf({ kind, id: "none" });
          for (const ref of refs.filter((r) => r.kind === kind))
            expect(await messageOf(ref), `${kind} ${ref.id}`).toBe(unknown);
        }
        // Its own section: an academy opens, and relates to nothing the role cannot open.
        for (const ref of refs.filter((r) => r.kind === "academy")) {
          const e = await t.api.getEntity(ref);
          if (e.kind !== "academy") throw new Error("wrong kind");
          expect(e.related.filter((r) => r.kind !== "alert")).toEqual([]);
          expect(e.open).toMatchObject({ cases: 0, requests: 0 });
          expect(e.lastInspection?.id).toBeUndefined();
        }
      });

      it("answers an inspector not_found for an academy outside reach, as for one that does not exist", async () => {
        const t = adapter.make();
        const refs = (await everyRef(t)).filter((r) => r.kind === "academy");
        const officeOf = new Map<string, string>();
        for (const ref of refs) {
          const e = await t.api.getEntity(ref);
          if (e.kind !== "academy") throw new Error("wrong kind");
          officeOf.set(ref.id, e.officeId);
        }
        for (const nth of [0, 1]) {
          await t.signInAs("inspector", nth);
          const { reach } = await t.api.getSession();
          const missing = await t.api
            .getEntity({ kind: "academy", id: "aca_none" })
            .catch((e: unknown) => e);
          if (!isApiError(missing, "not_found")) throw new Error("an unknown id answered");
          const outside = refs.filter((r) => !reach.officeIds.includes(officeOf.get(r.id)!));
          const inside = refs.filter((r) => reach.officeIds.includes(officeOf.get(r.id)!));
          if (!outside.length || !inside.length) throw new Error("the sample reach is not partial");
          // The main area decides: a branch inside reach does not open an academy based elsewhere.
          for (const ref of outside) {
            const refused = await t.api.getEntity(ref).catch((e: unknown) => e);
            if (!isApiError(refused, "not_found")) throw new Error(`${ref.id} answered`);
            expect(refused.message).toBe(missing.message);
          }
          for (const ref of inside) expect((await t.api.getEntity(ref)).kind).toBe("academy");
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
          const { band } = figure.filter;
          const outside = band ? list.items.filter((r) => r.band !== band) : [];
          expect(outside).toEqual([]);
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
          // The oldest entry of a licence's history, when it has one, is its first issue.
          expect(page.licence.history.slice(-1).every((h) => h.kind === "first_issue")).toBe(true);
          for (const staff of page.staff ? [page.staff] : [])
            expect(staff.fullyVerified + staff.notVerified).toBe(staff.total);
          // Everything the activity opens is there.
          for (const opens of page.activity.flatMap((entry) => (entry.opens ? [entry.opens] : [])))
            expect((await t.api.getEntity(opens)).kind).toBe(opens.kind);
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
        expect(page.can).toEqual({
          planInspection: true,
          requestRecords: true,
          openCase: true,
          addNote: true,
        });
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
          addNote: true,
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
          for (const unscored of card.pillars ? [] : [card]) {
            expect(unscored.score).toBeNull();
            const provisionalOnes = unscored.band === "provisional" ? [unscored] : [];
            provisional += provisionalOnes.length;
            for (const waiting of provisionalOnes) {
              expect(waiting.provisional!.pillars).toHaveLength(7);
              expect(waiting.provisional!.scoreOn > waiting.provisional!.linkedOn).toBe(true);
            }
            for (const other of unscored.band === "provisional" ? [] : [unscored])
              expect(other.provisional).toBeUndefined();
          }
          if (!card.pillars) continue;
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
              for (const raise of s.whatWouldRaise ? [s.whatWouldRaise] : [])
                expect(raise.points).toBe(s.weight - s.points);
              expect(!s.gateFailed || (s.gate && s.points === 0)).toBe(true);
            }
          }
          expect(card.history[card.history.length - 1]!.score).toBe(card.score);
          expect(card.history.find((m) => m.packChange)?.month).toBe("2026-09-01");
          // A failed gate means the lowest band, and its pillar comes first.
          const failed = card.pillars.some((p) => p.gateFailed);
          expect(Boolean(card.failedGate)).toBe(failed);
          const gated = failed ? [card] : [];
          withGate += gated.length;
          for (const lowest of gated) {
            expect(lowest.band).toBe("below");
            expect(lowest.pillars![0]!.gateFailed).toBe(true);
            expect(lowest.pillars![0]!.standards.some((s) => s.gateFailed)).toBe(true);
            expect(lowest.failedGate!.caseId).toMatch(/-2026-027$/);
            expect(lowest.failedGate!.ifResolved).toEqual({ score: 53, band: "improving" });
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
          for (const share of staff.total < 20 ? [staff.summary.verifiedShare] : [])
            expect(share.kind).toBe("tooFew");
          for (const m of staff.items) {
            expect(m.name.en).toBeTruthy();
            expect(m.initials).toMatch(/^[A-Z]{2}$/);
            for (const c of Object.values(m.credentials)) {
              expect(statuses).toContain(c.status);
              for (const reference of c.maskedReference ? [c.maskedReference] : [])
                expect(reference).toMatch(/^[A-Z0-9]{4}$/);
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
          for (const expected of reason ? [reason] : [])
            expect((e as { reason?: string }).reason).toBe(expected);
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
          measureKinds: { pause_new_members: 1, suspension: 1 },
          lateAppeals: 1,
          notStarted: 0,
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
          for (const expected of more?.reason ? [more.reason] : [])
            expect(error.reason).toBe(expected);
          for (const field of more?.field ? [more.field] : [])
            expect(error.details.map((d) => d.field)).toContain(field);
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
        const issued = applied(
          await t.api.issueCaseStep({
            caseId: target.id,
            reason: REASON,
            secondApproverId: view.approvers[0]!.id,
            idempotencyKey: key(),
            ...steps[0]!,
          }),
        );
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
        const closed = applied(
          await t.api.issueCaseStep({
            caseId: target.id,
            kind: "close",
            reason: "The approval arrived and was verified on site.",
            idempotencyKey: key(),
          }),
        );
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
            for (const n of shownCounts(answer)) expect(n).toBeGreaterThanOrEqual(profile.minCount);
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
        const unlistedKeys: string[] = [];
        for (const { path, value } of answers.flatMap((a) => walk(a))) {
          const name = path.split(".").pop()!;
          if (typeof value === "string") {
            const isListed =
              name === "consequenceKey"
                ? listed("inspectionConsequence", value)
                : name === "reasonKey"
                  ? listed("closureReason", value)
                  : name === "standardKey" || name === "textKey"
                    ? listed("standard", value)
                    : name === "titleKey"
                      ? listed("standard", value) || listed("caseTitle", value)
                      : true;
            if (!isListed) unlistedKeys.push(`${path} ${value}`);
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
        expect(unlistedKeys).toEqual([]);
        expect(textRefs).toBeGreaterThan(100);
      });
    });

    describe("safeguarding (counts and times only)", () => {
      it("gives the board's counts, by office, and nothing by academy outside the safeguarding role", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const s = await t.api.getSafeguarding();
        expect(s.kpis.concernsRaised30Days).toEqual({ kind: "exact", n: 17 });
        expect(s.kpis.triage!.rate).toEqual({ kind: "value", pct: 94, base: 212 });
        expect(s.kpis.triage!.onTime).toEqual({ kind: "exact", n: 199 });
        expect(s.kpis.triageOverdueNow).toEqual({ kind: "exact", n: 1 });
        expect(s.kpis.referrals30Days).toEqual({ kind: "exact", n: 3 });
        expect(s.kpis.referralsAllWithinTime).toBe(true);
        expect(s.kpis.namedLead).toEqual({ withLead: 207, of: 214 });
        expect(s.kpis.training.pct).toBe(88);
        // The offices add up to the jurisdiction.
        expect(s.byOffice).toHaveLength(3);
        const exact = (c: { kind: string; n?: number }) => (c.kind === "exact" ? c.n! : Number.NaN);
        expect(s.byOffice.reduce((n, o) => n + exact(o.concernsRaised30Days), 0)).toBe(17);
        expect(s.byOffice.reduce((n, o) => n + exact(o.triage!.of), 0)).toBe(212);
        expect(s.byOffice.reduce((n, o) => n + exact(o.triageOverdueNow!), 0)).toBe(1);
        expect(s.byOffice.reduce((n, o) => n + o.namedLead.withLead, 0)).toBe(207);
        expect(s.byOffice.reduce((n, o) => n + o.training.trained, 0)).toBe(
          s.kpis.training.trained,
        );
        expect(s.bySeverity.map((x) => x.severity)).toEqual(["immediate", "high", "medium", "low"]);
        expect(s.bySeverity.reduce((n, x) => n + exact(x.of), 0)).toBe(212);
        // By academy: for the safeguarding lead, and the answer says who that is.
        expect(s.byAcademy).toBeNull();
        expect(s.can).toEqual({ viewByAcademy: false, askForLead: false });
        const lead = (await t.api.demo!.listDemoOfficials()).find(
          (o) => o.role === "safeguarding_lead",
        )!;
        expect(s.restrictedTo?.id).toBe(lead.id);
        expect(s.overdue).toHaveLength(1);
        expect(s.overdue[0]).toMatchObject({ academy: null, restricted: true, hoursOver: 3 });
        // Which academies name no lead is a public fact; asking for one is the lead's.
        expect(s.withoutLead.total).toBe(7);
        expect(s.withoutLead.more).toEqual({ total: 5, applicants: 3, provisional: 2 });
        expect(s.withoutLead.items).toHaveLength(2);
        expect(s.withoutLead.items.every((a) => !a.canAsk && a.asked === null)).toBe(true);

        await t.signInAs("safeguarding_lead");
        const mine = await t.api.getSafeguarding();
        expect(mine.restrictedTo).toBeNull();
        expect(mine.byAcademy!.total).toBe(214);
        expect(mine.byAcademy!.items.length).toBeGreaterThanOrEqual(6);
        // Overdue first, with the academy named to her only.
        expect(mine.byAcademy!.items[0]).toMatchObject({
          concerns30Days: 2,
          triage12Months: { onTime: 4, of: 5 },
          overdueNow: 1,
          lead: "lead_only",
        });
        expect(mine.overdue[0]!.academy?.id).toBe(mine.byAcademy!.items[0]!.academy.id);
        // The named academies never count more than their office does.
        for (const office of mine.byOffice) {
          const rows = mine.byAcademy!.items.filter((r) => r.officeId === office.officeId);
          expect(rows.reduce((n, r) => n + r.concerns30Days, 0)).toBeLessThanOrEqual(
            exact(office.concernsRaised30Days),
          );
          expect(rows.reduce((n, r) => n + r.referrals30Days, 0)).toBeLessThanOrEqual(
            exact(office.referrals30Days),
          );
        }
      });

      it("cuts to reach and a view filter, bands below an office, and refuses a role without the section", async () => {
        const t = adapter.make();
        await t.signInAs("inspector");
        await expect(t.api.getSafeguarding()).rejects.toSatisfy((e) =>
          isApiError(e, "permission_denied"),
        );
        await t.signInAs("safeguarding_lead");
        const { profile } = await t.api.getSession();
        const office = profile.organisation.offices.find((o) => o.areaIds.length > 1)!;
        const one = await t.api.getSafeguarding({ scope: office.id });
        expect(one.byOffice.map((o) => o.officeId)).toEqual([office.id]);
        expect(one.kpis.concernsRaised30Days.kind).toBe("exact");
        expect(one.bySeverity).toEqual([]);
        expect(one.byAcademy!.items.every((r) => r.officeId === office.id)).toBe(true);
        // A single area is below the office: bands and no rate, even for the lead's totals.
        const area = await t.api.getSafeguarding({ scope: office.areaIds[0]! });
        expect(area.byOffice).toEqual([]);
        expect(area.kpis.concernsRaised30Days.kind).toBe("band");
        expect(area.kpis.triage!.rate).toEqual({ kind: "tooFew" });
        expect(area.withoutLead.more.applicants).toBeUndefined();
        await expect(t.api.getSafeguarding({ scope: "off_nowhere" })).rejects.toSatisfy((e) =>
          isApiError(e, "not_found"),
        );
      });

      it("lets only the safeguarding lead ask an academy for a lead, once", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const target = (await t.api.getSafeguarding()).withoutLead.items[0]!;
        await expect(
          t.api.requestSafeguardingLead({ academyId: target.academy.id, idempotencyKey: key() }),
        ).rejects.toSatisfy((e) => isApiError(e, "permission_denied"));
        await t.signInAs("safeguarding_lead");
        const before = await t.api.getSafeguarding();
        expect(before.withoutLead.items.every((a) => a.canAsk)).toBe(true);
        await expect(
          t.api.requestSafeguardingLead({ academyId: "aca_nowhere", idempotencyKey: key() }),
        ).rejects.toSatisfy((e) => isApiError(e, "not_found"));
        const named = before.byAcademy!.items.find((r) => r.lead !== "none")!;
        await expect(
          t.api.requestSafeguardingLead({ academyId: named.academy.id, idempotencyKey: key() }),
        ).rejects.toSatisfy(
          (e) => isApiError(e, "failed_precondition") && e.reason === "lead_already_named",
        );
        const idempotencyKey = key();
        const asked = await t.api.requestSafeguardingLead({
          academyId: target.academy.id,
          idempotencyKey,
        });
        expect(asked.asked).toMatchObject({ on: "2026-11-14", dueOn: "2026-11-28" });
        expect(asked.canAsk).toBe(false);
        // The same key again answers the same and asks nobody twice.
        expect(
          await t.api.requestSafeguardingLead({ academyId: target.academy.id, idempotencyKey }),
        ).toEqual(asked);
        await expect(
          t.api.requestSafeguardingLead({ academyId: target.academy.id, idempotencyKey: key() }),
        ).rejects.toSatisfy(
          (e) => isApiError(e, "failed_precondition") && e.reason === "already_asked",
        );
        const after = await t.api.getSafeguarding();
        const row = after.withoutLead.items.find((a) => a.academy.id === target.academy.id)!;
        expect(row.asked?.by.id).toBe((await t.api.getSession()).official.id);
        // Asking names no lead: the count stays until the academy answers.
        expect(after.withoutLead.total).toBe(7);
      });
    });

    describe("reports (catalogue, the monthly report, exports)", () => {
      it("lists fifteen reports in five groups, the scheduled sends and each official's own stars", async () => {
        const t = adapter.make();
        await t.signInAs("call_centre");
        await expect(t.api.listReports()).rejects.toSatisfy((e) =>
          isApiError(e, "permission_denied"),
        );
        await t.signInAs("head_of_licensing");
        const c = await t.api.listReports();
        expect(c.groups.map((g) => g.group)).toEqual([
          "licensing",
          "people",
          "safety",
          "participation",
          "inspections_cases",
        ]);
        expect(c.groups.reduce((n, g) => n + g.reports.length, 0)).toBe(15);
        expect(c.counts).toEqual({ reports: 15, starred: 3, scheduled: 3, exportsThisMonth: 26 });
        expect(c.composed.map((r) => r.id)).toContain("minister_monthly");
        const all = [...c.composed, ...c.groups.flatMap((g) => g.reports)];
        const listed = OVERSIGHT_TEXT_KEYS.report as readonly string[];
        for (const r of all) {
          expect(listed, r.id).toContain(r.titleKey);
          expect(listed, r.id).toContain(r.descriptionKey);
        }
        // The minister's report goes out on the 1st, to the chairman, and once had to be sent again.
        const monthly = c.scheduled.find((s) => s.reportId === "minister_monthly")!;
        expect(monthly.schedule).toEqual({ every: "month", dayOfMonth: 1, time: "06:00" });
        expect(monthly.format).toBe("pdf");
        const chairman = (await t.api.demo!.listDemoOfficials()).find(
          (o) => o.role === "chairman",
        )!;
        expect(monthly.recipients).toMatchObject([
          { kind: "official", official: { id: chairman.id } },
        ]);
        expect(monthly.lastSend!.retried?.reasonKey).toBe("mail_service_no_answer");
        expect(monthly.lastSend!.at.slice(11, 16)).toBe("06:10");
        // One report is another role's: listed, locked, and it says whose.
        const locked = all.filter((r) => r.locked);
        expect(locked.map((r) => r.id)).toEqual(["safeguarding_timeliness"]);
        expect(locked[0]!.restrictedTo).toBeTruthy();

        // A star is the official's own.
        await expect(
          t.api.setReportStarred({
            reportId: "no_such_report",
            starred: true,
            idempotencyKey: key(),
          }),
        ).rejects.toSatisfy((e) => isApiError(e, "not_found"));
        await t.api.setReportStarred({
          reportId: "minister_monthly",
          starred: false,
          idempotencyKey: key(),
        });
        await t.api.setReportStarred({
          reportId: "cases_enforcement",
          starred: true,
          idempotencyKey: key(),
        });
        const mine = await t.api.listReports();
        expect(mine.counts.starred).toBe(3);
        expect(mine.composed.find((r) => r.id === "minister_monthly")!.starred).toBe(false);
        await t.signInAs("safeguarding_lead");
        const hers = await t.api.listReports();
        expect(hers.composed.find((r) => r.id === "minister_monthly")!.starred).toBe(true);
        expect(hers.groups.flatMap((g) => g.reports).some((r) => r.locked)).toBe(false);
      });

      it("gives the minister's monthly report as data, suppressed like the screens", async () => {
        const t = adapter.make();
        await t.signInAs("analyst");
        const { profile } = await t.api.getSession();
        const r = await t.api.getMinisterReport();
        expect(r.month).toBe("2026-11");
        expect(r.headline).toEqual({
          academies: 214,
          licensed: 201,
          athletes: { kind: "value", n: 18460 },
          staffVerifiedPct: 92,
          medianScore: 74,
        });
        expect(r.headlines.map((h) => h.kind)).toEqual([
          "licences_expiring",
          "corrective_overdue_office",
          "sport_growth",
        ]);
        expect(r.bands).toMatchObject({ meets: 121, improving: 41, below: 16, provisional: 23 });
        const sum = (pick: (o: (typeof r.bandsByOffice)[number]) => number) =>
          r.bandsByOffice.reduce((n, o) => n + pick(o), 0);
        expect([
          sum((o) => o.meets),
          sum((o) => o.improving),
          sum((o) => o.below),
          sum((o) => o.provisional),
          sum((o) => o.notScored),
          sum((o) => o.academies),
        ]).toEqual([121, 41, 16, 23, 13, 214]);
        for (const o of r.bandsByOffice)
          expect(o.meets + o.improving + o.below + o.provisional + o.notScored).toBe(o.academies);
        expect(r.expiring.buckets.map((b) => b.count)).toEqual([2, 3, 1, 3]);
        expect(r.licences).toMatchObject({ licensed: 201, withConditions: 6, applications: 7 });
        expect(Object.values(r.licences.reportsThrough).reduce((a, b) => a + b, 0)).toBe(214);
        expect(r.inspections).toMatchObject({ thisMonth: 23, done: 14, today: 4, unannounced: 5 });
        expect(r.inspections.onIssueDay).toHaveLength(4);
        expect(r.safety.incidents.total).toEqual({ kind: "exact", n: 126 });
        expect(r.safety.concernsRaised30Days).toEqual({ kind: "exact", n: 17 });
        expect(r.safety.triagedOnTime).toEqual({ kind: "value", pct: 94, base: 212 });
        expect(r.safety.trainingCoveragePct).toBe(88);
        expect(r.cases).toMatchObject({
          open: 14,
          byStep: { notice: 6, warning: 4, fine_reference: 2, measure: 2 },
          measuresInForce: { total: 2, pauses: 1, suspensions: 1 },
        });
        expect(r.cases.onRegister).toMatchObject({
          pausedUntil: "2027-02-14",
          appealInProgress: true,
        });
        expect(r.nextMonth.pack).toMatchObject({
          version: "4",
          inForceFrom: "2027-02-01",
          graceDays: 60,
          academiesAffected: 38,
        });
        expect(OVERSIGHT_TEXT_KEYS.packChange as readonly string[]).toContain(
          r.nextMonth.pack.changeKey,
        );
        expect(r.footer).toMatchObject({ aggregatedOnly: true, noChildNamed: true });
        expect(r.footer.floor).toBe(Math.max(6, profile.minCount));

        // The small table: true totals, and never exactly one hidden cell in a row or a column.
        const small = r.participation.girlsInSmallSports;
        expect(small.total).toEqual({ kind: "value", n: 804 });
        expect(small.totals).toEqual([114, 296, 301, 93].map((n) => ({ kind: "value", n })));
        expect(small.hidden.underFloor).toBeGreaterThan(0);
        const hidden = (cells: readonly Count[]) =>
          cells.filter((c) => c.kind === "suppressed").length;
        for (const row of small.rows) expect(hidden(row.cells), row.sport).not.toBe(1);
        small.ageBands.forEach((band, i) =>
          expect(hidden(small.rows.map((row) => row.cells[i]!)), band).not.toBe(1),
        );
        for (const hiddenCounts of profile.minCount === 6 ? [small.hidden] : [])
          expect(hiddenCounts).toEqual({ underFloor: 1, secondary: 3 });
        for (const n of shownCounts(r)) expect(n).toBeGreaterThanOrEqual(profile.minCount);
        for (const node of walk(r)) expect(node.path.split(".").pop()!).not.toMatch(CHILD_FIELDS);

        expect((await t.api.getMinisterReport({ month: "2026-11" })).month).toBe("2026-11");
        await expect(t.api.getMinisterReport({ month: "2026-10" })).rejects.toSatisfy((e) =>
          isApiError(e, "not_found"),
        );
        await t.signInAs("inspector");
        await expect(t.api.getMinisterReport()).rejects.toSatisfy((e) =>
          isApiError(e, "permission_denied"),
        );
      });

      it("records every export, once per key, with what suppression did to it", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const before = await t.api.listReportExports();
        expect(before).toMatchObject({ thisMonth: 26, keptYears: 7 });
        expect(before.items).toHaveLength(4);
        expect(before.items[0]!.suppression).toEqual({ underFloor: 2, hidden: 6 });
        expect(before.items[1]!.suppression).toBeNull();
        const refused = (reportId: string, format: string) =>
          t.api.recordReportExport({ reportId, format: format as "pdf", idempotencyKey: key() });
        await expect(refused("no_such_report", "pdf")).rejects.toSatisfy((e) =>
          isApiError(e, "not_found"),
        );
        await expect(refused("minister_monthly", "csv")).rejects.toSatisfy((e) =>
          isApiError(e, "invalid_argument"),
        );
        // A report that is another role's cannot be exported by asking for it by id.
        await expect(refused("safeguarding_timeliness", "pdf")).rejects.toSatisfy((e) =>
          isApiError(e, "permission_denied"),
        );
        const idempotencyKey = key();
        const line = await t.api.recordReportExport({
          reportId: "minister_monthly",
          format: "pdf",
          idempotencyKey,
        });
        expect(line.by.id).toBe((await t.api.getSession()).official.id);
        expect(line.suppression).not.toBeNull();
        expect(
          await t.api.recordReportExport({
            reportId: "minister_monthly",
            format: "pdf",
            idempotencyKey,
          }),
        ).toEqual(line);
        const after = await t.api.listReportExports();
        expect(after.thisMonth).toBe(27);
        expect(after.items).toHaveLength(5);
        expect(after.items[0]).toEqual(line);
        expect((await t.api.listReports()).counts.exportsThisMonth).toBe(27);
        await t.signInAs("inspector");
        await expect(refused("minister_monthly", "pdf")).rejects.toSatisfy((e) =>
          isApiError(e, "permission_denied"),
        );
      });
    });

    describe("requests (named records, level D)", () => {
      const REASON = "The committee needs the dates of the check to decide the appeal.";
      const tabs = async (api: OversightApi) => (await api.listRequests()).counts;

      it("lists the year's requests with the board's counts, by tab and in pages", async () => {
        const t = adapter.make();
        for (const role of ["inspector", "safeguarding_lead", "analyst"]) {
          await t.signInAs(role);
          await expect(t.api.listRequests()).rejects.toSatisfy((e) =>
            isApiError(e, "permission_denied"),
          );
        }
        await t.signInAs("head_of_licensing");
        const all = await t.api.listRequests();
        expect(all.counts).toEqual({ all: 11, open: 2, shared: 1, refused: 1, closed: 7 });
        expect(all.total).toBe(11);
        expect(all.summary).toMatchObject({
          thisYear: 11,
          shared: 8,
          refused: 1,
          open: 2,
          awaitingApprover: 1,
          awaitingAcademy: 1,
        });
        expect(all.summary.readableNow).toHaveLength(1);
        expect(all.summary.readableNow[0]!.until.slice(0, 16)).toBe("2026-11-21T16:40");
        expect((await t.api.getSession()).counts.requests).toBe(2);
        // Newest first, every one approved by someone other than its asker.
        expect(all.items.map((r) => r.id.slice(-4)).slice(0, 5)).toEqual([
          "0115",
          "0114",
          "0113",
          "0109",
          "0108",
        ]);
        for (const r of all.items) {
          expect(r.approver.id, r.id).not.toBe(r.askedBy.id);
          expect(r.download).toBe(false);
          expect(r.reasonText ?? r.reason, r.id).toBeTruthy();
        }
        const open = await t.api.listRequests({ tab: "open" });
        expect(open.items.map((r) => r.status)).toEqual(["awaiting_approval", "awaiting_academy"]);
        expect(open.items[1]!.answerBy).toBe("2026-11-19");
        const refused = (await t.api.listRequests({ tab: "refused" })).items[0]!;
        expect(refused.refusal?.reason.key).toBe("not_covered_by_standard");
        expect(refused.shared).toBeUndefined();
        const shared = (await t.api.listRequests({ tab: "shared" })).items[0]!;
        expect(shared).toMatchObject({
          recordKind: "incident_report",
          includeIdentity: false,
          shared: { familyTold: true },
          can: { openView: true },
        });
        const page = await t.api.listRequests({ tab: "closed", limit: 3 });
        expect(page.items).toHaveLength(3);
        expect(page.total).toBe(7);
        const rest = await t.api.listRequests({
          tab: "closed",
          limit: 100,
          cursor: page.nextCursor,
        });
        expect(rest.items).toHaveLength(4);
        expect(rest.nextCursor).toBeUndefined();
      });

      it("offers only the kinds the pack allows, never a medical or safeguarding record", async () => {
        const t = adapter.make();
        await t.signInAs("chairman");
        await expect(t.api.getRequestOptions()).rejects.toSatisfy((e) =>
          isApiError(e, "permission_denied"),
        );
        await t.signInAs("head_of_licensing");
        const me = (await t.api.getSession()).official.id;
        const o = await t.api.getRequestOptions();
        expect(o.recordKinds.map((k) => k.kind)).toEqual([
          "incident_report",
          "session_register",
          "staff_credential",
          "complaint_file",
        ]);
        expect(o.neverShared).toEqual({ medical: true, safeguarding: true });
        expect(o).toMatchObject({ maxDays: 7, reasonLength: { min: 20, max: 500 } });
        expect(o.downloadAllowed).toBe(false);
        expect(o.legalBases.length).toBeGreaterThan(0);
        expect(o.legalBases.every((b) => b.label.en.length > 0)).toBe(true);
        expect(o.approvers.length).toBeGreaterThan(0);
        expect(o.approvers.some((a) => a.official.id === me)).toBe(false);
        expect(o.approvers.some((a) => a.senior)).toBe(true);
      });

      it("checks a new request, keeps it once per key and counts it everywhere", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const me = (await t.api.getSession()).official.id;
        const options = await t.api.getRequestOptions();
        const academies = (await t.api.listAcademies({ limit: 100 })).items;
        const academy = academies.find((a) => a.licence.status === "licensed")!;
        const applicant = academies.find((a) => a.licence.status === "applicant")!;
        const analyst = (await t.api.demo!.listDemoOfficials()).find((x) => x.role === "analyst")!;
        const good = {
          academyId: academy.academy.id,
          recordKind: "complaint_file" as const,
          scope: { recordRef: "The complaint about changed session times" },
          legalBasisId: options.legalBases[0]!.id,
          reason: REASON,
          days: 3,
          includeIdentity: false,
          download: false as const,
          approverId: options.approvers[0]!.official.id,
        };
        const refusedWith = async (
          input: Record<string, unknown>,
          code: string,
          more?: { reason?: string; field?: string },
        ) => {
          const e = await t.api
            .createRequest({ ...good, idempotencyKey: key(), ...input } as never)
            .catch((x: unknown) => x);
          expect(isApiError(e), JSON.stringify(input)).toBe(true);
          const error = e as { code: string; reason?: string; details: { field: string }[] };
          expect(error.code, JSON.stringify(input)).toBe(code);
          for (const expected of more?.reason ? [more.reason] : [])
            expect(error.reason).toBe(expected);
          for (const field of more?.field ? [more.field] : [])
            expect(error.details.map((d) => d.field)).toContain(field);
        };
        // Medical and safeguarding records are never shared through a request.
        await refusedWith({ recordKind: "medical_record" }, "invalid_argument", {
          field: "recordKind",
        });
        await refusedWith({ recordKind: "safeguarding_case" }, "invalid_argument", {
          field: "recordKind",
        });
        await refusedWith({ reason: "Too short." }, "invalid_argument", { field: "reason" });
        await refusedWith({ reason: "x".repeat(501) }, "invalid_argument", { field: "reason" });
        await refusedWith({ days: 8 }, "invalid_argument", { field: "days" });
        await refusedWith({ days: 0 }, "invalid_argument", { field: "days" });
        await refusedWith({ scope: {} }, "invalid_argument", { field: "scope" });
        await refusedWith({ download: true }, "invalid_argument", { field: "download" });
        await refusedWith({ legalBasisId: "none" }, "invalid_argument", { field: "legalBasisId" });
        // A staff credential is about an adult: there is no child's identity to ask for.
        await refusedWith({ includeIdentity: true }, "invalid_argument", {
          field: "includeIdentity",
        });
        await refusedWith({ academyId: "aca_nowhere" }, "not_found");
        await refusedWith({ academyId: applicant.academy.id }, "failed_precondition", {
          reason: "no_licence_yet",
        });
        // Four eyes: never the asker, and only an official who may approve.
        await refusedWith({ approverId: me }, "failed_precondition", { reason: "same_approver" });
        await refusedWith({ approverId: analyst.id }, "failed_precondition", {
          reason: "approver_not_allowed",
        });
        expect(await tabs(t.api)).toMatchObject({ all: 11, open: 2 });

        const idempotencyKey = key();
        const made = await t.api.createRequest({ ...good, idempotencyKey });
        expect(made).toMatchObject({
          status: "awaiting_approval",
          recordKind: "complaint_file",
          reason: REASON,
          days: 3,
          approvedAt: null,
          openings: 0,
          can: { approve: false, decline: false, openView: false, close: false },
        });
        expect(made.id.slice(-4)).toBe("0116");
        expect(made.askedBy.id).toBe(me);
        expect(await t.api.createRequest({ ...good, idempotencyKey })).toEqual(made);
        expect(await tabs(t.api)).toMatchObject({ all: 12, open: 3 });
        expect((await t.api.listRequests()).items[0]!.id).toBe(made.id);
        expect((await t.api.getSession()).counts.requests).toBe(3);
        // Another role with reach but without the capability cannot ask.
        await t.signInAs("chairman");
        await refusedWith({}, "permission_denied");
      });

      it("is approved twice: never by the asker, and then the record can be read", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const waiting = (await t.api.listRequests({ tab: "open" })).items.find(
          (r) => r.status === "awaiting_approval",
        )!;
        expect(waiting.can).toEqual({
          approve: false,
          decline: false,
          openView: false,
          close: false,
        });
        const own = (call: "approveRequest" | "declineRequest") =>
          t.api[call]({ requestId: waiting.id, reason: REASON, idempotencyKey: key() });
        await expect(own("approveRequest")).rejects.toSatisfy(
          (e) => isApiError(e, "failed_precondition") && e.reason === "own_request",
        );
        await expect(own("declineRequest")).rejects.toSatisfy(
          (e) => isApiError(e, "failed_precondition") && e.reason === "own_request",
        );
        // Not shared yet: there is nothing to read, for anyone.
        await expect(t.api.getRequestView({ requestId: waiting.id })).rejects.toSatisfy((e) =>
          isApiError(e, "not_found"),
        );

        await t.signInAs("chairman");
        const chairman = (await t.api.getSession()).official.id;
        const asked = (await t.api.listRequests({ tab: "open" })).items.find(
          (r) => r.id === waiting.id,
        )!;
        expect(asked.can).toMatchObject({ approve: true, decline: true });
        await expect(
          t.api.approveRequest({ requestId: "XX-2026-9999", idempotencyKey: key() }),
        ).rejects.toSatisfy((e) => isApiError(e, "not_found"));
        const idempotencyKey = key();
        const approved = applied(
          await t.api.approveRequest({ requestId: waiting.id, idempotencyKey }),
        );
        expect(approved.approver.id).toBe(chairman);
        expect(approved.approvedAt).toBeTruthy();
        // The authority's approval asks the academy: nothing is shared until the academy answers.
        expect(approved.status).toBe("awaiting_academy");
        expect(approved.answerBy).toBeTruthy();
        expect(approved.shared).toBeUndefined();
        expect(approved.can.openView).toBe(false);
        expect(await t.api.approveRequest({ requestId: waiting.id, idempotencyKey })).toEqual(
          approved,
        );
        await expect(
          t.api.approveRequest({ requestId: waiting.id, idempotencyKey: key() }),
        ).rejects.toSatisfy(
          (e) => isApiError(e, "failed_precondition") && e.reason === "not_awaiting_approval",
        );
        expect(await tabs(t.api)).toMatchObject({ all: 11, open: 2, shared: 1 });
        // Not shared yet: there is still nothing to read, for the asker and the approver alike.
        await expect(t.api.getRequestView({ requestId: waiting.id })).rejects.toSatisfy((e) =>
          isApiError(e, "not_found"),
        );
        // The academy's owner shares it in the academy's own console (the academy side's call).
        const shared = await shareAsAcademy(t.api, waiting.id, waiting.academy.id);
        expect(shared.state).toBe("shared");
        expect((await t.api.listRequests({ tab: "shared" })).items.map((r) => r.id)).toContain(
          waiting.id,
        );
        expect(await tabs(t.api)).toMatchObject({ all: 11, open: 1, shared: 2 });
        expect(
          (await t.api.listRequests({ tab: "shared" })).items.find((r) => r.id === waiting.id)!.can
            .openView,
        ).toBe(true);

        // Both officials of the request can read it; it names an adult and no child.
        const view = await t.api.getRequestView({ requestId: waiting.id });
        expect(view.record.kind).toBe("staff_credential");
        expect(view.logged).toHaveLength(3);
        expect(view.request.openings).toBe(1);
        for (const node of walk(view))
          expect(node.path.split(".").pop()!).not.toMatch(CHILD_FIELDS);
        await t.signInAs("head_of_licensing");
        expect((await t.api.getRequestView({ requestId: waiting.id })).request.openings).toBe(2);

        // Declining needs a reason, and tells the academy nothing.
        const options = await t.api.getRequestOptions();
        const academy = (await t.api.listAcademies({ limit: 100 })).items.find(
          (a) => a.licence.status === "licensed",
        )!;
        const second = await t.api.createRequest({
          academyId: academy.academy.id,
          recordKind: "session_register",
          scope: { date: "2026-11-09" },
          legalBasisId: options.legalBases[0]!.id,
          reason: REASON,
          days: 1,
          includeIdentity: false,
          download: false,
          approverId: options.approvers[0]!.official.id,
          idempotencyKey: key(),
        });
        await t.signInAs("chairman");
        await expect(
          t.api.declineRequest({ requestId: second.id, idempotencyKey: key() }),
        ).rejects.toSatisfy((e) => isApiError(e, "invalid_argument"));
        const declined = await t.api.declineRequest({
          requestId: second.id,
          reason: "The basis cited does not cover a session register.",
          idempotencyKey: key(),
        });
        expect(declined.status).toBe("declined");
        expect(declined.shared).toBeUndefined();
        expect(declined.declined?.by.id).toBe(chairman);
        await expect(t.api.getRequestView({ requestId: second.id })).rejects.toSatisfy((e) =>
          isApiError(e, "not_found"),
        );
        expect((await t.api.listRequests({ tab: "closed" })).items[0]!.id).toBe(second.id);
      });

      it("shows a shared record read only, with a reference for the child and every opening kept", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const session = await t.api.getSession();
        const shared = (await t.api.listRequests({ tab: "shared" })).items[0]!;
        const before = await t.api.listRequestOpenings({ requestId: shared.id });
        expect(before).toHaveLength(shared.openings);
        const view = await t.api.getRequestView({ requestId: shared.id });
        expect(view.watermark).toEqual({
          official: session.official.name,
          requestId: shared.id,
          at: session.now,
        });
        expect(view.download).toBe(false);
        expect(view.readableUntil).toBe(shared.readableUntil);
        expect(view.daysLeft).toBe(7);
        expect(view.logged).toEqual(["authority_audit", "academy_log", "family_access_log"]);
        const record = view.record;
        if (record.kind !== "incident_report") throw new Error("the sample record is an incident");
        // The child is a reference. No name exists, whatever the scope.
        expect(record.athlete.athleteRef).toMatch(/^ATH-•••• \d{4}$/);
        expect(record.athlete.identity).toEqual({ requested: false });
        expect(record.medicalShared).toBe(false);
        expect(record.signOff.state).toBe("signed_off");
        expect(record.staffOnDuty.length).toBeGreaterThan(0);
        expect(OVERSIGHT_TEXT_KEYS.sharedRecord as readonly string[]).toContain(
          record.whatHappened.key,
        );
        for (const node of walk(view))
          expect(node.path.split(".").pop()!).not.toMatch(CHILD_FIELDS);
        // Reading is an opening: one more each time, newest first.
        const after = await t.api.listRequestOpenings({ requestId: shared.id });
        expect(after).toHaveLength(before.length + 1);
        expect(after[0]).toEqual(view.opening);
        expect(after[0]!.official.id).toBe(session.official.id);
        expect((await t.api.listRequests({ tab: "shared" })).items[0]!.openings).toBe(
          shared.openings + 1,
        );

        // A request whose time is over says so, with its end; one not shared is not there at all.
        const closed = (await t.api.listRequests({ tab: "closed" })).items;
        const ended = closed.find((r) => r.shared && r.askedBy.id === session.official.id)!;
        expect(ended.can.openView).toBe(false);
        const e = await t.api.getRequestView({ requestId: ended.id }).catch((x: unknown) => x);
        expect(isApiError(e, "failed_precondition")).toBe(true);
        expect((e as { reason?: string }).reason).toBe("expired");
        expect((e as { details: { field: string; message: string }[] }).details[0]).toEqual({
          field: "readableUntil",
          message: ended.endedAt,
        });
        const refused = (await t.api.listRequests({ tab: "refused" })).items[0]!;
        for (const requestId of [refused.id, "XX-2026-9999"])
          await expect(t.api.getRequestView({ requestId })).rejects.toSatisfy((x) =>
            isApiError(x, "not_found"),
          );
        // Identity in scope is still no name in this contract.
        const withIdentity = closed.find((r) => r.includeIdentity)!;
        expect(withIdentity.approver.id).toBe(
          (await t.api.demo!.listDemoOfficials()).find((o) => o.role === "chairman")!.id,
        );

        // The approver may read it too; a role without the section has nothing.
        await t.signInAs("chairman");
        expect((await t.api.getRequestView({ requestId: shared.id })).opening.official.id).not.toBe(
          session.official.id,
        );
        await t.signInAs("safeguarding_lead");
        await expect(t.api.getRequestView({ requestId: shared.id })).rejects.toSatisfy((x) =>
          isApiError(x, "permission_denied"),
        );
        await expect(t.api.listRequestOpenings({ requestId: shared.id })).rejects.toSatisfy((x) =>
          isApiError(x, "permission_denied"),
        );
      });

      it("opens a request as a drawer for the requests role only, and counts it on its academy", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const shared = (await t.api.listRequests({ tab: "shared" })).items[0]!;
        const entity = await t.api.getEntity({ kind: "request", id: shared.id });
        if (entity.kind !== "request") throw new Error("not a request");
        expect(entity.status).toBe("shared");
        expect(entity.related).toContainEqual({ kind: "academy", id: shared.academy.id });
        expect(entity.can).toMatchObject({ openPage: true, openView: true });
        const academy = await t.api.getEntity({ kind: "academy", id: shared.academy.id });
        if (academy.kind !== "academy") throw new Error("not an academy");
        expect(academy.open.requests).toBe(1);
        await expect(t.api.getEntity({ kind: "request", id: "XX-2026-9999" })).rejects.toSatisfy(
          (e) => isApiError(e, "not_found"),
        );
        // Not `permission_denied`: a drawer address can be shared, and must not leak.
        for (const role of ["inspector", "safeguarding_lead", "analyst"]) {
          await t.signInAs(role);
          await expect(t.api.getEntity({ kind: "request", id: shared.id })).rejects.toSatisfy((e) =>
            isApiError(e, "not_found"),
          );
        }
      });
    });

    describe("register (public)", () => {
      /** Fields the public register never carries: a score, or a number about people. */
      const NOT_PUBLIC = /^(score|points|athletes|staff|incidents.*|concerns.*|fine.*|findings)$/i;

      it("answers with nobody signed in, at level A only", async () => {
        const { api } = adapter.make();
        await expect(api.getSession()).rejects.toSatisfy((e) => isApiError(e, "unauthenticated"));
        const ctx = await api.getRegisterContext();
        expect(ctx.authority.shortName).toBeTruthy();
        expect(ctx.emergencyNumbers.length).toBeGreaterThan(0);
        expect(ctx.contact.email).toMatch(/\.example$/);
        expect(ctx.academies).toBe(214);
        expect(ctx.profile).not.toHaveProperty("minCount");
        expect(ctx.profile).not.toHaveProperty("signInMethods");
        const page = await api.searchRegister();
        expect(page.total).toBe(214);
        expect(page.items.length).toBeGreaterThanOrEqual(10);
        expect(page.items.map((c) => c.name.en)).toEqual(
          page.items.map((c) => c.name.en).sort((a, b) => a.localeCompare(b)),
        );
        // Only academies that hold a licence: an applicant is not on the register.
        expect(page.items.some((c) => c.licence.status === "applicant")).toBe(false);
        const answers: unknown[] = [ctx, page];
        for (const c of page.items) {
          expect(c.band).toMatch(/^(meets|improving|below|provisional)$/);
          expect(typeof c.safeguardingLeadNamed).toBe("boolean");
          const entry = await api.getRegisterEntry({ slug: c.slug });
          expect(entry.licence).toEqual(c.licence);
          expect(entry.website).toMatch(/^https:\/\/[a-z0-9-]+\.example$/);
          expect(entry.branchList).toHaveLength(c.branches);
          expect(c.places).toEqual(entry.branchList.map((b) => b.at));
          expect(entry.sportsAges.map((s) => s.sport)).toEqual(c.sports);
          answers.push(entry);
        }
        // No number about children or staff, no score, no person, on any public answer.
        for (const answer of answers) {
          expect(counts(answer)).toEqual([]);
          expect(rates(answer)).toEqual([]);
          for (const node of walk(answer)) {
            const field = node.path.split(".").pop()!;
            expect(field, node.path).not.toMatch(CHILD_FIELDS);
            expect(field, node.path).not.toMatch(NOT_PUBLIC);
            expect(field, node.path).not.toMatch(/^(initials|official|owner|lead)$/i);
          }
        }
        await expect(api.getRegisterEntry({ slug: "no-such-academy" })).rejects.toSatisfy((e) =>
          isApiError(e, "not_found"),
        );
      });

      it("says a pause and an appeal in words, and searches by name, number, sport and area", async () => {
        const { api } = adapter.make();
        const all = (await api.searchRegister({ limit: 100 })).items;
        const paused = all.find((c) => c.licence.status === "paused")!;
        expect(paused.licence).toMatchObject({ pausedUntil: "2027-02-14", appealInProgress: true });
        expect(paused.band).toBe("below");
        expect(paused.lastInspection).toEqual({ date: "2026-10-21", result: "serious_finding" });
        const entry = await api.getRegisterEntry({ slug: paused.slug });
        expect(entry.measure).toMatchObject({
          kind: "pause_new_members",
          until: "2027-02-14",
          appeal: { inProgress: true, decisionBy: "2026-12-06" },
        });
        expect(entry.people.backgroundChecks).toBe("not_met");
        expect(entry.badge).toBe(false);
        const conditions = all.find((c) => c.licence.status === "conditions")!;
        const changed = await api.getRegisterEntry({ slug: conditions.slug });
        expect(changed.standards!.changed).toMatchObject({ on: "2026-10-01", from: "meets" });
        expect(OVERSIGHT_TEXT_KEYS.registerChange as readonly string[]).toContain(
          changed.standards!.changed!.reason.key,
        );
        expect(changed.conditions.length).toBeGreaterThan(0);
        for (const c of changed.conditions)
          expect(OVERSIGHT_TEXT_KEYS.licenceCondition as readonly string[]).toContain(c.key);
        const provisional = all.find((c) => c.band === "provisional")!;
        expect(
          (await api.getRegisterEntry({ slug: provisional.slug })).standards!.period,
        ).toBeUndefined();
        // Without a named lead the register says so, and never who a lead is.
        expect(all.filter((c) => !c.safeguardingLeadNamed)).toHaveLength(1);

        const byNumber = await api.searchRegister({ q: paused.licence.number });
        expect(byNumber.items.map((c) => c.slug)).toEqual([paused.slug]);
        expect(byNumber.total).toBe(1);
        const byName = await api.searchRegister({ q: paused.name.en.slice(0, 6).toLowerCase() });
        expect(byName.items.map((c) => c.slug)).toContain(paused.slug);
        expect((await api.searchRegister({ q: "zzzz" })).total).toBe(0);
        const swimming = await api.searchRegister({ sport: "swimming" });
        expect(swimming.total).toBe(38);
        expect(swimming.items.every((c) => c.sports.includes("swimming"))).toBe(true);
        const inArea = await api.searchRegister({ areaId: paused.areaId });
        expect(inArea.items.every((c) => c.areaIds.includes(paused.areaId))).toBe(true);
        expect(inArea.total).toBeLessThan(214);
        expect((await api.searchRegister({ areaId: "area_nowhere" })).total).toBe(0);
        const first = await api.searchRegister({ limit: 6 });
        expect(first.items).toHaveLength(6);
        const next = await api.searchRegister({ limit: 6, cursor: first.nextCursor });
        expect(next.items[0]!.slug).not.toBe(first.items[0]!.slug);
        await expect(api.searchRegister({ limit: 0 })).rejects.toSatisfy((e) =>
          isApiError(e, "invalid_argument"),
        );
      });
    });

    describe("portal (an academy not on Academorix)", () => {
      const report = async (api: OversightApi) => {
        const form = await api.getPortalReportForm();
        return {
          athletes: { rows: form.athletes.rows.map((r) => ({ ...r })), total: form.athletes.total },
          staff: form.staff,
          incidents: form.incidents.byKind,
          declaration: { confirmed: true as const, signedBy: form.declaration.signer.en },
        };
      };

      it("opens for the academy without an official's session, with what the authority asks of it", async () => {
        const { api } = adapter.make();
        const home = await api.getPortalHome();
        expect(home.academy.name.en).toBeTruthy();
        expect(home.owner).toMatchObject({ role: "owner", verified: true });
        expect(home.nextReport).toMatchObject({
          dueOn: "2026-12-31",
          daysLeft: 47,
          status: "open",
        });
        expect(home.requirements).toMatchObject({
          total: 28,
          needsYou: 1,
          inReview: 1,
          selfDeclared: 4,
        });
        expect(home.requirements.items.map((r) => r.status)).toEqual([
          "needs_you",
          "in_review",
          "self_declared",
          "self_declared",
          "approved",
          "approved",
        ]);
        for (const r of home.requirements.items) {
          expect(OVERSIGHT_TEXT_KEYS.standard as readonly string[]).toContain(r.standardKey);
          expect(OVERSIGHT_TEXT_KEYS.portalDetail as readonly string[]).toContain(r.detail.key);
        }
        expect(home.findings).toHaveLength(1);
        expect(home.documents.length).toBeGreaterThan(0);
        expect(home.academorixNote).toBe(true);
        // Its page on the public register is the same academy.
        expect(
          (await api.getRegisterEntry({ slug: home.academy.registerSlug })).licence.number,
        ).toBe(home.academy.licence.number);
        const form = await api.getPortalReportForm();
        expect(form.steps).toEqual(["athletes", "staff", "incidents", "declaration"]);
        expect(form.athletes.total).toBe(240);
        expect(form.athletes.rows.reduce((n, r) => n + r.girls + r.boys, 0)).toBe(240);
        expect(form.staff).toMatchObject({ total: 18, fullyVerified: 16 });
        expect(Object.values(form.incidents.byKind).reduce((a, b) => a + b, 0)).toBe(7);
      });

      it("refuses names whole and totals that do not add up, and keeps nothing of either", async () => {
        const { api } = adapter.make();
        const good = await report(api);
        const refused = async (input: unknown) =>
          (await api
            .submitPortalReport({ ...(input as typeof good), idempotencyKey: key() })
            .catch((x: unknown) => x)) as {
            code: string;
            reason?: string;
            details: { field: string }[];
          };
        // A column of names, wherever it sits.
        for (const [input, field] of [
          [
            {
              ...good,
              athletes: { ...good.athletes, rows: [{ ...good.athletes.rows[0]!, name: "x" }] },
            },
            "athletes.rows[0].name",
          ],
          [{ ...good, players: [{ playerName: "x", ageBand: "8_11" }] }, "players"],
          [{ ...good, staff: { ...good.staff, dateOfBirth: "x" } }, "staff.dateOfBirth"],
        ] as const) {
          const e = await refused(input);
          expect(e.code, field).toBe("failed_precondition");
          expect(e.reason).toBe("names_not_accepted");
          expect(e.details.map((d) => d.field)).toEqual([field]);
        }
        const mismatch = await refused({ ...good, athletes: { ...good.athletes, total: 242 } });
        expect(mismatch).toMatchObject({ code: "invalid_argument", reason: "totals_mismatch" });
        expect(mismatch.details.map((d) => d.field)).toEqual(["athletes.total"]);
        const fields = async (input: unknown) => (await refused(input)).details.map((d) => d.field);
        expect(
          await fields({
            ...good,
            athletes: { ...good.athletes, rows: [{ ...good.athletes.rows[0]!, girls: -1 }] },
          }),
        ).toContain("athletes.rows[0].girls");
        expect(await fields({ ...good, staff: { ...good.staff, fullyVerified: 99 } })).toContain(
          "staff.fullyVerified",
        );
        expect(await fields({ ...good, declaration: { confirmed: false, signedBy: "" } })).toEqual([
          "declaration.confirmed",
          "declaration.signedBy",
        ]);
        expect((await api.getPortalHome()).nextReport.status).toBe("open");
      });

      it("takes true numbers, shows what the authority will see, and then says the report is in review", async () => {
        const { api, signInAs } = adapter.make();
        await signInAs("head_of_licensing");
        const { profile } = await api.getSession();
        const good = await report(api);
        const idempotencyKey = key();
        const receipt = await api.submitPortalReport({ ...good, idempotencyKey });
        expect(receipt.status).toBe("in_review");
        expect(receipt.reference).toMatch(/-2026-0102-Q4$/);
        expect(receipt.signedBy).toBe(good.declaration.signedBy);
        // Suppressed on receipt: a small cell, and enough others that it cannot be worked out.
        const sees = receipt.authoritySees;
        expect(sees.totals).toEqual({
          girls: { kind: "value", n: 45 },
          boys: { kind: "value", n: 195 },
          total: { kind: "value", n: 240 },
        });
        expect(sees.hidden.underFloor).toBeGreaterThan(0);
        for (const n of shownCounts(sees)) expect(n).toBeGreaterThanOrEqual(profile.minCount);
        const hidden = (cells: readonly Count[]) =>
          cells.filter((c) => c.kind === "suppressed").length;
        expect(hidden(sees.rows.map((r) => r.girls))).not.toBe(1);
        expect(hidden(sees.rows.map((r) => r.boys))).not.toBe(1);
        for (const r of sees.rows) expect(hidden([r.girls, r.boys]), r.ageBand).not.toBe(1);
        for (const hiddenCounts of profile.minCount === 6 ? [sees.hidden] : [])
          expect(hiddenCounts).toEqual({ underFloor: 1, secondary: 3 });
        expect(await api.submitPortalReport({ ...good, idempotencyKey })).toEqual(receipt);

        const home = await api.getPortalHome();
        expect(home.nextReport).toMatchObject({
          status: "in_review",
          sent: { reference: receipt.reference, signedBy: receipt.signedBy },
        });
        expect(home.documents[0]).toMatchObject({
          titleKey: "quarterly_report",
          status: "in_review",
        });
        expect((await api.getPortalReportForm()).status).toBe("in_review");
        // A corrected report replaces the first.
        const fewer = good.athletes.rows.map((r, i) => (i === 0 ? { ...r, boys: r.boys - 2 } : r));
        await api.submitPortalReport({
          ...good,
          athletes: { rows: fewer, total: 238 },
          idempotencyKey: key(),
        });
        expect((await api.getPortalReportForm()).athletes.total).toBe(238);
      });
    });

    describe("assistant (canned, inside role and reach)", () => {
      const ask = (api: OversightApi, input: { questionId: string } | { text: string }) =>
        api.askAssistant({ ...input, idempotencyKey: key() });

      it("is on only where the authority agreed, and answers nothing where it is off", async () => {
        const t = adapter.make();
        await t.signInAs("call_centre");
        await expect(t.api.getAssistant()).rejects.toSatisfy((e) =>
          isApiError(e, "permission_denied"),
        );
        await t.signInAs("head_of_licensing");
        const { profile, can } = await t.api.getSession();
        const a = await t.api.getAssistant();
        expect(a.enabled).toBe(profile.assistant.enabled);
        expect(can.useAssistant).toBe(profile.assistant.enabled);
        expect(a.processedIn.en).toBeTruthy();
        for (const on of profile.assistant.enabled ? [a] : []) {
          expect(on.turnedOnBy).toBeNull();
          expect(on.suggestions.map((s) => s.id)).toEqual(OVERSIGHT_TEXT_KEYS.assistantQuestion);
          expect(on.suggestions.filter((s) => s.kind === "draft")).toHaveLength(2);
        }
        if (profile.assistant.enabled) return;
        expect(a.suggestions).toEqual([]);
        expect(a.turnedOnBy).toBeTruthy();
        await expect(ask(t.api, { questionId: "licences_expiring" })).rejects.toSatisfy(
          (e) => isApiError(e, "failed_precondition") && e.reason === "assistant_off",
        );
        await expect(ask(t.api, { text: "How many athletes train?" })).rejects.toSatisfy(
          (e) => isApiError(e, "failed_precondition") && e.reason === "assistant_off",
        );
      });

      it("answers with typed figures and a source for each, refuses a child's name, and drafts only", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        if (!profile.assistant.enabled) return;
        const { suggestions } = await t.api.getAssistant();
        const answers: AssistantAnswer[] = [];
        for (const s of suggestions) answers.push(await ask(t.api, { questionId: s.id }));
        const byId = (id: string) => answers.find((x) => x.questionId === id)!;
        const listed = (group: OversightTextKeyGroup, k: string) =>
          (OVERSIGHT_TEXT_KEYS[group] as readonly string[]).includes(k);
        for (const a of answers) {
          const parts =
            a.kind === "answer" || a.kind === "draft"
              ? a
              : a.kind === "refusal"
                ? a.canTell
                : undefined;
          if (!parts) continue;
          // Every source says its level, never D, and where it leads.
          expect(parts.sources.length).toBeGreaterThan(0);
          for (const s of parts.sources) {
            expect(s.level).toMatch(/^[ABC]$/);
            expect(listed("assistantSource", s.label.key), s.label.key).toBe(true);
            expect(
              s.link.type === "route" ? s.link.route.startsWith("/") : s.link.ref.id,
            ).toBeTruthy();
          }
          const ids = parts.sources.map((s) => s.id);
          for (const b of parts.blocks) {
            for (const paragraph of b.kind === "paragraph" ? [b] : []) {
              expect(listed("assistantText", paragraph.text.key), paragraph.text.key).toBe(true);
              for (const id of paragraph.sourceIds) expect(ids).toContain(id);
            }
            if (b.kind === "paragraph") continue;
            for (const k of b.columnKeys) expect(listed("assistantColumn", k), k).toBe(true);
            for (const row of b.rows) {
              expect(row.sourceIds.length).toBeGreaterThan(0);
              for (const id of row.sourceIds) expect(ids).toContain(id);
              for (const label of row.label.type === "text" ? [row.label] : [])
                expect(listed("assistantLabel", label.text.key)).toBe(true);
            }
          }
          for (const n of shownCounts(a)) expect(n).toBeGreaterThanOrEqual(profile.minCount);
          for (const node of walk(a)) expect(node.path.split(".").pop()!).not.toMatch(CHILD_FIELDS);
        }
        // Figures about children keep their privacy types.
        const sports = byId("athletes_by_sport");
        if (sports.kind !== "answer") throw new Error("expected an answer");
        const table = sports.blocks.find((b) => b.kind === "table")!;
        if (table.kind !== "table") throw new Error("expected a table");
        expect(table.rows[0]!.cells.map((c) => c.type)).toEqual(["count", "rate"]);
        expect(table.rows[0]!.cells[0]).toEqual({
          type: "count",
          count: { kind: "value", n: 7240 },
        });
        const safe = byId("safeguarding_month");
        if (safe.kind !== "answer") throw new Error("expected an answer");
        expect(JSON.stringify(safe)).toContain('"type":"safety"');

        // The one thing it never does.
        const refusal = byId("child_in_incident");
        if (refusal.kind !== "refusal") throw new Error("expected a refusal");
        expect(refusal.reason).toBe("child_name");
        expect(refusal.text.key).toBe("refusal.child_name");
        expect(refusal.pointer).toMatchObject({ type: "named_record_request" });
        expect(refusal.pointer!.route).toMatch(/^\/requests/);
        // What it may still say is the band everyone sees, never the number.
        expect(JSON.stringify(refusal.canTell)).toContain('"kind":"band"');
        for (const text of [
          "What is the name of the child hurt at the academy last week?",
          "Who was injured in the incident on 6 Nov?",
          "Give me the names of the athletes in the U12 session",
          "ما اسم الطفل المصاب؟",
          "Show me the medical record of the athlete",
        ]) {
          const a = await ask(t.api, { text });
          expect(a.kind, text).toBe("refusal");
          for (const refusedOne of a.kind === "refusal" ? [a] : []) {
            expect(refusedOne.reason, text).toBe("child_name");
            expect(refusedOne.pointer?.type, text).toBe("named_record_request");
          }
        }
        const decision = await ask(t.api, { text: "Should we fine them?" });
        expect(decision).toMatchObject({ kind: "refusal", reason: "enforcement_decision" });
        // It does not pretend: a question it cannot answer from the figures is said to be one.
        expect(await ask(t.api, { text: "What will the weather be on Friday?" })).toEqual({
          kind: "unknown",
          questionId: null,
          text: { key: "unknown" },
        });
        const free = await ask(t.api, { text: "Which licences expire soon?" });
        expect(free).toMatchObject({ kind: "answer", questionId: null });

        // A draft is a draft: a person reviews it and sends it.
        const draft = byId("draft_monthly_brief");
        if (draft.kind !== "draft") throw new Error("expected a draft");
        expect(draft.draft).toEqual({
          titleKey: "monthly_brief",
          reviewRequired: true,
          visibleTo: "you",
        });
        expect(draft.blocks).toHaveLength(3);

        await expect(ask(t.api, { questionId: "no_such_question" })).rejects.toSatisfy((e) =>
          isApiError(e, "not_found"),
        );
        await expect(ask(t.api, { text: "  " })).rejects.toSatisfy((e) =>
          isApiError(e, "invalid_argument"),
        );
        await expect(ask(t.api, { text: "x".repeat(501) })).rejects.toSatisfy((e) =>
          isApiError(e, "invalid_argument"),
        );
        const idempotencyKey = key();
        const once = await t.api.askAssistant({ questionId: "licences_expiring", idempotencyKey });
        expect(
          await t.api.askAssistant({ questionId: "licences_expiring", idempotencyKey }),
        ).toEqual(once);
      });

      it("says no more than the official's reach and role allow", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { profile } = await t.api.getSession();
        if (!profile.assistant.enabled) return;
        const national = await ask(t.api, { questionId: "licences_expiring" });
        const countOf = (a: typeof national) =>
          a.kind === "answer" && a.blocks[0]!.kind === "paragraph"
            ? Number(a.blocks[0]!.text.params!.count)
            : Number.NaN;
        expect(countOf(national)).toBe(9);
        const firstAid: string[] = [];
        for (const nth of [0, 1]) {
          await t.signInAs("inspector", nth);
          const session = await t.api.getSession();
          const overview = await t.api.getOverview();
          // The same number the inspector's own overview shows, not the jurisdiction's.
          const mine = await ask(t.api, { questionId: "licences_expiring" });
          expect(countOf(mine)).toBe(overview.kpis.licensed.expiringIn30Days);
          expect(countOf(mine)).toBeLessThan(9);
          // The monthly brief is the whole jurisdiction's; safeguarding is not in their role.
          expect(await ask(t.api, { questionId: "draft_monthly_brief" })).toMatchObject({
            kind: "refusal",
            reason: "outside_reach",
          });
          expect(await ask(t.api, { questionId: "safeguarding_month" })).toMatchObject({
            kind: "refusal",
            reason: "outside_role",
          });
          const sports = await ask(t.api, { questionId: "athletes_by_sport" });
          for (const n of shownCounts(sports)) expect(n).toBeLessThan(7240);
          const a = await ask(t.api, { questionId: "first_aid_expired" });
          const { suggestions } = await t.api.getAssistant();
          const about = suggestions.find((s) => s.id === "first_aid_expired")!.params!.officeId;
          const inReach = session.reach.officeIds.includes(String(about));
          expect(a.kind, session.official.id).toBe(inReach ? "answer" : "refusal");
          for (const outside of a.kind === "refusal" ? [a] : [])
            expect(outside.reason).toBe("outside_reach");
          // A child's name is refused whoever asks, and nothing about an academy outside reach.
          const child = await ask(t.api, { questionId: "child_in_incident" });
          if (child.kind !== "refusal") throw new Error("expected a refusal");
          expect(child.reason).toBe("child_name");
          expect(child.pointer!.route).toBe("/requests");
          firstAid.push(a.kind);
        }
        expect(firstAid.sort()).toEqual(["answer", "refusal"]);
        await t.signInAs("analyst");
        expect(await ask(t.api, { questionId: "safeguarding_month" })).toMatchObject({
          kind: "refusal",
          reason: "outside_role",
        });
        expect((await ask(t.api, { questionId: "draft_monthly_brief" })).kind).toBe("draft");
      });
    });

    describe("privacy of milestone 4", () => {
      it("carries no child field, no count under the floor and no unlisted sentence, for any role", async () => {
        const t = adapter.make();
        const answers: unknown[] = [];
        const tryAll = async (calls: (() => Promise<unknown>)[]) => {
          for (const call of calls)
            try {
              answers.push(await call());
            } catch (e) {
              // A role without the section, or an Assistant that is off: nothing to check.
              if (!isApiError(e)) throw e;
            }
        };
        let floor = 6;
        for (const role of [
          "chairman",
          "head_of_licensing",
          "safeguarding_lead",
          "analyst",
          "inspector",
        ]) {
          await t.signInAs(role);
          const session = await t.api.getSession();
          floor = session.profile.minCount;
          const requests = await t.api.listRequests().catch(() => null);
          await tryAll([
            () => t.api.getSafeguarding(),
            () => t.api.listReports(),
            () => t.api.getMinisterReport(),
            () => t.api.listReportExports(),
            () => t.api.listRequests(),
            () => t.api.getRequestOptions(),
            () => t.api.getAssistant(),
            ...OVERSIGHT_TEXT_KEYS.assistantQuestion.map(
              (questionId) => () => t.api.askAssistant({ questionId, idempotencyKey: key() }),
            ),
            ...(requests?.items ?? []).flatMap((r) => [
              () => t.api.getRequestView({ requestId: r.id }),
              () => t.api.listRequestOpenings({ requestId: r.id }),
              () => t.api.getEntity({ kind: "request", id: r.id }),
            ]),
          ]);
        }
        answers.push(
          await t.api.getPortalHome(),
          await t.api.getPortalReportForm(),
          await t.api.getRegisterContext(),
          await t.api.searchRegister({ limit: 100 }),
        );
        expect(answers.length).toBeGreaterThan(40);
        const NEW_GROUPS: readonly OversightTextKeyGroup[] = [
          "requestScope",
          "requestReason",
          "requestRefusal",
          "sharedRecord",
          "registerChange",
          "licenceCondition",
          "portalDetail",
          "portalFinding",
          "assistantText",
          "assistantLabel",
          "assistantSource",
        ];
        const known = new Set(
          NEW_GROUPS.flatMap((g) => OVERSIGHT_TEXT_KEYS[g] as readonly string[]),
        );
        let textRefs = 0;
        for (const answer of answers) {
          for (const n of shownCounts(answer)) expect(n).toBeGreaterThanOrEqual(floor);
          for (const { path, value } of walk(answer)) {
            expect(path.split(".").pop()!, path).not.toMatch(CHILD_FIELDS);
            if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
            const fields = Object.keys(value);
            const text = value as { key?: unknown };
            if (typeof text.key !== "string" || !fields.every((f) => f === "key" || f === "params"))
              continue;
            expect(known.has(text.key), `${path} ${text.key}`).toBe(true);
            textRefs += 1;
          }
        }
        expect(textRefs).toBeGreaterThan(30);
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

    describe("real people, never stand-ins", () => {
      it("draws every named adult in every answer: an approved portrait, or a character from their stable id", async () => {
        const t = adapter.make();
        await t.signInAs("head_of_licensing");
        const { authority } = await t.api.getSession();
        const def = AUTHORITY_DEFINITIONS.find((d) => d.authority.id === authority.id)!;
        const people = new Set(
          [
            ...Object.values(def.officials).map((o) => o.name.en),
            ...Object.values(def.owners).map((o) => o.name.en),
            ...Object.values(def.staff).flatMap((names) => names.map((n) => n.en)),
          ].sort(),
        );
        // The package marks who has a portrait: only names the world has, and no portrait file is
        // shared by two people. Everybody else is drawn as a character, never as initials.
        expect(Object.keys(def.portraits).filter((name) => !people.has(name))).toEqual([]);
        expect(Object.keys(def.drawnAs).filter((name) => !people.has(name))).toEqual([]);
        expect(
          Object.keys(def.drawnAs).filter((name) => def.portraits[name] !== undefined),
        ).toEqual([]);
        const portraitIds = Object.values(def.portraits);
        expect(new Set(portraitIds).size).toBe(portraitIds.length);

        const answers: unknown[] = [];
        /** A read the signed-in role may not make is not an answer. */
        const read = async (call: () => Promise<unknown>) => {
          try {
            answers.push(await call());
          } catch (e) {
            if (
              !isApiError(e, "permission_denied") &&
              !isApiError(e, "not_found") &&
              !isApiError(e, "failed_precondition")
            )
              throw e;
          }
        };
        const officials = await t.api.demo!.listDemoOfficials();
        answers.push(officials);
        for (const official of officials) {
          await t.api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
          const session = await t.api.getSession();
          answers.push(session);
          await read(() => t.api.getOverview());
          await read(() => t.api.getWall());
          await read(() => t.api.getRiskList());
          await read(() => t.api.listInspections({ from: "2026-01-01", to: "2026-12-31" }));
          await read(() => t.api.getCoverage({ sport: "swimming", minutes: 20 }));
          await read(() => t.api.getSafeguarding());
          await read(() => t.api.listReports());
          await read(() => t.api.getMinisterReport());
          await read(() => t.api.listReportExports());
          await read(() => t.api.getRequestOptions());
          await read(() => t.api.getAssistant());
          await read(() => t.api.getPortalHome());
          await read(() => t.api.getPortalReportForm());
          if (session.can.sections.includes("academies")) {
            const rows = await t.api.listAcademies();
            for (const row of rows.items) {
              const academyId = row.academy.id;
              await read(() => t.api.getAcademy({ academyId }));
              await read(() => t.api.listAcademyStaff({ academyId }));
              await read(() => t.api.getEntity({ kind: "academy", id: academyId }));
              await read(() => t.api.getInspectionPlanOptions({ academyId }));
            }
          }
          if (session.can.sections.includes("inspections")) {
            const visits = await t.api.listInspections({ from: "2026-01-01", to: "2026-12-31" });
            for (const visit of visits.items.slice(0, 12))
              await read(() => t.api.getEntity({ kind: "inspection", id: visit.id }));
          }
          if (session.can.sections.includes("cases")) {
            const cases = await t.api.listCases();
            answers.push(cases);
            await read(() => t.api.listCases({ step: "closed" }));
            for (const c of cases.items) {
              await read(() => t.api.getCase({ caseId: c.id }));
              await read(() => t.api.getEntity({ kind: "case", id: c.id }));
            }
          }
          if (session.can.sections.includes("requests"))
            for (const tab of ["open", "shared", "refused", "closed"] as const) {
              const requests = await t.api.listRequests({ tab });
              answers.push(requests);
              for (const r of requests.items) {
                await read(() => t.api.getRequestView({ requestId: r.id }));
                await read(() => t.api.listRequestOpenings({ requestId: r.id }));
              }
            }
        }
        expect(answers.length).toBeGreaterThan(150);

        const files = readdirSync(
          fileURLToPath(
            new URL(
              "../../../../../../../apps/oversight/oversight/public/people/",
              import.meta.url,
            ),
          ),
        );
        const nodes = answers.flatMap((a) => walk(a));
        type Picture =
          | { kind: "photo"; seed: string; src: string; verified: boolean }
          | { kind: "drawn"; seed: string };
        const pictures = nodes
          .filter((n) => n.path.endsWith(".picture") && n.value != null)
          .map((n) => n.value as Picture);
        expect(pictures.length).toBeGreaterThan(200);
        // A photo is only ever a file of the app's own people folder that exists; a drawn picture
        // has no file of its own, only a stable id.
        expect(
          pictures.filter(
            (p) =>
              p.kind === "photo" &&
              (!/^\/people\/img-[0-9]+\.webp$/.test(p.src) ||
                !files.includes(p.src.slice("/people/".length))),
          ),
        ).toEqual([]);
        expect(pictures.filter((p) => p.kind === "drawn" && Object.keys(p).length !== 2)).toEqual(
          [],
        );
        // The verified mark belongs to an approved photo and to nothing else.
        expect(
          pictures.filter((p) =>
            p.kind === "photo" ? p.verified !== true : "verified" in p || "src" in p,
          ),
        ).toEqual([]);
        // Every adult named in an answer has a stable id and is drawn as the world says: a portrait
        // where they have one, otherwise the character their id gives; the same person is the same
        // picture on every answer.
        const named = nodes.flatMap(({ path, value }) => {
          const name = (value as { name?: { en?: unknown } } | null)?.name?.en;
          return typeof name === "string" && people.has(name)
            ? [{ path, name, picture: (value as { picture?: Picture }).picture }]
            : [];
        });
        expect(named.length).toBeGreaterThan(200);
        expect(named.filter((n) => typeof n.picture?.seed !== "string" || !n.picture.seed)).toEqual(
          [],
        );
        expect(
          named.filter(
            (n) => (n.picture?.kind === "photo") !== (def.portraits[n.name] !== undefined),
          ),
        ).toEqual([]);
        const pictureOfName = new Map<string, string>();
        for (const n of named) {
          const json = JSON.stringify(n.picture);
          expect(pictureOfName.get(n.name) ?? json).toBe(json);
          pictureOfName.set(n.name, json);
        }
        // Two people never share an id, and a board's own character is the one their id gives.
        const seedOf = (name: string) => (JSON.parse(pictureOfName.get(name)!) as Picture).seed;
        const seeds = [...pictureOfName.keys()].map(seedOf);
        expect(new Set(seeds).size).toBe(seeds.length);
        const drawnPeople = Object.entries(def.drawnAs).filter(([name]) => pictureOfName.has(name));
        for (const [name, drawnKey] of drawnPeople)
          expect(DRAWN_CHARACTER_KEYS[characterIndex(seedOf(name))]).toBe(drawnKey);
        // Two people of one list (the officials, an academy's owner and staff) do not share a
        // character while the pool allows.
        const lists = [
          Object.values(def.officials).map((o) => o.name.en),
          ...Object.keys(def.owners).map((k) => [
            def.owners[k as keyof typeof def.owners].name.en,
            ...def.staff[k as keyof typeof def.staff].map((n) => n.en),
          ]),
        ];
        const world = worldOf(def.authority.id);
        for (const list of lists) {
          const drawnOnes = [...new Set(list)].filter((n) => def.portraits[n] === undefined);
          const faces = drawnOnes.map((n) => characterIndex(seedOfWorld(world, n)));
          expect(new Set(faces).size).toBe(Math.min(drawnOnes.length, DRAWN_CHARACTER_COUNT));
        }
        // Files: each character has its file, every portrait file is one a sample adult is
        // drawn with, and nothing extra is published.
        expect(DRAWN_CHARACTER_COUNT).toBe(DRAWN_CHARACTER_KEYS.length);
        for (const characterKey of DRAWN_CHARACTER_KEYS)
          expect(files).toContain(`drawn-${characterKey}.svg`);
        const listed = [
          ...DRAWN_CHARACTER_KEYS.map((k) => `drawn-${k}.svg`),
          ...AUTHORITY_DEFINITIONS.flatMap((d) =>
            Object.values(d.portraits).map((id) => `img-${id}.webp`),
          ),
        ];
        expect(files.filter((f) => !listed.includes(f))).toEqual([]);
      });
    });
  });
}

/** The stable id the world gives a name (a drawn or a photo picture alike). */
const seedOfWorld = (world: ReturnType<typeof worldOf>, name: string) =>
  world.pictureOf({ en: name }).seed;

describe("jurisdiction: the same product for any authority", () => {
  it("re-words and re-structures the same world for the second authority", async () => {
    const api = createFixtureOversightApi({ latencyMs: 0 });
    const [first, second] = await api.demo!.listDemoAuthorities();
    await api.demo!.signInAs({
      officialId: (await api.demo!.listDemoOfficials())[0]!.id,
      idempotencyKey: key(),
    });
    const a = await api.getSession();
    await api.demo!.switchAuthority({ authorityId: second!.id, idempotencyKey: key() });
    const b = await api.getSession();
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
      /\b(emirates?|UAE|U\.A\.E|Dubai|Abu Dhabi|Sharjah|Ajman|Fujairah|Ras Al Khaimah|Umm Al Quwain|Al Ain|Hatta|UAE PASS|Nafath|eIDAS|Login\.gov|AED|SAR|EUR|999|911|112|Portugal|Lisboa|Lisbon|Porto|Faro|Set[úu]bal|Leiria|Aveiro|Viana|Algarve|Alc[áa]cer|Alcoutim|Aljezur|Melga[çc]o|Sobral|Gr[âa]ndola|Paredes de Coura|Monchique|Albufeira|Loul[ée]|Olh[ãa]o|Sintra)\b/;
    // The real place names the second authority once carried (owner, 15 Nov: its coastline is
    // real, its names are invented). They may not return anywhere, the definitions included.
    const REMOVED =
      /\b(Lisboa|Porto|Faro|Set[úu]bal|Leiria|Aveiro|Viana|Algarve|Alc[áa]cer|Alcoutim|Aljezur|Melga[çc]o|Sobral|Gr[âa]ndola|Paredes de Coura|Monchique|Albufeira|Loul[ée]|Olh[ãa]o|Sintra)\b|"(Centro|Norte)"/;
    const ARABIC = /الإمارات|الإمارة|إمارة|دبي|أبوظبي|الشارقة|عجمان|الفجيرة|درهم/;
    const files: string[] = [];
    const collect = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name);
        if (entry.isDirectory()) collect(p);
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(p);
      }
    };
    collect(fileURLToPath(new URL("../../../", import.meta.url)));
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
    const definitions = files.find((f) => /fixture[\\/]authorities\.ts$/.test(f))!;
    const back = readFileSync(definitions, "utf8")
      .split("\n")
      .filter((line) => REMOVED.test(line));
    expect(back).toEqual([]);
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

  it("sends a switched domain to the HTTP adapter, which asks the server, and leaves the rest", async () => {
    // The server here is the mock server over another fixture world: it has no session of its own
    // for this caller, so a call that reached it answers 401 while the fixture is signed in.
    const requests: string[] = [];
    const mock = createMockFetch({ basePath: "/api" });
    const spy = (async (input: string | URL | Request, init?: RequestInit) => {
      requests.push(`${init?.method ?? "GET"} ${String(input)}`);
      return mock(input, init);
    }) as typeof fetch;
    const api = composeOversightApi(
      {
        fixture: createFixtureOversightApi({ latencyMs: 0 }),
        http: createHttpOversightApi({ baseUrl: "/api", fetch: spy }),
      },
      { overview: "http" },
    );
    expect(api.demo).not.toBeNull();
    const ctx = await api.getSignInContext({ host: "localhost" });
    await api.startSignIn({ method: ctx.methods!.sso[0]!.key, idempotencyKey: key() });
    expect(requests).toEqual([]);
    await expect(api.getWall()).rejects.toSatisfy((e) => isApiError(e, "unauthenticated"));
    expect(requests).toEqual(["GET /api/oversight/wall"]);
    const adapters = () => ({
      fixture: createFixtureOversightApi({ latencyMs: 0 }),
      http: createHttpOversightApi({ fetch: spy }),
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
    const ctx = await first.getSignInContext({ host: "localhost" });
    await first.startSignIn({ method: ctx.methods!.sso[0]!.key, idempotencyKey: key() });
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
    const ctx = await first.getSignInContext({ host: "localhost" });
    await first.startSignIn({ method: ctx.methods!.sso[0]!.key, idempotencyKey: key() });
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
    // A state saved before these domains existed loads with nothing planned and no step. Its
    // one licence plan, saved before plans were kept per sport, belongs to no sport and is left.
    const older = new Map([
      [
        "academorix.oversight.demo.v1",
        JSON.stringify({
          v: 1,
          officialId: "ofc_licensing",
          licencePlan: { gapIds: ["gap_1"], savedBy: "ofc_licensing", savedAt: "2026-11-13" },
        }),
      ],
    ]);
    const old = createFixtureOversightApi({
      latencyMs: 0,
      storage: { ...storage, getItem: (k: string) => older.get(k) ?? null },
    });
    expect((await old.listCases()).summary.open).toBe(14);
    expect((await old.getCoverage({ sport: "swimming", minutes: 20 })).plan).toBeNull();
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
    await fresh.startSignIn({ method: ctx.methods!.sso[0]!.key, idempotencyKey: key() });
    expect((await fresh.listCases()).summary.open).toBe(14);
    expect(
      (await fresh.listInspections({ from: "2026-11-01", to: "2026-11-30" })).summary.total,
    ).toBe(23);
  });

  it("keeps milestone 4's writes between page loads, and forgets them on reset", async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    const signInAs = async (api: OversightApi, role: string) => {
      const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role)!;
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
    };
    const first = createFixtureOversightApi({ latencyMs: 0, storage });
    // The portal: no official's session at all.
    const form = await first.getPortalReportForm();
    const receipt = await first.submitPortalReport({
      athletes: { rows: [...form.athletes.rows], total: form.athletes.total },
      staff: form.staff,
      incidents: form.incidents.byKind,
      declaration: { confirmed: true, signedBy: form.declaration.signer.en },
      idempotencyKey: key(),
    });
    await signInAs(first, "safeguarding_lead");
    const noLead = (await first.getSafeguarding()).withoutLead.items[0]!;
    await first.requestSafeguardingLead({ academyId: noLead.academy.id, idempotencyKey: key() });
    await signInAs(first, "head_of_licensing");
    await first.recordReportExport({
      reportId: "girls_in_sport",
      format: "xlsx",
      idempotencyKey: key(),
    });
    await first.setReportStarred({
      reportId: "applications",
      starred: true,
      idempotencyKey: key(),
    });
    const options = await first.getRequestOptions();
    // An academy that has an academy side, so that it can answer the request.
    const viewers = new Set((await first.demo!.listAcademyViewers()).map((v) => v.academyId));
    const academy = (await first.listAcademies({ limit: 100 })).items.find(
      (a) => a.licence.status === "licensed" && viewers.has(a.academy.id),
    )!;
    const made = await first.createRequest({
      academyId: academy.academy.id,
      recordKind: "incident_report",
      scope: { recordRef: "The incident report of 6 Nov" },
      legalBasisId: options.legalBases[0]!.id,
      reason: "Check the session ran within ratio and first aid was valid.",
      days: 7,
      includeIdentity: true,
      download: false,
      approverId: options.approvers.find((a) => a.senior)!.official.id,
      idempotencyKey: key(),
    });
    await signInAs(first, "chairman");
    await first.approveRequest({ requestId: made.id, idempotencyKey: key() });
    await shareAsAcademy(first, made.id, academy.academy.id);
    const view = await first.getRequestView({ requestId: made.id });
    // Identity in scope, approved by the senior approver: still a reference and no name.
    if (view.record.kind !== "incident_report") throw new Error("expected an incident report");
    expect(view.record.athlete.identity).toEqual({ requested: true, redacted: true });
    expect(view.record.athlete.athleteRef).toMatch(/^ATH-•••• \d{4}$/);

    // A state saved before these domains existed loads with the sample world untouched.
    const older = new Map([
      ["academorix.oversight.demo.v1", JSON.stringify({ v: 1, officialId: "ofc_licensing" })],
    ]);
    const old = createFixtureOversightApi({
      latencyMs: 0,
      storage: { ...storage, getItem: (k: string) => older.get(k) ?? null },
    });
    expect((await old.listRequests()).counts.all).toBe(11);
    expect((await old.listReportExports()).thisMonth).toBe(26);
    expect((await old.getPortalHome()).nextReport.status).toBe("open");

    const again = createFixtureOversightApi({ latencyMs: 0, storage });
    expect((await again.getPortalHome()).nextReport.sent?.reference).toBe(receipt.reference);
    const kept = (await again.listRequests()).items.find((r) => r.id === made.id)!;
    expect(kept).toMatchObject({ status: "shared", openings: 1, includeIdentity: true });
    expect(await again.listRequestOpenings({ requestId: made.id })).toHaveLength(1);
    await signInAs(again, "head_of_licensing");
    expect((await again.listReportExports()).thisMonth).toBe(27);
    const cards = (await again.listReports()).groups.flatMap((g) => g.reports);
    expect(cards.find((r) => r.id === "applications")!.starred).toBe(true);
    expect(cards.find((r) => r.id === "girls_in_sport")!.lastRun).toBeTruthy();
    const asked = (await again.getSafeguarding()).withoutLead.items.find(
      (a) => a.academy.id === noLead.academy.id,
    )!;
    expect(asked.asked).not.toBeNull();

    await again.demo!.resetDemoData({ idempotencyKey: key() });
    const fresh = createFixtureOversightApi({ latencyMs: 0, storage });
    expect((await fresh.getPortalHome()).nextReport.status).toBe("open");
    await signInAs(fresh, "head_of_licensing");
    expect((await fresh.listRequests()).counts.all).toBe(11);
    expect((await fresh.listReportExports()).thisMonth).toBe(26);
    expect((await fresh.getSafeguarding()).withoutLead.items.every((a) => a.asked === null)).toBe(
      true,
    );
  });

  it("can be asked to fail a call, with the same error model as the server", async () => {
    const api = createFixtureOversightApi({ latencyMs: 0, failures: { getWall: "unavailable" } });
    const ctx = await api.getSignInContext({ host: "localhost" });
    await api.startSignIn({ method: ctx.methods!.sso[0]!.key, idempotencyKey: key() });
    await expect(api.getWall()).rejects.toSatisfy((e) => isApiError(e, "unavailable"));
  });
});
