#!/usr/bin/env node
/*
 * Staff official photos in the console (owner decision 2026-11-14; apps/academorix/docs/src/internal/standards/ui.md "Avatars"
 * › "Staff official photos"): the avatar falls back to the character, families and athletes never
 * get a photo, the review queue's actions and the error codes behave, and the old admin-set
 * `profile_photo` path is gone.
 *
 *   node --test scripts/__tests__/staff-photo.test.mjs    (part of `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  approvedKeepsShowing,
  canApprove,
  canRemove,
  CHECKING_POLL_MAX,
  ownPhotoView,
  PHOTO_STATUS_LIFECYCLE,
  photoNeeded,
  photoNoticeView,
  photoToSend,
  photoUsable,
  pollAgain,
  staffPhotoSeenKey,
  uploadLabelKey,
  waitingPhotoLineKey,
  QUEUE_EMPTY_KEY,
  QUEUE_FILTERS,
  queueCount,
  queueAvatarRole,
  scanOutlastedPolling,
  staffAvatarShowsPhoto,
  staffPhotoFailure,
  staffPhotoFailureAction,
  staffPhotoQueried,
  stillChecking,
  verifiedMarkSize,
} from "../../src/functions/staff-photo.function.ts";

describe("staff photo notice line (ACA-683)", () => {
  test("holds the photo from others until the current notice is acknowledged", () => {
    const held = photoNoticeView({ requireValue: undefined, acknowledgedValue: "", loaded: true });
    assert.deepEqual(held, {
      asked: true,
      acknowledged: false,
      offerAcknowledge: true,
      photoHeld: true,
    });
    const off = photoNoticeView({ requireValue: false, acknowledgedValue: "", loaded: true });
    assert.equal(off.photoHeld, false);
    const done = photoNoticeView({
      requireValue: true,
      acknowledgedValue: "2026-11-26",
      loaded: true,
    });
    assert.equal(done.acknowledged, true);
    assert.equal(done.offerAcknowledge, false);
    assert.equal(done.photoHeld, false);
    const stale = photoNoticeView({
      requireValue: true,
      acknowledgedValue: "1999-01-01",
      loaded: true,
    });
    assert.equal(stale.photoHeld, true);
    assert.equal(
      photoNoticeView({ requireValue: true, acknowledgedValue: "", loaded: false })
        .offerAcknowledge,
      false,
    );
  });

  test("the notice line is written in en and ar; ru shows the approved English", () => {
    const keys = [
      "line",
      "acknowledge",
      "acknowledgeA11y",
      "acknowledged",
      "held",
      "saved",
      "settingOn",
      "settingOff",
    ];
    for (const l of ["en", "ar"]) {
      const c = locale(l);
      for (const k of keys)
        assert.ok(c[`console.staffPhoto.notice.${k}`], `${l} console.staffPhoto.notice.${k}`);
    }
    // ACA-2987 (CTO 29 Nov ruling, 1 Dec promotion): a machine-translated catalogue never carries
    // the acknowledged notice; ru reads the approved English with the pending-review line.
    const ru = locale("ru");
    for (const k of keys)
      assert.equal(
        ru[`console.staffPhoto.notice.${k}`],
        undefined,
        `ru console.staffPhoto.notice.${k}`,
      );
    // ACA-3070: the line lives in the i18n package's public `common` namespace (assets/lang/<l>/common.json).
    assert.ok(commonWords("ru").translationPendingReview);
  });
});

const src = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");
const locale = (l) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../../packages/figentra/i18n/assets/lang/${l}.json`, import.meta.url),
      "utf8",
    ),
  );
const commonWords = (l) =>
  JSON.parse(
    readFileSync(
      new URL(
        `../../../../../packages/figentra/i18n/assets/lang/${l}/common.json`,
        import.meta.url,
      ),
      "utf8",
    ),
  );
const catalogs = { en: locale("en"), ar: locale("ar"), ru: locale("ru") };
// ACA-2987: the legal and consent keys a catalogue that is not approved (ru) leaves to the approved English.
const legalFallback = new Set(
  readFileSync(
    new URL("../../../../../packages/figentra/i18n/legal-fallback.keys", import.meta.url),
    "utf8",
  )
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#")),
);
const en = catalogs.en;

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

  test("a raw photo falls back once its link failed to load, and a fresh link is tried", () => {
    assert.equal(photoUsable("https://x/a", null), true);
    assert.equal(photoUsable("https://x/a", "https://x/a"), false, "failed: the character");
    assert.equal(photoUsable("https://x/b", "https://x/a"), true, "a renewed link");
    assert.equal(photoUsable(null, null), false);
  });

  test("source guard: staff-avatar.tsx reads useStaffPhoto, draws PersonAvatar, falls back, verifiedA11y and the mark", () => {
    const s = src("components/dashboard/staff-avatar.tsx");
    assert.match(s, /useStaffPhoto\(/);
    // CTO, 27 Nov: never initials; without an approved photo, the cast character (PersonAvatar).
    assert.match(s, /<PersonAvatar\b/);
    assert.match(s, /photoUrl=\{shows \? url : null\}/);
    assert.doesNotMatch(s, /<RoleAvatar\b|initialsOf|initials=/);
    assert.match(s, /onPhotoError=\{\(\) => setFailedUrl\(url\)\}/, "a failed image falls back");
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
  test("source guard: staff places render <StaffAvatar userId=…>, not a bare RoleAvatar", () => {
    for (const p of staffPlaces) {
      const s = src(p);
      assert.match(s, /<StaffAvatar\b/, p);
      assert.match(s, /userId=\{/, `${p}: passes userId`);
      assert.doesNotMatch(s, /<RoleAvatar\b/, `${p}: still draws a bare RoleAvatar`);
    }
  });

  test('source guard: staff-profile.tsx reads useStaffPhoto(…, "1024") and no photoFileId', () => {
    const s = src("components/dashboard/staff/staff-profile.tsx");
    assert.match(s, /useStaffPhoto\(row\?\.staff\.userId \?\? null, "1024"\)/);
    assert.match(s, /photoVerified=\{!!photo\.data\}/);
    assert.doesNotMatch(s, /photoFileId/);
    assert.match(src("components/dashboard/people/person-360.tsx"), /VerifiedPhotoMark/);
  });

  test("source guard: family, athlete and studio files never mention StaffAvatar or useStaffPhoto", () => {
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
    const studio = new URL("../../src/components/studio/", import.meta.url);
    for (const f of walk(fileURLToPath(studio)))
      assert.doesNotMatch(readFileSync(f, "utf8"), /StaffAvatar|useStaffPhoto/, f);
  });

  test("Photo needed is flagged only for a known record without an approved photo", () => {
    assert.equal(photoNeeded(undefined), false, "unknown is not flagged");
    assert.equal(photoNeeded({ hasApproved: false }), true);
    assert.equal(photoNeeded({ hasApproved: true }), false);
  });

  test("source guard: staff lists call photoNeeded and render the Photo needed AttentionChip", () => {
    for (const p of [
      "components/dashboard/staff-view.tsx",
      "components/dashboard/staff/staff-profile.tsx",
    ]) {
      const s = src(p);
      assert.match(s, /photoNeeded\(r(?:ow)?\.officialPhoto\)/, p);
      assert.match(s, /<AttentionChip label=\{t\("staffPhoto\.needed"\)\} status="warning" \/>/, p);
    }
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

  test("each filter has its own empty text, and every one is translated", () => {
    assert.deepEqual(Object.keys(QUEUE_EMPTY_KEY), [...QUEUE_FILTERS]);
    assert.equal(new Set(Object.values(QUEUE_EMPTY_KEY)).size, QUEUE_FILTERS.length);
    for (const key of Object.values(QUEUE_EMPTY_KEY))
      for (const [l, c] of Object.entries(catalogs)) assert.ok(c[key]?.trim(), `${l}: ${key}`);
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

  test("a scan that outlasts the dropzone's polling is noticed on the second hand-over", () => {
    const scanning = { id: "fil_1", status: "scanning" };
    assert.equal(scanOutlastedPolling(scanning, null), false, "first hand-over: still polling");
    assert.equal(scanOutlastedPolling(scanning, "fil_1"), true, "polling ended, still scanning");
    assert.equal(scanOutlastedPolling({ id: "fil_1", status: "pending" }, "fil_1"), true);
    assert.equal(scanOutlastedPolling({ id: "fil_1", status: "clean" }, "fil_1"), false);
    assert.equal(scanOutlastedPolling({ id: "fil_2", status: "scanning" }, "fil_1"), false);
    assert.equal(scanOutlastedPolling(null, "fil_1"), false);
  });

  test("re-reading while a photo is checked stops after 30 polls, like the phone", () => {
    assert.equal(CHECKING_POLL_MAX, 30);
    assert.equal(pollAgain(0), true);
    assert.equal(pollAgain(29), true);
    assert.equal(pollAgain(30), false);
    assert.equal(pollAgain(2, 2), false);
  });

  test("source guard: staff-photos-panel.tsx review, reject, remove and add calls", () => {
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

  test("source guard: staff-photos-panel.tsx saves staff.officialPhoto.missing with its version", () => {
    const s = src("components/dashboard/settings/staff-photos-panel.tsx");
    assert.match(s, /"staff\.officialPhoto\.missing"/);
    assert.match(s, /useSaveSetting\(\)/);
    assert.match(s, /expectedVersion: entry\.rowVersion/);
    assert.match(s, /isDisabled=\{!entry\?\.editable/, "the server says who may change it");
    assert.match(s, /console\.staffPhoto\.queue\.mode\.help/);
  });

  test('source guard: users-access-page.tsx gates the Photos tab on useCan("staff.photos.review")', () => {
    const s = src("components/dashboard/settings/users-access-page.tsx");
    assert.match(s, /useCan\("staff\.photos\.review", null\)/);
    assert.match(s, /console\.staffPhoto\.queue\.tabCount/);
    assert.match(s, /<StaffPhotosPanel \/>/);
  });
});

describe("the queue's fallback character", () => {
  test("follows the person's role from their title, not always the coach", () => {
    assert.equal(queueAvatarRole("admin"), "admin");
    assert.equal(queueAvatarRole("front_desk"), "admin");
    assert.equal(queueAvatarRole("head_coach"), "coach");
    assert.equal(queueAvatarRole("assistant_coach"), "coach");
    assert.equal(queueAvatarRole("coach"), "coach");
  });

  test("source guard: the queue passes the row's avatar and role, never a hard-coded coach", () => {
    const s = src("components/dashboard/settings/staff-photos-panel.tsx");
    assert.match(s, /avatar=\{row\.avatar \?\? undefined\}/);
    assert.match(s, /role=\{queueAvatarRole\(row\.title\)\}/);
    assert.doesNotMatch(s, /role="coach"/);
  });
});

describe("error codes", () => {
  const err = (errorCode) => ({ code: "failed_precondition", message: "m", errorCode });

  test("each staff photo code has its own handling", () => {
    assert.equal(staffPhotoFailure(err("tenancy_staff_photo_changed")), "changed");
    assert.equal(staffPhotoFailure(err("tenancy_staff_photo_still_checking")), "stillChecking");
    assert.equal(staffPhotoFailure(err("tenancy_staff_photo_reason_needed")), "reasonNeeded");
    assert.equal(staffPhotoFailure(err("tenancy_staff_photo_not_staff")), "notStaff");
    assert.equal(staffPhotoFailure(err("tenancy_staff_photo_used_elsewhere")), "usedElsewhere");
    assert.equal(staffPhotoFailure(err("tenancy_staff_photo_clearing")), "clearing");
    assert.equal(staffPhotoFailure(err("tenancy_staff_photo_not_own_review")), "other");
    assert.equal(staffPhotoFailure(err("tenancy_choose_photo_uploaded_as_staff_photo")), "other");
    assert.equal(staffPhotoFailure(new Error("network")), "other");
    assert.equal(staffPhotoFailure(null), "other");
  });

  test("a newer photo reloads the queue; still checking offers a retry when there is one", () => {
    const changed = err("tenancy_staff_photo_changed");
    const checking = err("tenancy_staff_photo_still_checking");
    const none = { reload: false, offerRetry: false, newUpload: false };
    assert.deepEqual(staffPhotoFailureAction(changed, true), { ...none, reload: true });
    assert.deepEqual(staffPhotoFailureAction(checking, true), { ...none, offerRetry: true });
    assert.deepEqual(staffPhotoFailureAction(checking, false), none);
    assert.deepEqual(
      staffPhotoFailureAction(err("tenancy_staff_photo_not_own_review"), true),
      none,
    );
    // Not staff here: retrying can't help, so no retry is offered.
    assert.deepEqual(staffPhotoFailureAction(err("tenancy_staff_photo_not_staff"), true), none);
    // The previous photo is still being cleared: hours, not a moment, so no retry either.
    assert.deepEqual(staffPhotoFailureAction(err("tenancy_staff_photo_clearing"), true), none);
  });

  test("a photo already another staff member's clears the upload and asks for a new one", () => {
    assert.deepEqual(staffPhotoFailureAction(err("tenancy_staff_photo_used_elsewhere"), true), {
      reload: false,
      offerRetry: false,
      newUpload: true,
    });
  });

  test("every staff photo error code has copy in en, ar and ru", () => {
    for (const code of [
      "tenancy_staff_photo_changed",
      "tenancy_staff_photo_still_checking",
      "tenancy_staff_photo_not_own_review",
      "tenancy_staff_photo_not_staff",
      "tenancy_staff_photo_used_elsewhere",
      "tenancy_staff_photo_reason_needed",
      "tenancy_staff_photo_clearing",
      "tenancy_choose_photo_uploaded_as_staff_photo",
      "tenancy_no_staff_role_in_this_academy",
    ])
      for (const [l, c] of Object.entries(catalogs))
        assert.ok(c[`error.code.${code}`]?.trim(), `${l}: error.code.${code}`);
  });

  test("source guard: both panels toast refusals with notify.apiError and use the failure action", () => {
    const s = src("components/dashboard/settings/staff-photos-panel.tsx");
    assert.match(s, /staffPhotoFailureAction\(e, !!retry\)/);
    assert.match(s, /if \(reload\) void refetch\(\);/);
    assert.match(s, /if \(newUpload\) /);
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

  test("source guard: official-photo-panel.tsx purpose, press-again withdraw, eligible check, mounted", () => {
    const s = src("components/dashboard/staff/official-photo-panel.tsx");
    assert.match(s, /purpose="staff_official_photo"/);
    assert.match(s, /submit\.mutate\(\{ fileId: null \}/, "withdraw");
    assert.match(
      s,
      /<ConfirmPressButton\b[\s\S]*?onConfirm=\{withdraw\}/,
      "withdraw presses twice",
    );
    assert.match(s, /useCheckingPoll\(/, "capped poll");
    assert.match(s, /if \(!m\.eligible \|\| !view\) return null;/, "staff roles only");
    assert.match(src("components/dashboard/my-profile-view.tsx"), /<OfficialPhotoPanel\b/);
  });

  test("every photo status maps to a lifecycle chip", () => {
    assert.deepEqual(Object.keys(PHOTO_STATUS_LIFECYCLE).sort(), [
      "approved",
      "missing",
      "pending",
      "rejected",
    ]);
  });
});

describe("the staff photo screens (ACA-1168, StaffPhotoMine and StaffPhotoEverywhere)", () => {
  test("Staff 360 says what others see: the character, the approved photo, or approved while a new one waits", () => {
    assert.equal(
      staffPhotoSeenKey({ status: "missing", hasApproved: false }),
      "console.staffPhoto.staff.character",
    );
    assert.equal(
      staffPhotoSeenKey({ status: "pending", hasApproved: false }),
      "console.staffPhoto.staff.character",
      "a first photo still waiting: the character shows",
    );
    assert.equal(
      staffPhotoSeenKey({ status: "approved", hasApproved: true }),
      "console.staffPhoto.staff.approved",
    );
    assert.equal(
      staffPhotoSeenKey({ status: "pending", hasApproved: true }),
      "console.staffPhoto.staff.pendingOverApproved",
    );
    assert.equal(
      staffPhotoSeenKey({ status: "rejected", hasApproved: true }),
      "console.staffPhoto.staff.approved",
      "a rejected newer photo leaves the approved one showing",
    );
  });

  test("the waiting photo reads checking, waiting for approval, or could not be checked", () => {
    assert.equal(waitingPhotoLineKey("checking"), "console.staffPhoto.checking");
    assert.equal(waitingPhotoLineKey("ready"), "console.staffPhoto.waiting");
    assert.equal(waitingPhotoLineKey("failed"), "console.staffPhoto.notChecked");
  });

  test("the approved photo keeps showing only over an approved one that the new one can still replace", () => {
    assert.equal(approvedKeepsShowing(true, "checking"), true);
    assert.equal(approvedKeepsShowing(true, "ready"), true);
    assert.equal(approvedKeepsShowing(true, "failed"), false);
    assert.equal(approvedKeepsShowing(false, "ready"), false);
  });

  test("the drop zone asks for a new photo once one is approved", () => {
    assert.equal(uploadLabelKey(false), "console.staffPhoto.upload");
    assert.equal(uploadLabelKey(true), "console.staffPhoto.uploadNew");
  });

  test("a sent photo keeps the dropzone's own id type (no cast at the call)", () => {
    const file = { id: "fil_1", status: "clean" };
    assert.equal(photoToSend(file, null, { waitForScan: false }), "fil_1");
    assert.equal(photoToSend(file, "fil_1", { waitForScan: false }), null);
  });

  test("every word the two screens show is translated in en, ar, ru, hi and ur", () => {
    const keys = [
      "console.staffPhoto.approvedOn",
      "console.staffPhoto.characterShows",
      "console.staffPhoto.keepsShowing",
      "console.staffPhoto.notChecked",
      "console.staffPhoto.sentAt",
      "console.staffPhoto.showingEverywhere",
      "console.staffPhoto.showingNow",
      "console.staffPhoto.staff.approved",
      "console.staffPhoto.staff.character",
      "console.staffPhoto.staff.pendingOverApproved",
      "console.staffPhoto.uploadNew",
    ];
    for (const l of ["en", "ar", "ru", "hi", "ur"]) {
      const c = locale(l);
      for (const k of keys) assert.equal(typeof c[k], "string", `${l}: ${k}`);
    }
  });

  test("source guard: both screens read their words from the rules above, and the panel keeps the reuse step", () => {
    const panel = src("components/dashboard/staff/official-photo-panel.tsx");
    assert.match(panel, /t\(waitingPhotoLineKey\(pending\.state\)\)/);
    assert.match(panel, /approvedKeepsShowing\(/);
    assert.match(panel, /t\(uploadLabelKey\(/);
    assert.match(panel, /<ReusePhotoStep\b/, "ACA-1473's reuse step stays");
    assert.doesNotMatch(panel, / as FileRef/);
    assert.match(
      src("components/dashboard/staff/staff-photo.tsx"),
      /t\(staffPhotoSeenKey\(row\.officialPhoto\)\)/,
    );
  });
});

describe("the old admin-set photo is retired", () => {
  test("source guard: no console file names files.staffPhoto.* or a staff profile_photo", () => {
    for (const f of walk(fileURLToPath(new URL("../../src/", import.meta.url)))) {
      const s = readFileSync(f, "utf8");
      assert.doesNotMatch(s, /files\.staffPhoto\./, f);
    }
    assert.doesNotMatch(
      src("components/dashboard/staff/staff-photo.tsx"),
      /FileDropzone|profile_photo/,
    );
    for (const k of Object.keys(en)) assert.ok(!k.startsWith("files.staffPhoto."), k);
  });

  test("source guard: every staff photo key the console names exists in en, ar and ru (ru: unless it is legal text)", () => {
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
        /"((?:console\.)?staffPhoto\.[\w.]+|setting\.(?:staff|option\.staffPhoto)\.[\w.]+|error\.code\.tenancy_[\w]+)"/g,
      ))
        for (const [l, c] of Object.entries(catalogs))
          if (l === "ru" && legalFallback.has(m[1]))
            assert.equal(c[m[1]], undefined, `${p}: ru carries the legal text ${m[1]}`);
          else assert.ok(c[m[1]]?.trim(), `${p}: ${l} is missing ${m[1]}`);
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
