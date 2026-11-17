import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import { code } from "../../../../care/safety/test-world";
import type { AuthData } from "../../../../lib/auth-data";
import { idem } from "../../../../lib/testing";
import { ClipUploadRow } from "../modules/feed/models/entities.model";
import { onTenantErasure } from "../../erasure";
import {
  onAccountErased,
  purgeTenant,
} from "../modules/data_lifecycle/actions/data-lifecycle.action";
import { getOrm } from "../../orm";
import { communityWorld, type CommunityWorld } from "../contracts/testing/test-world";
import { fakeVideo } from "../modules/live/services/video-registry.service";

/*
 * PR 874 review, finding 2: a clip reference is bound to the member and academy it was issued
 * to, and used once. Anything else — another academy's video, a colleague's upload, a used one,
 * a live input or replay id — is "not found".
 */

let A: CommunityWorld;
let B: CommunityWorld;
const as = (authData: AuthData) => ({ authData });

const upload = async (who: AuthData) =>
  (await community.requestClipUpload({ idempotencyKey: idem() }, as(who))).assetRef;

const clipPost = (who: AuthData, scopePath: string, clipAssetRef: string) =>
  community.createPost(
    {
      idempotencyKey: idem(),
      scopePath,
      body: "Clip",
      clipAssetRef,
      noAthletesConfirmed: true,
    },
    as(who),
  );

beforeAll(async () => {
  A = await communityWorld("cmclipa");
  B = await communityWorld("cmclipb");
});

describe("clip references", () => {
  it("the member it was issued to can post it once", async () => {
    const ref = await upload(A.headCoach);
    expect((await clipPost(A.headCoach, A.u10.path, ref)).media[0]?.kind).toBe("video");
    expect(await code(clipPost(A.headCoach, A.u10.path, ref))).toBe("not_found");
  });

  it("a colleague in the same academy can't post someone else's upload", async () => {
    const ref = await upload(A.headCoach);
    expect(await code(clipPost(A.owner, A.rootPath, ref))).toBe("not_found");
  });

  it("another academy can't post it", async () => {
    const ref = await upload(A.headCoach);
    expect(await code(clipPost(B.owner, B.rootPath, ref))).toBe("not_found");
  });

  it("a reference never issued as an upload (a live input, a replay) is refused", async () => {
    const live = await community.startLiveSession(
      {
        idempotencyKey: idem(),
        scopePath: A.u10.path,
        title: "Match",
        cameraExcludesConfirmed: true,
      },
      as(A.headCoach),
    );
    const row = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em
        .getConnection()
        .execute<{ stream_ref: string }[]>(
          "SELECT stream_ref FROM live_sessions WHERE stream_ref IS NOT NULL LIMIT 1",
        ),
    );
    const streamRef = row[0]?.stream_ref ?? "fake_live_x";
    expect(await code(clipPost(A.headCoach, A.u10.path, streamRef))).toBe("not_found");
    expect(await code(clipPost(A.headCoach, A.u10.path, `fake_replay_${streamRef}`))).toBe(
      "not_found",
    );
    await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(A.headCoach));
  });

  it("an upload never posted is deleted at the provider after a day", async () => {
    const ref = await upload(A.coach);
    await purgeTenant(A.tenantId, new Date(Date.now() + 2 * 86_400_000));
    expect(fakeVideo.wasDeleted(ref)).toBe(true);
    const left = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.count(ClipUploadRow, { assetRef: ref }),
    );
    expect(left).toBe(0);
  });
});

describe("uploaded clips never orphaned at the provider (finding G)", () => {
  it("the post that takes a clip is recorded on its upload", async () => {
    const ref = await upload(A.headCoach);
    const p = await clipPost(A.headCoach, A.u10.path, ref);
    const rowOf = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.findOneOrFail(ClipUploadRow, { assetRef: ref }),
    );
    expect(rowOf.postId).toBe(p.id);
    expect(rowOf.usedAt).not.toBeNull();
  });

  it("the orphan purge never deletes a clip a post took in the meantime", async () => {
    const ref = await upload(A.headCoach);
    await clipPost(A.headCoach, A.u10.path, ref);
    await purgeTenant(A.tenantId, new Date(Date.now() + 2 * 86_400_000));
    expect(fakeVideo.wasDeleted(ref)).toBe(false);
  });

  it("account erasure deletes the member's unposted clips at the provider", async () => {
    const ref = await upload(B.coach);
    await onAccountErased({ version: 1, userId: B.coach.userID });
    expect(fakeVideo.wasDeleted(ref)).toBe(true);
  });

  it("academy erasure deletes unposted clips at the provider", async () => {
    const ref = await upload(B.headCoach);
    await onTenantErasure({
      version: 1,
      dedupeKey: `erasure:${B.tenantId}`,
      tenantId: B.tenantId,
      kind: "due",
      source: "owner",
      eraseAfter: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });
    expect(fakeVideo.wasDeleted(ref)).toBe(true);
  });
});
