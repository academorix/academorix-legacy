import { withTenant } from "@academorix/db";
import { downtown, marina, type VenueModel } from "@academorix/venue";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { facilities, scheduling } from "~encore/clients";

import { auditMessage } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { VenueModelRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  actorIdOf,
  cleanVersionNote,
  DRAFT_AUDIT_WINDOW_MS,
  supportReason,
} from "../actions/venues.action";

/*
 * Venue in 3D, the writes (ADR 0058): every write is audited and idempotent, a stale or racing save never
 * wins silently, a restore never drops unpublished work, a publish re-checks the links to the schedule,
 * autosave audit records are coalesced, and a version note holds no contact detail.
 */

const spy = vi.spyOn(auditRecorded, "publish");
afterEach(() => spy.mockClear());

function linkedSample(w: OpsWorld): VenueModel {
  const m = structuredClone(downtown);
  const link: Record<string, string> = {
    "pitch-1": w.resources.pitch1,
    "pitch-2": w.resources.pitch2,
    pool: w.resources.pool,
  };
  m.spaces = m.spaces.map((s) => (link[s.id] ? { ...s, resourceId: link[s.id]! } : s));
  return m;
}

const events = (action: string) =>
  spy.mock.calls.map(([e]) => e).filter((e) => e.action === action);

