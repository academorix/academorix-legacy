import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications, support } from "~encore/clients";

import { idem, testSlug } from "../../../../lib/testing";
import {
  operatorWithCapabilities,
  supportWorld,
  type SupportWorld,
} from "../contracts/testing/test-world";

/*
 * Ops > Notification wording (HARDCODED-SCAN-PLAN move 7), the Support Service's gate in front of
 * the notifications service's platform copy: every operator reads; the roster's `platform_config`
 * writes, with a fresh second factor and a reason; anyone else answers `not_found`. Every write
 * lands in the operator trail with key, language and channel, never the wording itself.
 * Nothing is asserted about versions by number: the table is global and keeps every version, so
 * each test reads the draft's version from the answer.
 */

/** The refusal as `<encore code>/<stable code>`, or "ok". */
const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return `${err.code}/${errorCodeOf(err.details) ?? "-"}`;
  }
};

const NOT_FOUND = "not_found/support_not_found";
const STEP_UP = "permission_denied/operator_step_up_required";

// A key and language other tests do not publish for (the table is global).
const KEY = "progress.assessment_published";
const LOCALE = "ru";
const CHANNEL = "push";

describe("ops notification wording (support gate)", () => {
  let W: SupportWorld;

  const base = { key: KEY, locale: LOCALE, channel: CHANNEL };
  const draftBody = (token: string) => ({
    ...base,
    subject: "{{academyName}}: результат",
    body: `{{defaultBody}} Wording ${token}`,
  });

  beforeAll(async () => {
    W = await supportWorld("opsn");
    // A tidy start: no waiting draft, nothing served (a previous run may have left either).
    const ops = { operatorId: W.operator.userID };
    await notifications.opsDiscardPlatformCopyDraft({ ...base, ...ops });
    await notifications.opsWithdrawPlatformCopy({ ...base, ...ops }).catch(() => undefined);
  });

  it("an operator without platform_config reads (canEdit false), but every write answers not_found", async () => {
    const reader = await operatorWithCapabilities(["support"]);
    const as = { authData: reader };
    const overview = await support.operatorNotificationCopy(as);
    expect(overview.canEdit).toBe(false);
    expect(overview.templates.map((t) => t.key)).toContain(KEY);
    const d = await support.operatorNotificationCopyOne({ key: KEY, locale: LOCALE }, as);
    expect(d).toMatchObject({ key: KEY, locale: LOCALE, canEdit: false });
    expect(d.channels.map((c) => c.channel)).toEqual(["push", "sms", "whatsapp", "email"]);

    const reason = "Checking the gate for a reader";
    for (const [name, call] of Object.entries({
      save: () =>
        support.saveOperatorNotificationCopyDraft(
          { ...draftBody("x"), idempotencyKey: idem(), changeNote: reason },
          as,
        ),
      discard: () =>
        support.discardOperatorNotificationCopyDraft(
          { ...base, idempotencyKey: idem(), reason },
          as,
        ),
      publish: () =>
        support.publishOperatorNotificationCopy(
          { ...base, version: 1, idempotencyKey: idem(), reason },
          as,
        ),
      withdraw: () =>
        support.withdrawOperatorNotificationCopy({ ...base, idempotencyKey: idem(), reason }, as),
    }))
      expect(await outcome(call()), name).toBe(NOT_FOUND);
  });

  it("an academy member (not an operator) cannot read or write", async () => {
    const as = { authData: W.owner };
    expect(await outcome(support.operatorNotificationCopy(as))).toBe(NOT_FOUND);
    expect(
      await outcome(support.operatorNotificationCopyOne({ key: KEY, locale: LOCALE }, as)),
    ).toBe(NOT_FOUND);
    expect(
      await outcome(
        support.saveOperatorNotificationCopyDraft(
          { ...draftBody("x"), idempotencyKey: idem(), changeNote: "An owner is not an operator" },
          as,
        ),
      ),
    ).toBe(NOT_FOUND);
  });

  it("platform_config without a fresh second factor gets the step-up error on every write", async () => {
    const stale = await operatorWithCapabilities(["platform_config"], { fresh: false });
    const as = { authData: stale };
    const reason = "Checking the step-up gate";
    // A stale factor still reads, and the page can offer to edit.
    expect((await support.operatorNotificationCopy(as)).canEdit).toBe(true);
    expect(
      await outcome(
        support.saveOperatorNotificationCopyDraft(
          { ...draftBody("x"), idempotencyKey: idem(), changeNote: reason },
          as,
        ),
      ),
    ).toBe(STEP_UP);
    expect(
      await outcome(
        support.discardOperatorNotificationCopyDraft(
          { ...base, idempotencyKey: idem(), reason },
          as,
        ),
      ),
    ).toBe(STEP_UP);
    expect(
      await outcome(
        support.publishOperatorNotificationCopy(
          { ...base, version: 1, idempotencyKey: idem(), reason },
          as,
        ),
      ),
    ).toBe(STEP_UP);
    expect(
      await outcome(
        support.withdrawOperatorNotificationCopy({ ...base, idempotencyKey: idem(), reason }, as),
      ),
    ).toBe(STEP_UP);
  });

  it("a reason (or change note) under 10 characters is refused on every write", async () => {
    const writer = await operatorWithCapabilities(["platform_config"]);
    const as = { authData: writer };
    const short = "too short";
    const invalid = "invalid_argument/support_reason_must_be_characters";
    expect(
      await outcome(
        support.saveOperatorNotificationCopyDraft(
          { ...draftBody("x"), idempotencyKey: idem(), changeNote: short },
          as,
        ),
      ),
    ).toBe(invalid);
    expect(
      await outcome(
        support.discardOperatorNotificationCopyDraft(
          { ...base, idempotencyKey: idem(), reason: short },
          as,
        ),
      ),
    ).toBe(invalid);
    expect(
      await outcome(
        support.publishOperatorNotificationCopy(
          { ...base, version: 1, idempotencyKey: idem(), reason: short },
          as,
        ),
      ),
    ).toBe(invalid);
    expect(
      await outcome(
        support.withdrawOperatorNotificationCopy(
          { ...base, idempotencyKey: idem(), reason: short },
          as,
        ),
      ),
    ).toBe(invalid);
    // Nothing was saved by the refused save.
    const d = await support.operatorNotificationCopyOne({ key: KEY, locale: LOCALE }, as);
    expect(d.channels.find((c) => c.channel === CHANNEL)!.draft).toBeNull();
  });

  it("with platform_config and a fresh factor: save, publish and withdraw work, each in the operator trail without the wording", async () => {
    const writer = await operatorWithCapabilities(["platform_config"], { name: "Wanda Writer" });
    const as = { authData: writer };
    const token = testSlug("tok");
    const secretWords = `Wording ${token}`;
    const saveNote = `Saving the draft ${token}`;
    const publishReason = `Publishing the draft ${token}`;
    const discardReason = `Discarding the idea ${token}`;
    const withdrawReason = `Back to the code's words ${token}`;
    const pick = (d: Awaited<ReturnType<typeof support.operatorNotificationCopyOne>>) =>
      d.channels.find((c) => c.channel === CHANNEL)!;

    // Save: a draft, written by this operator, with a filled preview.
    const saved = await support.saveOperatorNotificationCopyDraft(
      { ...draftBody(token), idempotencyKey: idem(), changeNote: saveNote },
      as,
    );
    expect(saved.canEdit).toBe(true);
    const draft = pick(saved).draft!;
    expect(draft).toMatchObject({
      status: "draft",
      editedBy: writer.userID,
      changeNote: saveNote,
      body: `{{defaultBody}} ${secretWords}`,
    });
    expect(draft.preview.body).toContain(secretWords);
    expect(pick(saved).published).toBeNull();

    // Publish it.
    const published = await support.publishOperatorNotificationCopy(
      { ...base, version: draft.version, idempotencyKey: idem(), reason: publishReason },
      as,
    );
    expect(pick(published).draft).toBeNull();
    expect(pick(published).published).toMatchObject({
      version: draft.version,
      status: "published",
      publishedBy: writer.userID,
    });

    // A second idea is saved and discarded; the published version stays.
    const idea = await support.saveOperatorNotificationCopyDraft(
      { ...draftBody(`${token}-idea`), idempotencyKey: idem(), changeNote: saveNote },
      as,
    );
    expect(pick(idea).draft!.version).toBe(draft.version + 1);
    const discarded = await support.discardOperatorNotificationCopyDraft(
      { ...base, idempotencyKey: idem(), reason: discardReason },
      as,
    );
    expect(pick(discarded).draft).toBeNull();
    expect(pick(discarded).published).toMatchObject({ version: draft.version });

    // A stale version is a precondition failure, nothing else.
    expect(
      await outcome(
        support.publishOperatorNotificationCopy(
          { ...base, version: draft.version, idempotencyKey: idem(), reason: publishReason },
          as,
        ),
      ),
    ).toBe("failed_precondition/notifications_platform_copy_not_a_draft");

    // Withdraw: back to the code's wording.
    const withdrawn = await support.withdrawOperatorNotificationCopy(
      { ...base, idempotencyKey: idem(), reason: withdrawReason },
      as,
    );
    expect(pick(withdrawn).published).toBeNull();
    expect(pick(withdrawn).history[0]).toMatchObject({ status: "withdrawn" });
    // Nothing left to withdraw.
    expect(
      await outcome(
        support.withdrawOperatorNotificationCopy(
          { ...base, idempotencyKey: idem(), reason: withdrawReason },
          as,
        ),
      ),
    ).toBe("failed_precondition/notifications_platform_copy_nothing_to_withdraw");

    // The operator trail (roster capability): one row per write, naming key / language / channel
    // and the note, never the wording.
    const { entries } = await support.operatorTrail({ limit: 500 }, { authData: W.operator });
    const mine = entries.filter((e) => e.body.includes(token));
    const where = `${KEY} ${LOCALE} ${CHANNEL}`;
    const rows = (action: string) => mine.filter((e) => e.action === action);
    expect(rows("notification_copy.draft_saved")).toHaveLength(2);
    expect(rows("notification_copy.published")).toHaveLength(1);
    expect(rows("notification_copy.draft_discarded")).toHaveLength(1);
    expect(rows("notification_copy.withdrawn")).toHaveLength(1);
    expect(mine).toHaveLength(5);
    for (const e of mine) {
      expect(e).toMatchObject({ source: "action", tenantId: null, operatorName: "Wanda Writer" });
      expect(e.body).toContain(where);
      expect(e.body).not.toContain(secretWords);
      expect(e.body).not.toContain("{{defaultBody}}");
    }
    expect(rows("notification_copy.published")[0]!.body).toContain(`version ${draft.version}`);
    expect(rows("notification_copy.published")[0]!.body).toContain(publishReason);
    expect(rows("notification_copy.withdrawn")[0]!.body).toContain(withdrawReason);
  });
});
