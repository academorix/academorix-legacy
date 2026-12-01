import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { DOWNLOAD_TTL_S, VOICE_LINK_SLACK_S } from "../actions/voice-link";

/*
 * Backlog FU 47 (ACA-765): a voice note's signed link is a bearer link, so `downloadUrl` signs it
 * only for as long as one playback needs (the note's length plus a minute, never more than the
 * five minutes of any other download), and only for the thread's members (the readers messaging
 * granted). The answer's `expiresAt` follows the link's real lifetime.
 */

const as = (a: AuthData) => ({ authData: a });

let sender: AuthData;
let member: AuthData;
let outsider: AuthData;

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "vln group",
    slug: testSlug("vln"),
    name: "vln academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  sender = authAs({ tenantID: t.tenantId, grants: [grant("guardian", t.rootPath)] });
  member = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
  outsider = authAs({ tenantID: t.tenantId, grants: [grant("guardian", t.rootPath)] });
});

/** A clean message attachment on a thread whose members are the sender and `member`. */
async function attached(f: { mime: string; name: string; durationSeconds: number | null }) {
  const key = idem();
  const r = await files.requestUpload(
    { idempotencyKey: key, purpose: "message", sizeBytes: 4, ...f },
    as(sender),
  );
  await withTenant(await getOrm(), sender, async (em) => {
    const row = await em.findOneOrFail(FileRow, { requestKey: key });
    expect(row.id).toBe(r.file.id);
    row.status = "clean";
    row.scannedAt = new Date();
  });
  await files.attachFiles(
    {
      fileIds: [r.file.id],
      ownerId: newPublicId("thread"),
      readers: [sender.userID, member.userID],
      purposes: ["message"],
    },
    as(sender),
  );
  return r.file.id;
}

/** Seconds from now until the answer's `expiresAt`. */
const secondsLeft = (expiresAt: string) => (Date.parse(expiresAt) - Date.now()) / 1000;

describe("a voice note's signed link (FU 47)", () => {
  it("is signed for the thread's members only, and lives for one playback", async () => {
    const id = await attached({ mime: "audio/mp4", name: "voice.m4a", durationSeconds: 15 });
    for (const who of [sender, member]) {
      const dl = await files.downloadUrl({ fileId: id }, as(who));
      expect(dl.url).toMatch(/^https?:\/\//);
      expect(dl.file.durationSeconds).toBe(15);
      const left = secondsLeft(dl.expiresAt);
      expect(left).toBeGreaterThan(15 + VOICE_LINK_SLACK_S - 10);
      expect(left).toBeLessThanOrEqual(15 + VOICE_LINK_SLACK_S);
    }
    // Not a member of the thread: indistinguishable from a missing file.
    await expect(files.downloadUrl({ fileId: id }, as(outsider))).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("each Play signs a fresh short link (a replayed copy dies with its playback)", async () => {
    const id = await attached({ mime: "audio/webm", name: "voice.webm", durationSeconds: 30 });
    const first = await files.downloadUrl({ fileId: id }, as(member));
    const second = await files.downloadUrl({ fileId: id }, as(member));
    for (const dl of [first, second]) {
      const left = secondsLeft(dl.expiresAt);
      expect(left).toBeGreaterThan(30 + VOICE_LINK_SLACK_S - 10);
      expect(left).toBeLessThanOrEqual(30 + VOICE_LINK_SLACK_S);
    }
  });

  it("a five-minute note and a picture keep the five minutes every download has", async () => {
    const long = await attached({ mime: "audio/mp4", name: "long.m4a", durationSeconds: 300 });
    const pic = await attached({ mime: "image/png", name: "pic.png", durationSeconds: null });
    for (const id of [long, pic]) {
      const left = secondsLeft((await files.downloadUrl({ fileId: id }, as(member))).expiresAt);
      expect(left).toBeGreaterThan(DOWNLOAD_TTL_S - 10);
      expect(left).toBeLessThanOrEqual(DOWNLOAD_TTL_S);
    }
  });
});