describe("venue writes", () => {
  let w: OpsWorld;
  let venueId: string;
  beforeAll(async () => {
    w = await opsWorld("venuew");
    venueId = w.resources.venue;
  });

  const as = () => ({ authData: w.owner });
  const draftOf = () => facilities.venueModel({ venueId, draft: true }, as());
  const save = (draftVersion: number, model: unknown, key = idem()) =>
    facilities.saveVenueDraft({ idempotencyKey: key, venueId, draftVersion, model }, as());
  const publish = (draftVersion: number, note?: string, key = idem()) =>
    facilities.publishVenue({ idempotencyKey: key, venueId, draftVersion, note }, as());
  const restore = (version: number, draftVersion?: number, key = idem()) =>
    facilities.restoreVenueVersion({ idempotencyKey: key, venueId, version, draftVersion }, as());
  const versionCount = async () => (await facilities.venueVersions({ venueId }, as())).items.length;

  it("each write records one audit event with the right action, actor and ids-only changes", async () => {
    const first = await save(0, linkedSample(w));
    const saved = events("venue.draft_saved");
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      actor: { userId: w.owner.userID },
      target: { type: "venue", id: venueId },
    });
    expect(saved[0]!.changes.map((c) => c.field)).toEqual(["draftVersion", "spaces"]);
    // places and counts only: no shape name is in the record
    expect(JSON.stringify(saved[0]!.changes)).not.toContain("Pitch");

    await publish(first.draftVersion, "First layout");
    expect(events("venue.published")).toHaveLength(1);
    expect(events("venue.published")[0]).toMatchObject({
      actor: { userId: w.owner.userID },
      target: { id: venueId },
      changes: [{ field: "publishedVersion", after: 1 }],
    });

    await restore(1); // the draft equals the live shape: nothing to lose
    expect(events("venue.restored")).toHaveLength(1);
    expect(events("venue.restored")[0]).toMatchObject({
      actor: { userId: w.owner.userID },
      target: { id: venueId },
      changes: [{ field: "restoredFrom", after: 1 }, { field: "publishedVersion" }],
    });
  });

  it("an idempotent replay of save, publish and restore returns the same result and writes once", async () => {
    // save
    const cur = await draftOf();
    const kSave = idem();
    const a = await save(cur.draftVersion, marina, kSave);
    const b = await save(cur.draftVersion, marina, kSave);
    expect(b).toEqual(a);
    expect((await draftOf()).draftVersion).toBe(cur.draftVersion + 1);
    expect(events("venue.draft_saved").length).toBeLessThanOrEqual(1);

    // publish
    const before = await versionCount();
    const kPub = idem();
    const p1 = await publish(a.draftVersion, "Marina", kPub);
    const p2 = await publish(a.draftVersion, "Marina", kPub);
    expect(p2).toEqual(p1);
    expect(await versionCount()).toBe(before + 1);
    expect(events("venue.published")).toHaveLength(1);

    // restore (explicit draft version: the person saw the current draft)
    const now = await draftOf();
    const kRes = idem();
    const r1 = await restore(1, now.draftVersion, kRes);
    const r2 = await restore(1, now.draftVersion, kRes);
    expect(r2).toEqual(r1);
    expect(await versionCount()).toBe(before + 2);
    expect(events("venue.restored")).toHaveLength(1);
  });

  it("a stale draft version is refused on save and on publish, and changes nothing", async () => {
    const cur = await draftOf();
    const versions = await versionCount();
    await expect(save(cur.draftVersion - 1, downtown)).rejects.toMatchObject({ code: "aborted" });
    await expect(publish(cur.draftVersion - 1)).rejects.toMatchObject({ code: "aborted" });
    const after = await draftOf();
    expect(after.draftVersion).toBe(cur.draftVersion);
    expect(after.publishedVersion).toBe(cur.publishedVersion);
    expect(await versionCount()).toBe(versions);
  });

  it("two saves on the same version: only one wins, one after the other and at the same time", async () => {
    const cur = await draftOf();
    const one = structuredClone(downtown);
    one.name = "First writer";
    const two = structuredClone(downtown);
    two.name = "Second writer";
    await save(cur.draftVersion, one);
    await expect(save(cur.draftVersion, two)).rejects.toMatchObject({ code: "aborted" });
    const mid = await draftOf();
    expect(mid.draftVersion).toBe(cur.draftVersion + 1);
    expect((mid.model as VenueModel).name).toBe("First writer");

    const x = structuredClone(downtown);
    x.name = "Racer X";
    const y = structuredClone(downtown);
    y.name = "Racer Y";
    const settled = await Promise.allSettled([
      save(mid.draftVersion, x),
      save(mid.draftVersion, y),
    ]);
    expect(settled.filter((s) => s.status === "fulfilled")).toHaveLength(1);
    const lost = settled.find((s) => s.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toMatchObject({ code: "aborted" });
    expect((await draftOf()).draftVersion).toBe(mid.draftVersion + 1);
  });

  it("a restore refuses to drop a divergent unpublished draft; naming the draft you saw is the way through", async () => {
    const cur = await draftOf();
    const unpublished = structuredClone(downtown);
    unpublished.name = "Unpublished work";
    const saved = await save(cur.draftVersion, unpublished);
    const versions = await versionCount();

    await expect(restore(1)).rejects.toMatchObject({ code: "aborted" });
    await expect(restore(1, saved.draftVersion - 1)).rejects.toMatchObject({ code: "aborted" });
    const still = await draftOf();
    expect(still.draftVersion).toBe(saved.draftVersion);
    expect((still.model as VenueModel).name).toBe("Unpublished work");
    expect(await versionCount()).toBe(versions);

    const done = await restore(1, saved.draftVersion);
    expect(done.publishedVersion).toBe(versions + 1);
    expect((await draftOf()).draftVersion).toBe(saved.draftVersion + 1);
  });

  it("publish is blocked when a linked schedule space was moved out after the draft was saved", async () => {
    const court = await scheduling.saveResource(
      {
        idempotencyKey: idem(),
        kind: "court",
        name: "Court linked",
        branchScopeId: w.branch.id,
        parentId: venueId,
        shared: false,
        sportKeys: ["tennis"],
      },
      as(),
    );
    const move = (parentId: string | null) =>
      scheduling.saveResource(
        {
          idempotencyKey: idem(),
          id: court.id,
          kind: "court",
          name: "Court linked",
          branchScopeId: w.branch.id,
          parentId,
        },
        as(),
      );

    // a schedule space with no shape yet only warns: it never blocks
    const cur = await draftOf();
    const plain = await save(cur.draftVersion, linkedSample(w));
    expect(plain.unplaced).toContain(court.id);
    await publish(plain.draftVersion);

    // link the shape to the court, save, then take the court out of the venue
    const linked = linkedSample(w);
    linked.spaces = linked.spaces.map((s) =>
      s.id === "padel-1" ? { ...s, resourceId: court.id } : s,
    );
    const withLink = await save(plain.draftVersion, linked);
    expect(withLink.failing).toEqual([]);
    await move(null);

    const versions = await versionCount();
    await expect(publish(withLink.draftVersion)).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("no longer exists"),
    });
    expect(await versionCount()).toBe(versions);
    expect((await draftOf()).failing.join(" ")).toContain("no longer exists");

    // back under the venue, the same draft publishes
    await move(venueId);
    const ok = await publish(withLink.draftVersion);
    expect(ok.publishedVersion).toBe(versions + 1);
    expect(ok.failing).toEqual([]);
  });

  it("autosave audit: one venue.draft_saved per actor and venue per 10 minutes; publish and restore always record", async () => {
    const orm = await getOrm();
    const touch = (data: { updatedBy?: string; updatedAt?: Date }) =>
      withTenant(orm, w.owner, (em) =>
        em.nativeUpdate(VenueModelRow, { venueId } as never, data as never),
      );
    const next = async () => {
      const cur = await draftOf();
      const m = structuredClone(downtown);
      m.name = `Autosave ${cur.draftVersion}`;
      return save(cur.draftVersion, m);
    };

    // the owner just wrote this draft (an earlier test): a burst of saves records nothing more
    await touch({ updatedBy: w.owner.userID, updatedAt: new Date() });
    spy.mockClear();
    await next();
    await next();
    await next();
    expect(events("venue.draft_saved")).toHaveLength(0);

    // the last write was ten minutes ago: the next save records, the one after does not
    await touch({ updatedAt: new Date(Date.now() - DRAFT_AUDIT_WINDOW_MS - 60_000) });
    await next();
    await next();
    expect(events("venue.draft_saved")).toHaveLength(1);
    expect(events("venue.draft_saved")[0]!.actor.userId).toBe(w.owner.userID);

    // the last write was someone else's, a minute ago: this actor's save records (who changed it)
    spy.mockClear();
    await touch({ updatedBy: w.frontDesk.userID, updatedAt: new Date() });
    await next();
    expect(events("venue.draft_saved")).toHaveLength(1);

    // publish and restore are never coalesced
    spy.mockClear();
    const cur = await draftOf();
    await publish(cur.draftVersion);
    const now = await draftOf();
    await restore(now.publishedVersion!, now.draftVersion);
    await publish((await draftOf()).draftVersion);
    expect(events("venue.published")).toHaveLength(2);
    expect(events("venue.restored")).toHaveLength(1);
  });

  it("a version note is trimmed, kept to 160 characters and refused when it holds an email or a phone number", async () => {
    const cur = await draftOf();
    const padded = await publish(cur.draftVersion, `   ${"x".repeat(200)}   `);
    const list = await facilities.venueVersions({ venueId }, as());
    expect(list.items.find((v) => v.version === padded.publishedVersion)!.note).toBe(
      "x".repeat(160),
    );
    const bare = await draftOf();
    for (const note of [
      "mail me at coach@club.example",
      "call +971 50 123 4567 after training",
      "reach me on (04) 555-0199 please",
      "اتصل بي ٠٥٠١٢٣٤٥٦٧ بعد التدريب",
      `${"padding ".repeat(20)}owner@club.ae`,
    ])
      await expect(publish(bare.draftVersion, note)).rejects.toMatchObject({
        code: "invalid_argument",
      });
    expect((await draftOf()).publishedVersion).toBe(padded.publishedVersion);
    // ordinary remarks pass: numbers, versions and ISO dates are not phone numbers
    expect(cleanVersionNote("Moved pitch 2 by 3.5 m, v2 of 2026-11-17")).toBe(
      "Moved pitch 2 by 3.5 m, v2 of 2026-11-17",
    );
    expect(cleanVersionNote("   ")).toBeNull();
    expect(cleanVersionNote(undefined)).toBeNull();
  });

  it("a note over 1,000 characters is refused before any pattern runs, and fast", async () => {
    const refused = (note: string) => {
      try {
        cleanVersionNote(note);
      } catch (e) {
        return e;
      }
      return null;
    };
    // the shape the contact patterns are slowest on: 120,000 characters of near-emails
    const t0 = performance.now();
    expect(refused("x@".repeat(60_000))).toMatchObject({ code: "invalid_argument" });
    expect(refused("a".repeat(2_000_000))).toMatchObject({ code: "invalid_argument" });
    expect(performance.now() - t0).toBeLessThan(250);
    // the limit itself: 1,000 characters are read (and cut to 160), 1,001 are refused
    expect(cleanVersionNote("a".repeat(1_000))?.length).toBe(160);
    expect(refused("a".repeat(1_001))).toMatchObject({ code: "invalid_argument" });
    // through the endpoint: a 2 MB note is refused and nothing is published
    const before = (await draftOf()).publishedVersion;
    const t1 = performance.now();
    await expect(
      publish((await draftOf()).draftVersion, "n".repeat(2_000_000)),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    expect(performance.now() - t1).toBeLessThan(5_000);
    expect((await draftOf()).publishedVersion).toBe(before);
  });
});

