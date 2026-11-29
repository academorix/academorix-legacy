import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { community, files } from "~encore/clients";

import { code, dutyCoach } from "../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../lib/auth-data";
import { idem } from "../../../../lib/testing";
import { FileRow } from "../../../../platform/files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../platform/files/src/database/orm";
import { acceptRules, communityWorld, post, type CommunityWorld } from "./test-world";

/*
 * A space's photo album (ACA-700): the photos of the published posts on one node and under it,
 * under the feed's own rules. A text post adds nothing, another team's photos stay there, a member
 * outside the space sees none, and a photo carries no caption, author or tag.
 */

let W: CommunityWorld;
const as = (authData: AuthData) => ({ authData });

/**
 * A community photo uploaded by `who`, scanned clean and with its derived sizes made, as the files
 * pipeline leaves it: only a derived size is ever signed (`ownedFileUrls`).
 */
async function photo(who: AuthData) {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "community_media",
      name: "team.png",
      mime: "image/png",
      sizeBytes: 4,
    },
    as(who),
  );
  await withTenant(await filesOrm(), who, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    row.status = "clean";
    row.variants = ["256", "1024"];
  });
  return r.file.id;
}

const album = (who: AuthData, scopePath: string) =>
  community.communityAlbum({ scopePath }, as(who));

beforeAll(async () => {
  W = await communityWorld("cmalbum");
});

describe("space photo album", () => {
  it("lists the photos of the space's published posts, newest first, without text", async () => {
    await post(W.headCoach, W.u10.path, { body: "Words only" });
    const first = await post(W.headCoach, W.u10.path, {
      body: "Two photos",
      fileIds: [await photo(W.headCoach), await photo(W.headCoach)],
      noAthletesConfirmed: true,
    });
    const second = await post(W.headCoach, W.u10.path, {
      body: "One photo",
      fileIds: [await photo(W.headCoach)],
      noAthletesConfirmed: true,
    });

    const page = await album(W.headCoach, W.u10.path);
    expect(page.photos.map((p) => [p.postId, p.index])).toEqual([
      [second.id, 0],
      [first.id, 0],
      [first.id, 1],
    ]);
    for (const p of page.photos) {
      expect(p.url).toBeTruthy();
      expect(Object.keys(p).sort()).toEqual(["createdAt", "expiresAt", "index", "postId", "url"]);
    }
  });

  it("a member of the space sees it; one outside the space sees none of it", async () => {
    expect((await album(W.guardian, W.u10.path)).photos.length).toBeGreaterThan(0);
    const outside = (await dutyCoach(W, "U12 Coach", W.u12)).auth;
    await acceptRules(outside);
    expect((await album(outside, W.u10.path)).photos).toEqual([]);
  });

  it("another space's photos stay in that space", async () => {
    const elsewhere = await post(W.owner, W.u12.path, {
      body: "Elsewhere",
      fileIds: [await photo(W.owner)],
      noAthletesConfirmed: true,
    });
    const ids = (await album(W.owner, W.u10.path)).photos.map((p) => p.postId);
    expect(ids).not.toContain(elsewhere.id);
    expect((await album(W.owner, W.u12.path)).photos.map((p) => p.postId)).toContain(elsewhere.id);
  });

  it("a removed post's photos leave the album", async () => {
    const gone = await post(W.headCoach, W.u10.path, {
      body: "To delete",
      fileIds: [await photo(W.headCoach)],
      noAthletesConfirmed: true,
    });
    await community.deletePost({ idempotencyKey: idem(), postId: gone.id }, as(W.headCoach));
    const ids = (await album(W.headCoach, W.u10.path)).photos.map((p) => p.postId);
    expect(ids).not.toContain(gone.id);
  });

  it("needs a space", async () => {
    expect(await code(album(W.headCoach, " "))).toBe("invalid_argument");
  });
});
