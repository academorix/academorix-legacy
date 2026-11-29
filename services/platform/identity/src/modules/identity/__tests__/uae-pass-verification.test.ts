import { newPublicId, toPublicId, uuidv7 } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { testSlug } from "../../../../../../lib/testing";
import { addMembership } from "../actions/api";
import { db } from "../../../infra/database";
import {
  recordUaePassProfile,
  verifiedIdentitiesOf,
  verifiedUsers,
} from "../actions/uae-pass-verification";

/* 16.6: the UAE PASS level is kept per uuid, never lowered, and read only through a linked account. */

async function linkedUser(uuid: string | null) {
  const id = uuidv7();
  await db.exec`
    INSERT INTO "user" (id, name, email, "emailVerified")
    VALUES (${id}, 'Sara Ali', ${`${testSlug("uaepass")}@example.test`}, true)`;
  if (uuid)
    await db.exec`
      INSERT INTO "account" (id, "accountId", "providerId", "userId", "updatedAt")
      VALUES (${uuidv7()}, ${uuid}, 'uaepass', ${id}, now())`;
  return id;
}

/** A fake Emirates ID in the real 784-YYYY-NNNNNNN-N shape. */
const EMIRATES_ID = "784-1990-1234567-1";

describe("uae pass verification (16.6)", () => {
  it("SOP2 verifies; a later SOP1 login never lowers it; names are kept", async () => {
    const uuid = testSlug("uuid");
    const id = await linkedUser(uuid);
    await recordUaePassProfile({
      uuid,
      userType: "SOP2",
      fullnameEN: "Sara Ali",
      fullnameAR: "سارة علي",
      idn: EMIRATES_ID,
    });
    await recordUaePassProfile({ uuid, userType: "SOP1" });
    expect((await verifiedIdentitiesOf([id])).get(id)).toEqual({
      verified: true,
      nameEn: "Sara Ali",
      nameAr: "سارة علي",
    });
    const raw = await db.queryRow<{
      row: string;
    }>`SELECT row_to_json(l)::text AS row FROM uae_pass_links l WHERE uuid = ${uuid}`;
    // The Emirates ID is never stored: not the value, not anything shaped like one, not an idn
    // field. (A bare "784" substring is not a test: random ids and timestamps contain it.)
    expect(raw?.row).not.toContain(EMIRATES_ID);
    expect(raw?.row).not.toMatch(/784-?\d{4}-?\d{7}-?\d/);
    expect(Object.keys(JSON.parse(raw!.row))).not.toContain("idn");
  });

  it("SOP1 alone is linked but not verified", async () => {
    const uuid = testSlug("uuid");
    const id = await linkedUser(uuid);
    await recordUaePassProfile({ uuid, userType: "SOP1" });
    expect((await verifiedIdentitiesOf([id])).get(id)?.verified).toBe(false);
  });

  it("verifiedUsers answers only users whose linked uuid reached SOP2/3", async () => {
    const uuid = testSlug("uuid");
    const verified = await linkedUser(uuid);
    const unlinked = await linkedUser(null);
    await recordUaePassProfile({ uuid, userType: "SOP3" });
    // A verification recorded for a uuid no account links to verifies nobody.
    await recordUaePassProfile({ uuid: testSlug("orphan"), userType: "SOP3" });
    const tenantId = newPublicId("tenant");
    for (const u of [verified, unlinked])
      await addMembership({ userId: toPublicId("user", u), tenantId, personas: [] });
    const res = await verifiedUsers({
      userIds: [toPublicId("user", verified), toPublicId("user", unlinked)],
      tenantId,
    });
    expect(res.verifiedUserIds).toEqual([toPublicId("user", verified)]);
    // Another academy's caller learns nothing about these users.
    const other = await verifiedUsers({
      userIds: [toPublicId("user", verified)],
      tenantId: newPublicId("tenant"),
    });
    expect(other.verifiedUserIds).toEqual([]);
  });
});