describe("venue audit inside a support session (E8)", () => {
  const acting = {
    operatorUserID: "usr_op1",
    operatorName: "Support Operator",
    grantID: "sag_t1",
    grantScope: "academy",
    sessionID: "ims_t1",
    special: false,
    expiresAt: "2030-01-01T00:00:00Z",
  };

  it("the reason names the support session and grant, and is null for a member's own write", () => {
    expect(supportReason({ actingFor: acting })).toBe("support session ims_t1, grant sag_t1");
    expect(supportReason({ actingFor: null })).toBeNull();
    expect(supportReason({})).toBeNull();
  });

  it("the venue rows name the operator in a support session and the member otherwise", () => {
    expect(actorIdOf({ userID: "usr_member", actingFor: acting })).toBe("usr_op1");
    expect(actorIdOf({ userID: "usr_member", actingFor: null })).toBe("usr_member");
    expect(actorIdOf({ userID: "usr_member" })).toBe("usr_member");
  });

  it("the record's actor is the operator, on behalf of the member, with the reason beside it", () => {
    const a = { userID: "usr_member", actingFor: acting } as unknown as AuthData;
    const msg = auditMessage(
      a,
      "ten_1",
      {
        action: "venue.published",
        scopePath: "root",
        target: { type: "venue", id: "res_1" },
        reason: supportReason(a),
      },
      { name: "Member", operatorName: "Operator" },
    );
    expect(msg.actor.userId).toBe("usr_op1");
    expect(msg.reason).toBe("support session ims_t1, grant sag_t1");
  });
});
