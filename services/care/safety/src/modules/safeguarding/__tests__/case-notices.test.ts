import { KIND_ONLY_EMAIL_KINDS, kindKeyOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  caseUpdateNotices,
  caseUpdateRecipients,
  type CaseReaders,
} from "../functions/case-notices.function";

/*
 * NL7, special category: a safeguarding case update tells only the people who may read the case
 * (DSL rota, assignee, readers a DSL added), never the person who made it, never a raiser who can't
 * read it back, and carries no child, no free text and no detail.
 */

const AT = "2026-11-11T10:00:00.000Z";
const ROTA = ["usr_dsl1", "usr_dsl2"];
const kase = (over: Partial<CaseReaders> = {}): CaseReaders => ({
  caseId: "sgc_1",
  version: 3,
  raisedBy: "usr_coach",
  assignedTo: null,
  readers: [],
  ...over,
});

describe("safeguarding case update notices", () => {
  it("reaches the rota, the assignee and added readers, never the person who updated it", () => {
    expect(
      caseUpdateRecipients(
        kase({ assignedTo: "usr_welfare", readers: ["usr_head", "usr_dsl2"] }),
        ROTA,
        "usr_dsl1",
      ).sort(),
    ).toEqual(["usr_dsl2", "usr_head", "usr_welfare"]);
  });

  it("never tells the raiser, unless the rota made them a reader in their own right", () => {
    expect(caseUpdateRecipients(kase(), ROTA, "usr_dsl1")).not.toContain("usr_coach");
    expect(caseUpdateRecipients(kase({ readers: ["usr_coach"] }), ROTA, "usr_dsl1")).toContain(
      "usr_coach",
    );
  });

  it("never tells owners or admins the rota didn't add (they aren't readers)", () => {
    const to = caseUpdateRecipients(kase(), ROTA, "usr_dsl1");
    expect(to).toEqual(["usr_dsl2"]);
    expect(to).not.toContain("usr_owner");
  });

  it("carries no child name, no free text, no diagnosis and no detail", () => {
    const out = caseUpdateNotices(
      kase({ assignedTo: "usr_welfare", readers: ["usr_head"] }),
      ROTA,
      "usr_dsl1",
      AT,
    );
    expect(out.length).toBe(3);
    for (const i of out) {
      expect(i).toMatchObject({
        category: "safeguarding",
        kind: "concern_update",
        title: "A case was updated",
        body: "Open the console to read the update.",
      });
      // No child: no athlete on the notice, an empty athlete id in the data.
      expect(i.athleteId ?? null).toBeNull();
      expect(i.data).toEqual({ concernId: "sgc_1", athleteId: "" });
      const s = JSON.stringify(i);
      for (const leak of ["usr_coach", "usr_dsl1", "SG-", "severity", "note", "injur", "bruis"])
        expect(s).not.toContain(leak);
      // Its email is the kind-only staff notice, never this title or body.
      expect(KIND_ONLY_EMAIL_KINDS).toContain(kindKeyOf(i) as never);
    }
  });

  it("one notice per update per reader: the version keys it", () => {
    const a = caseUpdateNotices(kase({ version: 3 }), ROTA, "usr_x", AT);
    const b = caseUpdateNotices(kase({ version: 4 }), ROTA, "usr_x", AT);
    expect(a.map((i) => i.dedupeKey)).toEqual(
      caseUpdateNotices(kase({ version: 3 }), ROTA, "usr_x", AT).map((i) => i.dedupeKey),
    );
    expect(a[0]!.dedupeKey).not.toBe(b[0]!.dedupeKey);
  });
});
