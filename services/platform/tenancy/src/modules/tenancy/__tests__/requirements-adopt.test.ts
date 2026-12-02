import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { tenancy, verification } from "~encore/clients";

import { authAs, grant, testSlug } from "../../../../../service-kit/testing";
import { legacyItems } from "../actions/requirements-adopt";
import { getOrm } from "../../../database/orm";

/*
 * The move of ACA-2165's review items into the one requirements register (ACA-2586): each academy's old
 * rows are handed to the register, which accounts for every one (adopted, already there, or empty), and
 * only then does this service remove its copy. Encore test: written with the code, run by the Encore suite.
 */

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return {
    tenantId: t.tenantId,
    owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }),
  };
}

const uuid = (prefix: Parameters<typeof newPublicId>[0]): string =>
  fromPublicId(prefix, newPublicId(prefix));

describe("the move from tenancy's old requirement items", () => {
  it("hands the rows to the register and removes its copy once every item is accounted for", async () => {
    const X = await academy("adx");
    const tenantUuid = fromPublicId("tenant", X.tenantId);
    const sent = uuid("requirementItem");
    const empty = uuid("requirementItem");
    const member = uuid("user");
    const file = uuid("file");
    await withTenant(await getOrm(), { tenantID: X.tenantId }, async (em) => {
      await em.execute(
        `INSERT INTO requirement_items
           (id, tenant_id, key, status, file_ids, number_last4, submitted_by, submitted_at, attempt)
         VALUES (?::uuid, ?::uuid, 'owner_identity', 'in_review', ARRAY[?::uuid], '4321', ?::uuid, now(), 1)`,
        [sent, tenantUuid, file, member],
      );
      await em.execute(
        `INSERT INTO requirement_items (id, tenant_id, key, status, attempt)
         VALUES (?::uuid, ?::uuid, 'sms_sender_name', 'todo', 0)`,
        [empty, tenantUuid],
      );
      await em.execute(
        `INSERT INTO requirement_reviews (id, tenant_id, item_id, attempt, action, actor_user_id)
         VALUES (?::uuid, ?::uuid, ?::uuid, 1, 'submitted', ?::uuid)`,
        [uuid("requirementReview"), tenantUuid, sent, member],
      );
    });

    await tenancy.adoptRequirementItems();

    // The register holds the item, with its documents and its last four.
    const { items } = await verification.registerItems({ authData: X.owner });
    const mine = items.filter((i) => i.kind === "owner_identity");
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      status: "in_review",
      numberLast4: "4321",
      attempt: 1,
      fileIds: [toPublicId("file", file)],
    });
    expect(items.some((i) => i.kind === "sms_sender_name")).toBe(false);

    // The old copy is gone: items and trail.
    const left = await withTenant(await getOrm(), { tenantID: X.tenantId }, async (em) => ({
      items: await em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM requirement_items WHERE tenant_id = ?::uuid`,
        [tenantUuid],
      ),
      reviews: await em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM requirement_reviews WHERE tenant_id = ?::uuid`,
        [tenantUuid],
      ),
    }));
    expect(left.items[0]?.n).toBe(0);
    expect(left.reviews[0]?.n).toBe(0);

    // The page reads the same row: it is the academy's one owner-identity item, in review.
    const page = await tenancy.getRequirements({ authData: X.owner });
    expect(page.items.find((i) => i.key === "owner_identity")).toMatchObject({
      status: "in_review",
      maskedNumber: "•••• 4321",
    });
  });

  it("running it again moves nothing and counts nothing twice", async () => {
    const out = await tenancy.adoptRequirementItems();
    expect(out.adopted).toBe(0);
  });
});

describe("a read while the old items are still here", () => {
  it("hands the academy's items over first, so a verified academy keeps its badge and its time", async () => {
    const X = await academy("adv");
    const tenantUuid = fromPublicId("tenant", X.tenantId);
    const member = uuid("user");
    const verifiedAt = "2026-01-01T00:00:00.000Z";
    await withTenant(await getOrm(), { tenantID: X.tenantId }, async (em) => {
      for (const key of ["trade_licence", "owner_identity"])
        await em.execute(
          `INSERT INTO requirement_items
             (id, tenant_id, key, status, file_ids, submitted_by, submitted_at, decided_by, decided_at, attempt)
           VALUES (?::uuid, ?::uuid, ?, 'done', ARRAY[?::uuid], ?::uuid, now(), ?::uuid, now(), 1)`,
          [uuid("requirementItem"), tenantUuid, key, uuid("file"), member, member],
        );
      await em.execute(`UPDATE tenants SET verified_at = ?::timestamptz WHERE id = ?::uuid`, [
        verifiedAt,
        tenantUuid,
      ]);
    });

    const page = await tenancy.getRequirements({ authData: X.owner });
    expect(page.items.find((i) => i.key === "trade_licence")?.status).toBe("done");
    expect(page.items.find((i) => i.key === "owner_identity")?.status).toBe("done");
    expect(page.verified).toBe(true);
    expect(page.verifiedAt).toBe(verifiedAt);

    const left = await withTenant(await getOrm(), { tenantID: X.tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM requirement_items WHERE tenant_id = ?::uuid`,
        [tenantUuid],
      ),
    );
    expect(left[0]?.n).toBe(0);
  });
});

describe("the hand-over shape", () => {
  const base = {
    id: uuid("requirementItem"),
    key: "trade_licence",
    status: "done",
    file_ids: [uuid("file")],
    number_last4: null,
    text: null,
    submitted_by: uuid("user"),
    submitted_at: new Date("2026-11-20T10:00:00Z"),
    decided_by: uuid("user"),
    decided_at: new Date("2026-11-21T10:00:00Z"),
    decision_reason: null,
    attempt: 1,
    updated_at: new Date("2026-11-21T10:00:00Z"),
  };

  it("uses public ids and ISO times, and attaches each item's own trail", () => {
    const review = {
      id: uuid("requirementReview"),
      item_id: base.id,
      attempt: 1,
      action: "submitted",
      actor_user_id: base.submitted_by,
      reason: null,
      at: new Date("2026-11-20T10:00:00Z"),
    };
    const other = { ...review, id: uuid("requirementReview"), item_id: uuid("requirementItem") };
    const [item] = legacyItems([base], [review, other]);
    expect(item?.id).toBe(toPublicId("requirementItem", base.id));
    expect(item?.submittedAt).toBe("2026-11-20T10:00:00.000Z");
    expect(item?.fileIds).toEqual([toPublicId("file", base.file_ids[0] ?? "")]);
    expect(item?.reviews.map((r) => r.id)).toEqual([toPublicId("requirementReview", review.id)]);
  });

  it("leaves out an item with a status the register does not know, never guessing one", () => {
    expect(legacyItems([{ ...base, status: "archived" }], [])).toEqual([]);
  });
});
