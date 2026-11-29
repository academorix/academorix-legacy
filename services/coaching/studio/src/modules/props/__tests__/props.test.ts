import { fakePropProvider, type PropProvider } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { files, studio } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { careFiles } from "../../../../../../platform/files/src/modules/files/services/bucket";
import { onFileUploaded } from "../../../../../../platform/files/src/modules/files/actions/scan";
import { StudioPropRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { _setPropProvider } from "../actions/props";

/*
 * Studio props (row 12.25): a kit, ball, cones or trophy made from a reference image of the
 * object through the prop provider (the local fake), stored as a platform/files GLB, listed,
 * archived — and invisible to every other academy.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: OpsWorld;
let B: OpsWorld;
beforeAll(async () => {
  A = await opsWorld("studioprpa");
  B = await opsWorld("studioprpb");
});
afterEach(() => _setPropProvider(null));

/** A clean upload by `who` in world `w` (the local scan runs inline). */
async function image(
  w: OpsWorld,
  who: AuthData,
  purpose = "studio_prop_image",
  mime = "image/png",
): Promise<string> {
  const bytes = Buffer.from("png-bytes");
  const up = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "prop.png", mime, sizeBytes: bytes.length },
    { authData: who },
  );
  const key = `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, bytes, { contentType: mime });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: who });
  await onFileUploaded({
    version: 1,
    dedupeKey: `x-${up.file.id}`,
    tenantId: w.tenantId,
    fileId: up.file.id,
    purpose,
    ownerId: null,
    mime,
    sizeBytes: bytes.length,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

const create = (who: AuthData, imageFileId: string, kind = "ball", name = "Match ball") =>
  studio.createStudioProp({ idempotencyKey: idem(), kind, name, imageFileId }, { authData: who });

describe("studio props (row 12.25)", () => {
  it("a coach makes a prop with the fake provider: a GLB file owned by the prop", async () => {
    const pic = await image(A, A.coach);
    const p = await create(A.coach, pic, "trophy", "  League cup  ");
    expect(p).toMatchObject({
      kind: "trophy",
      name: "League cup",
      imageFileId: pic,
      canEdit: true,
    });
    expect(p.id).toMatch(/^prp_/);
    const info = await files.fileInfo(
      { fileIds: [p.imageFileId, p.modelFileId] },
      { authData: A.coach },
    );
    expect(info.files.map((f) => [f.purpose, f.mime]).sort()).toEqual([
      ["studio_prop_image", "image/png"],
      ["studio_prop_model", "model/gltf-binary"],
    ]);
    const row = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.findOne(StudioPropRow, { id: p.id as never }),
    );
    expect(row?.provider).toBe("fake");
    expect(row?.providerRef).toMatch(/^fake-prop-trophy-/);
    expect((await studio.studioProps({ authData: A.owner })).props.map((x) => x.id)).toContain(
      p.id,
    );
  });

  it("checks the kind, the name and the image", async () => {
    expect(await code(create(A.coach, await image(A, A.coach), "person"))).toBe("invalid_argument");
    expect(await code(create(A.coach, await image(A, A.coach), "ball", "  "))).toBe(
      "invalid_argument",
    );
    expect(await code(create(A.coach, await image(A, A.coach), "ball", "x".repeat(61)))).toBe(
      "invalid_argument",
    );
    expect(await code(create(A.coach, "not-a-file"))).toBe("invalid_argument");
    // Never from a file uploaded for another purpose (a card photo is a person's photo).
    expect(await code(create(A.coach, await image(A, A.coach, "card_photo")))).toBe(
      "invalid_argument",
    );
    // Only the caller's own upload.
    expect(await code(create(A.headCoach, await image(A, A.coach)))).toBe("invalid_argument");
    // One image makes one prop.
    const pic = await image(A, A.coach);
    await create(A.coach, pic);
    expect(await code(create(A.coach, pic))).toBe("already_exists");
  });

  it("refuses a provider result that is not a GLB and stores nothing", async () => {
    const fake = fakePropProvider();
    const broken: PropProvider = {
      key: fake.key,
      async create(req) {
        const out = await fake.create(req);
        return { ...out, model: { mime: "image/png", bytes: out.model.bytes } };
      },
    };
    _setPropProvider(broken);
    const pic = await image(A, A.coach);
    expect(await code(create(A.coach, pic))).toBe("failed_precondition");
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(StudioPropRow, { imageFileId: pic as never }),
    );
    expect(rows).toHaveLength(0);
  });

  it("Studio users only; archive is for its creator or an academy editor", async () => {
    const pic = await image(A, A.coach);
    expect(await code(create(A.guardian, pic))).toBe("permission_denied");
    expect(await code(studio.studioProps({ authData: A.guardian }))).toBe("permission_denied");
    const p = await create(A.coach, pic, "cones", "Training cones");
    expect(
      await code(
        studio.archiveStudioProp({ idempotencyKey: idem(), id: p.id }, { authData: A.headCoach }),
      ),
    ).toBe("permission_denied");
    await studio.archiveStudioProp({ idempotencyKey: idem(), id: p.id }, { authData: A.owner });
    expect((await studio.studioProps({ authData: A.coach })).props.map((x) => x.id)).not.toContain(
      p.id,
    );
    expect(
      await code(
        studio.archiveStudioProp({ idempotencyKey: idem(), id: p.id }, { authData: A.owner }),
      ),
    ).toBe("not_found");
  });

  it("tenant isolation: B can't list, archive, sign or reuse A's prop", async () => {
    const pic = await image(A, A.coach);
    const p = await create(A.coach, pic, "kit", "Home kit");
    expect((await studio.studioProps({ authData: B.owner })).props.map((x) => x.id)).not.toContain(
      p.id,
    );
    expect(
      await code(
        studio.archiveStudioProp({ idempotencyKey: idem(), id: p.id }, { authData: B.owner }),
      ),
    ).toBe("not_found");
    expect(await code(files.downloadUrl({ fileId: p.imageFileId }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(await code(files.downloadUrl({ fileId: p.modelFileId }, { authData: B.owner }))).toBe(
      "not_found",
    );
    // A's image id is unknown in B's academy.
    expect(await code(create(B.coach, pic))).toBe("invalid_argument");
    // RLS fail-closed: an unwrapped query sees no prop.
    const conn = (await getOrm()).em.fork().getConnection();
    expect((await conn.execute(`SELECT count(*)::int AS n FROM studio_props`))[0]?.n).toBe(0);
    await expect((await getOrm()).em.fork().find(StudioPropRow, {})).rejects.toThrow(
      /filter 'tenant'/,
    );
  });
});
