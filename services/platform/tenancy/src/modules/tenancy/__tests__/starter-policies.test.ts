import { withGlobal } from "@academorix/db";
import { beforeEach, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { approvedTemplate, etagOf } from "../actions/starter-policies.action";
import { getOrm } from "../../../database/orm";
import { SEED_TEMPLATES } from "../functions/policy-templates.function";

/*
 * The starter policy records (move 6): the draft, the two-person approval, and what academies are
 * served. Needs the Encore runtime (`encore test`). The table is global, so each test starts from
 * an empty one.
 */

async function clear(): Promise<void> {
  // An approved row is final (a trigger refuses its UPDATE and DELETE); the cleanup steps past it with
  // the transaction-local wipe setting the migration names. The test role cannot TRUNCATE the table.
  await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('academorix.starter_policy_wipe', 'on', true)");
    await em.execute("DELETE FROM starter_policy_versions");
  });
}

const NOTE = "Counsel's wording, first round.";
const BODY = "Terms of {academyName}. Fees in {currency}.\n{contactLine}";

beforeEach(clear);

describe("starter policy records", () => {
  it("starts empty: every kind serves the seed", async () => {
    const s = await tenancy.opsStarterPolicies();
    expect(s.kinds.map((k) => k.kind)).toEqual(["terms", "refund", "privacy"]);
    for (const k of s.kinds) {
      expect(k.draft).toBeNull();
      expect(k.active).toBeNull();
      expect(k.seed).toBe(SEED_TEMPLATES[k.kind]);
    }
    expect(await approvedTemplate("terms")).toBeNull();
  });

  it("saves a draft, edits the same one, and numbers the next version after an approval", async () => {
    const a = await tenancy.opsSaveStarterDraft({
      kind: "terms",
      body: BODY,
      changeNote: NOTE,
      operatorId: "usr_one",
    });
    expect(a.draft).toMatchObject({ version: 1, status: "draft", draftedBy: "usr_one" });
    const b = await tenancy.opsSaveStarterDraft({
      kind: "terms",
      body: `${BODY}\nEdited.`,
      changeNote: "Second edit of the same draft.",
      operatorId: "usr_two",
    });
    expect(b.draft.version).toBe(1);
    expect(b.draft.draftedBy).toBe("usr_two");
    // a draft alone serves nothing
    expect(await approvedTemplate("terms")).toBeNull();

    // Neither the operator who started the version (usr_one) nor the last editor (usr_two) may
    // record the approval; a third operator does, for the exact text they saw.
    await expect(
      tenancy.opsApproveStarterVersion({
        kind: "terms",
        version: 1,
        etag: b.draft.etag,
        counselName: "A. Counsel",
        counselReference: "matter 2026-114",
        operatorId: "usr_one",
      }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await tenancy.opsApproveStarterVersion({
      kind: "terms",
      version: 1,
      etag: b.draft.etag,
      counselName: "A. Counsel",
      counselReference: "matter 2026-114",
      operatorId: "usr_three",
    });
    const c = await tenancy.opsSaveStarterDraft({
      kind: "terms",
      body: BODY,
      changeNote: "A new round after counsel's note.",
      operatorId: "usr_one",
    });
    expect(c.draft.version).toBe(2);
  });

  it("serves the newest approved text and keeps the older versions", async () => {
    for (const [i, body] of [`one {academyName}`, `two {academyName}`].entries()) {
      await tenancy.opsSaveStarterDraft({
        kind: "refund",
        body,
        changeNote: `Round ${i + 1} of the refund text.`,
        operatorId: "usr_a",
      });
      await tenancy.opsApproveStarterVersion({
        kind: "refund",
        version: i + 1,
        etag: etagOf(body),
        counselName: "A. Counsel",
        counselReference: `ref ${i + 1}`,
        operatorId: "usr_b",
      });
    }
    expect(await approvedTemplate("refund")).toBe("two {academyName}");
    expect(await approvedTemplate("terms")).toBeNull();
    const k = (await tenancy.opsStarterPolicies()).kinds.find((x) => x.kind === "refund")!;
    expect(k.active?.version).toBe(2);
    expect(k.history.map((v) => v.version)).toEqual([2, 1]);
    expect(k.history[1]).toMatchObject({ approvedBy: "usr_b", counselReference: "ref 1" });
  });

  it("refuses the approval from the operator who last edited the draft", async () => {
    await tenancy.opsSaveStarterDraft({
      kind: "privacy",
      body: BODY,
      changeNote: NOTE,
      operatorId: "usr_a",
    });
    await expect(
      tenancy.opsApproveStarterVersion({
        kind: "privacy",
        version: 1,
        etag: etagOf(BODY),
        counselName: "A. Counsel",
        counselReference: "ref",
        operatorId: "usr_a",
      }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    expect(await approvedTemplate("privacy")).toBeNull();
  });

  it("refuses an approval of a text edited since the operator looked, even under the same number", async () => {
    await tenancy.opsSaveStarterDraft({
      kind: "refund",
      body: "Text X for {academyName}",
      changeNote: NOTE,
      operatorId: "usr_a",
    });
    const seen = etagOf("Text X for {academyName}");
    // Another operator edits the waiting draft: still version 1, a different text.
    const edited = await tenancy.opsSaveStarterDraft({
      kind: "refund",
      body: "Text Y for {academyName}",
      changeNote: "A different wording after review.",
      operatorId: "usr_b",
    });
    expect(edited.draft.version).toBe(1);
    expect(edited.draft.etag).not.toBe(seen);
    await expect(
      tenancy.opsApproveStarterVersion({
        kind: "refund",
        version: 1,
        etag: seen,
        counselName: "A. Counsel",
        counselReference: "ref",
        operatorId: "usr_c",
      }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    expect(await approvedTemplate("refund")).toBeNull();
    // With the etag of the text now waiting, the same operator can record it.
    await tenancy.opsApproveStarterVersion({
      kind: "refund",
      version: 1,
      etag: edited.draft.etag,
      counselName: "A. Counsel",
      counselReference: "ref",
      operatorId: "usr_c",
    });
    expect(await approvedTemplate("refund")).toBe("Text Y for {academyName}");
  });

  it("the author cannot approve after another operator edited a character", async () => {
    await tenancy.opsSaveStarterDraft({
      kind: "privacy",
      body: BODY,
      changeNote: NOTE,
      operatorId: "usr_a",
    });
    const edited = await tenancy.opsSaveStarterDraft({
      kind: "privacy",
      body: `${BODY}.`,
      changeNote: "One character, to dodge the rule.",
      operatorId: "usr_b",
    });
    await expect(
      tenancy.opsApproveStarterVersion({
        kind: "privacy",
        version: 1,
        etag: edited.draft.etag,
        counselName: "A. Counsel",
        counselReference: "ref",
        operatorId: "usr_a",
      }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("refuses an approval of a version that is not the waiting draft", async () => {
    await expect(
      tenancy.opsApproveStarterVersion({
        kind: "terms",
        version: 7,
        etag: etagOf(BODY),
        counselName: "A. Counsel",
        counselReference: "ref",
        operatorId: "usr_b",
      }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("refuses a text with a word it cannot fill, and an unknown kind", async () => {
    await expect(
      tenancy.opsSaveStarterDraft({
        kind: "terms",
        body: "Hello {childName}",
        changeNote: NOTE,
        operatorId: "usr_a",
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    // Braces that are not exactly one of the words would reach an academy as typed.
    for (const stray of ["{academy_name}", "{{academyName}}", "{academy name}"])
      await expect(
        tenancy.opsSaveStarterDraft({
          kind: "terms",
          body: `Hello ${stray}`,
          changeNote: NOTE,
          operatorId: "usr_a",
        }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      tenancy.opsSaveStarterDraft({
        kind: "cookies",
        body: BODY,
        changeNote: NOTE,
        operatorId: "usr_a",
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("discards a draft and never an approved version", async () => {
    await tenancy.opsSaveStarterDraft({
      kind: "terms",
      body: BODY,
      changeNote: NOTE,
      operatorId: "usr_a",
    });
    expect((await tenancy.opsDiscardStarterDraft({ kind: "terms" })).discarded).toBe(true);
    expect((await tenancy.opsDiscardStarterDraft({ kind: "terms" })).discarded).toBe(false);
    await tenancy.opsSaveStarterDraft({
      kind: "terms",
      body: BODY,
      changeNote: NOTE,
      operatorId: "usr_a",
    });
    await tenancy.opsApproveStarterVersion({
      kind: "terms",
      version: 1,
      etag: etagOf(BODY),
      counselName: "A. Counsel",
      counselReference: "ref",
      operatorId: "usr_b",
    });
    expect((await tenancy.opsDiscardStarterDraft({ kind: "terms" })).discarded).toBe(false);
    expect(await approvedTemplate("terms")).toBe(BODY);
  });

  it("an approved version is final: the database refuses to edit or delete it", async () => {
    await tenancy.opsSaveStarterDraft({
      kind: "terms",
      body: BODY,
      changeNote: NOTE,
      operatorId: "usr_a",
    });
    const d = (await tenancy.opsStarterPolicies()).kinds.find((k) => k.kind === "terms")!.draft!;
    await tenancy.opsApproveStarterVersion({
      kind: "terms",
      version: 1,
      etag: d.etag,
      counselName: "A. Counsel",
      counselReference: "ref",
      operatorId: "usr_b",
    });
    const orm = await getOrm();
    await expect(
      withGlobal(orm, (em) =>
        em.execute("UPDATE starter_policy_versions SET body = 'changed' WHERE kind = 'terms'"),
      ),
    ).rejects.toThrow(/final/);
    await expect(
      withGlobal(orm, (em) =>
        em.execute("DELETE FROM starter_policy_versions WHERE kind = 'terms'"),
      ),
    ).rejects.toThrow(/final/);
    expect(await approvedTemplate("terms")).toBe(BODY);
  });
});
