#!/usr/bin/env node
/*
 * Staff official photos in the console (owner decision 2026-11-14; docs/standards/ui.md "Avatars"
 * › "Staff official photos"): the avatar falls back to the character, families and athletes never
 * get a photo, the review queue's actions and the error codes behave, and the old admin-set
 * `profile_photo` path is gone.
 *
 *   node --test scripts/staff-photo.test.mjs    (part of `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  canApprove,
  canRemove,
  ownPhotoView,
  PHOTO_STATUS_LIFECYCLE,
  photoNeeded,
  photoToSend,
  QUEUE_FILTERS,
  queueCount,
  staffAvatarShowsPhoto,
  staffPhotoFailure,
  staffPhotoQueried,
  stillChecking,
  verifiedMarkSize,
} from "../src/lib/staff-photo.ts";

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const en = JSON.parse(
  readFileSync(new URL("../../../packages/figentra/i18n/locales/en.json", import.meta.url), "utf8"),
);

describe("StaffAvatar: photo or character", () => {
  test("only a staff role with a login asks for a photo; families and athletes never do", () => {
    for (const role of ["owner", "admin", "medical", "coach"])
      assert.equal(staffPhotoQueried(role, "usr_1"), true, role);
    assert.equal(staffPhotoQueried("guardian", "usr_1"), false);
    assert.equal(staffPhotoQueried("athlete", "usr_1"), false);
    assert.equal(staffPhotoQueried("coach", null), false);
    assert.equal(staffPhotoQueried("coach", ""), false);
  });

  test("draws the photo only with a link that has not failed; otherwise the character", () => {
    const base = { role: "coach", userId: "usr_1", failedUrl: null };
    assert.equal(staffAvatarShowsPhoto({ ...base, url: "https://x/a.webp" }), true);
    assert.equal(staffAvatarShowsPhoto({ ...base, url: null }), false, "no approved photo");
    assert.equal(
      staffAvatarShowsPhoto({ ...base, url: "https://x/a.webp", failedUrl: "https://x/a.webp" }),
      false,
      "the image failed to load",
    );
    assert.equal(
      staffAvatarShowsPhoto({ ...base, url: "https://x/b.webp", failedUrl: "https://x/a.webp" }),
      true,
      "a fresh link is tried again",
    );
    assert.equal(
      staffAvatarShowsPhoto({ ...base, role: "guardian", url: "https://x/a.webp" }),
      false,
    );
    assert.equal(
      staffAvatarShowsPhoto({ ...base, role: "athlete", url: "https://x/a.webp" }),
      false,
    );
  });

  test("the verified mark is 12 px under 40 px and 16 px from 40 px", () => {
    assert.equal(verifiedMarkSize(undefined), "sm");
    assert.equal(verifiedMarkSize("size-7"), "sm");
    assert.equal(verifiedMarkSize("size-8 rounded"), "sm");
    assert.equal(verifiedMarkSize("size-10"), "lg");
    assert.equal(verifiedMarkSize("-mt-10 size-20"), "lg");
    assert.equal(verifiedMarkSize("sm:size-20 size-8"), "sm", "the unprefixed size counts");
  });

  test("the component falls back to RoleAvatar, names the photo and marks it", () => {
    const s = src("components/dashboard/staff-avatar.tsx");
    assert.match(s, /useStaffPhoto\(/);
    assert.match(s, /return <RoleAvatar \{\.\.\.rest\} shape=\{shape\} \/>/);
    assert.match(s, /onError=\{\(\) => setFailedUrl\(url\)\}/, "a failed image falls back");
    assert.match(s, /t\("staffPhoto\.verifiedA11y"/, "accessible name says official photo");
    assert.match(s, /CircleCheckFill/);
    assert.match(s, /end-0 bottom-0/, "mark at the bottom end corner (RTL-safe)");
    assert.match(s, /text-success/);
  });
});

describe("where StaffAvatar is used", () => {
  const staffPlaces = [
    "components/dashboard/staff-view.tsx",
    "components/dashboard/settings/users-access-page.tsx",
    "components/dashboard/staff/staff-photo.tsx",
    "components/dashboard/my-profile-view.tsx",
    "components/dashboard/shell.tsx",
    "components/platform/account-drawer.tsx",
  ];
  test("every staff place draws StaffAvatar with the person's login", () => {
    for (const p of staffPlaces) {
      const s = src(p);
      assert.match(s, /<StaffAvatar\b/, p);
      assert.match(s, /userId=\{/, `${p}: passes userId`);
      assert.doesNotMatch(s, /<RoleAvatar\b/, `${p}: still draws a bare RoleAvatar`);
    }
  });

  test("Staff 360 shows the approved official photo with the mark, never the legacy file", () => {
    const s = src("components/dashboard/staff/staff-profile.tsx");
    assert.match(s, /useStaffPhoto\(row\?\.staff\.userId \?\? null, "1024"\)/);
    assert.match(s, /photoVerified=\{!!photo\.data\}/);
    assert.doesNotMatch(s, /photoFileId/);
    assert.match(src("components/dashboard/people/person-360.tsx"), /VerifiedPhotoMark/);
  });

  test("family and athlete views never get a staff photo", () => {
    const family = [
      "components/dashboard/families/families-view.tsx",
      "components/dashboard/athletes-view.tsx",
      "components/dashboard/athletes/profile-guardians.tsx",
      "components/dashboard/athletes/guardian-360.tsx",
      "components/dashboard/community/kit.tsx",
    ];
    for (const p of family) {
      const s = src(p);
      assert.doesNotMatch(s, /StaffAvatar|useStaffPhoto|photoVerified/, p);
    }
    const studio = new URL("../src/components/studio/", import.meta.url);
    for (const f of walk(fileURLToPath(studio)))
      assert.doesNotMatch(readFileSync(f, "utf8"), /StaffAvatar|useStaffPhoto/, f);
  });

  test("staff lists add a Photo needed chip beside the avatar, not a badge on it", () => {
    for (const p of [
      "components/dashboard/staff-view.tsx",
      "components/dashboard/staff/staff-profile.tsx",
    ]) {
      const s = src(p);
      assert.match(s, /photoNeeded\(r(?:ow)?\.officialPhoto\)/, p);
      assert.match(s, /<AttentionChip label=\{t\("staffPhoto\.needed"\)\} status="warning" \/>/, p);
    }
    assert.equal(photoNeeded(undefined), false, "unknown is not flagged");
    assert.equal(photoNeeded({ hasApproved: false }), true);
    assert.equal(photoNeeded({ hasApproved: true }), false);
  });
});

describe("review queue actions", () => {
  const row = (o) => ({
    pendingFileId: null,
    pendingUrl: null,
    hasApproved: false,
    ...o,
  });

  test("filters are needed, waiting and approved, counted by the server", () => {
    assert.deepEqual([...QUEUE_FILTERS], ["needed", "pending", "approved"]);
    const counts = { staff: 9, needed: 4, pending: 2, approved: 5 };
    assert.equal(queueCount(counts, "needed"), 4);
    assert.equal(queueCount(counts, "pending"), 2);
    assert.equal(queueCount(undefined, "approved"), null);
  });

  test("approve needs a checked waiting photo; reject and remove follow what exists", () => {
    assert.equal(canApprove(row({ pendingFileId: "fil_1", pendingUrl: "https://x/p" })), true);
    assert.equal(canApprove(row({ pendingFileId: "fil_1" })), false, "still being checked");
    assert.equal(stillChecking(row({ pendingFileId: "fil_1" })), true);
    assert.equal(stillChecking(row({})), false);
    assert.equal(canApprove(row({})), false);
    assert.equal(canRemove(row({})), false, "nothing to remove");
    assert.equal(canRemove(row({ hasApproved: true })), true);
    assert.equal(canRemove(row({ pendingFileId: "fil_1" })), true);
  });

  test("a reviewer's photo for someone is sent only once checked clean, and only once", () => {
    const wait = { waitForScan: true };
    assert.equal(photoToSend({ id: "fil_1", status: "scanning" }, null, wait), null);
    assert.equal(photoToSend({ id: "fil_1", status: "pending" }, null, wait), null);
    assert.equal(photoToSend({ id: "fil_1", status: "clean" }, null, wait), "fil_1");
    assert.equal(photoToSend({ id: "fil_1", status: "clean" }, "fil_1", wait), null, "no resend");
    assert.equal(photoToSend({ id: "fil_1", status: "infected" }, null, wait), null);
  });

  test("one's own photo is sent as soon as it is uploaded, never quarantined, never twice", () => {
    const now = { waitForScan: false };
    assert.equal(photoToSend({ id: "fil_2", status: "scanning" }, null, now), "fil_2");
    assert.equal(photoToSend({ id: "fil_2", status: "clean" }, "fil_2", now), null);
    assert.equal(photoToSend({ id: "fil_2", status: "unscannable" }, null, now), null);
    assert.equal(photoToSend(null, null, now), null);
  });

  test("the queue panel approves, rejects with a checked reason, removes and adds", () => {
    const s = src("components/dashboard/settings/staff-photos-panel.tsx");
    assert.match(s, /decision: "approve", pendingFileId: row\.pendingFileId/);
    assert.match(s, /decision: "reject"/);
    assert.match(s, /checkRejectReason\(typed\)/, "the reason is checked before sending");
    assert.match(s, /<ReasonDialog\b/);
    assert.match(s, /fileId: null/, "remove");
    assert.match(s, /photoToSend\(file, sent\.current, \{ waitForScan: true \}\)/, "add waits");
    assert.match(s, /<ConfirmDialog\b/, "remove confirms");
    assert.match(s, /purpose="staff_official_photo"/);
    assert.match(s, /role="group"/, "each row names its person for the buttons inside");
  });

  test("the warn / block setting is saved through the settings service", () => {
    const s = src("components/dashboard/settings/staff-photos-panel.tsx");
    assert.match(s, /"staff\.officialPhoto\.missing"/);
    assert.match(s, /useSaveSetting\(\)/);
    assert.match(s, /expectedVersion: entry\.rowVersion/);
    assert.match(s, /isDisabled=\{!entry\?\.editable/, "the server says who may change it");
    assert.match(s, /console\.staffPhoto\.queue\.mode\.help/);
  });

  test("Users and access shows the Photos tab only to reviewers, with the waiting count", () => {
    const s = src("components/dashboard/settings/users-access-page.tsx");
    assert.match(s, /useCan\("staff\.photos\.review", null\)/);
    assert.match(s, /console\.staffPhoto\.queue\.tabCount/);
    assert.match(s, /<StaffPhotosPanel \/>/);
  });
});

describe("error codes", () => {
  const err = (errorCode) => ({ code: "failed_precondition", message: "m", errorCode });

  test("each staff photo code has its own handling", () => {
    assert.equal(staffPhotoFailure(err("tenancy_staff_photo_changed")), "changed");
    assert.equal(staffPhotoFailure(err("tenancy_staff_photo_still_checking")), "stillChecking");
    assert.equal(staffPhotoFailure(err("tenancy_staff_photo_reason_needed")), "reasonNeeded");
    assert.equal(staffPhotoFailure(err("tenancy_staff_photo_not_own_review")), "other");
    assert.equal(staffPhotoFailure(err("tenancy_choose_photo_uploaded_as_staff_photo")), "other");
    assert.equal(staffPhotoFailure(new Error("network")), "other");
    assert.equal(staffPhotoFailure(null), "other");
  });

  test("a newer photo reloads the queue; still checking offers a retry; all are toasted", () => {
    const s = src("components/dashboard/settings/staff-photos-panel.tsx");
    assert.match(s, /if \(kind === "changed"\) void refetch\(\);/);
    assert.match(s, /kind === "stillChecking" && retry/);
    assert.match(s, /notify\.apiError\(/);
    const own = src("components/dashboard/staff/official-photo-panel.tsx");
    assert.match(own, /notify\.apiError\(e\)/);
  });
});

describe("My profile › Official photo", () => {
  const base = { status: "missing", approved: null, pending: null, rejection: null, mode: "warn" };

  test("shows the approved photo, the waiting one, the reason and the block notice", () => {
    assert.deepEqual(ownPhotoView(base), {
      approvedUrl: null,
      pending: null,
      rejection: null,
      blockNotice: false,
      checking: false,
    });
    const waiting = ownPhotoView({
      ...base,
      status: "pending",
      approved: { url: "https://x/a" },
      pending: { url: null, state: "checking" },
      rejection: { reason: "Too dark" },
      mode: "block",
    });
    assert.equal(waiting.approvedUrl, "https://x/a");
    assert.equal(waiting.checking, true);
    assert.equal(waiting.rejection, null, "a newer photo hides the old reason");
    assert.equal(waiting.blockNotice, false, "an approved photo keeps them assignable");
    const rejected = ownPhotoView({
      ...base,
      status: "rejected",
      rejection: { reason: "Too dark" },
      mode: "block",
    });
    assert.equal(rejected.rejection, "Too dark");
    assert.equal(rejected.blockNotice, true);
  });

  test("the panel uploads as staff_official_photo, withdraws and is mounted on My profile", () => {
    const s = src("components/dashboard/staff/official-photo-panel.tsx");
    assert.match(s, /purpose="staff_official_photo"/);
    assert.match(s, /submit\.mutate\(\{ fileId: null \}/, "withdraw");
    assert.match(s, /if \(!m\.eligible \|\| !view\) return null;/, "staff roles only");
    assert.match(src("components/dashboard/my-profile-view.tsx"), /<OfficialPhotoPanel\b/);
  });

  test("status chips carry a word and an icon for every status", () => {
    assert.deepEqual(Object.keys(PHOTO_STATUS_LIFECYCLE).sort(), [
      "approved",
      "missing",
      "pending",
      "rejected",
    ]);
  });
});

describe("the old admin-set photo is retired", () => {
  test("no console file uses files.staffPhoto.* or uploads a staff profile_photo", () => {
    for (const f of walk(fileURLToPath(new URL("../src/", import.meta.url)))) {
      const s = readFileSync(f, "utf8");
      assert.doesNotMatch(s, /files\.staffPhoto\./, f);
    }
    assert.doesNotMatch(
      src("components/dashboard/staff/staff-photo.tsx"),
      /FileDropzone|profile_photo/,
    );
    for (const k of Object.keys(en)) assert.ok(!k.startsWith("files.staffPhoto."), k);
  });

  test("every staff photo key the console uses exists", () => {
    const files = [
      "components/dashboard/staff-avatar.tsx",
      "components/dashboard/staff/staff-photo.tsx",
      "components/dashboard/staff/official-photo-panel.tsx",
      "components/dashboard/settings/staff-photos-panel.tsx",
      "components/dashboard/settings/users-access-page.tsx",
      "components/dashboard/people/person-360.tsx",
    ];
    for (const p of files)
      for (const m of src(p).matchAll(
        /"((?:console\.)?staffPhoto\.[\w.]+|setting\.(?:staff|option\.staffPhoto)\.[\w.]+)"/g,
      ))
        assert.ok(m[1] in en, `${p}: missing key ${m[1]}`);
  });
});

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(tsx?|mjs)$/.test(name)) out.push(p);
  }
  return out;
}
