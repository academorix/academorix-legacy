import { kindChannels } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { transferAudience, transferNoticeIntents } from "../functions/transfer-notices.function";

/* NL3: a transfer request reaches its approvers, an approved move the family; the team name only. */

const m = (status: string) => ({
  transferId: "trf_1",
  status,
  athleteId: "ath_1",
  toTeamName: "U12 Blue",
  occurredAt: "2026-11-11T10:00:00.000Z",
});
const who = { approverUserIds: ["usr_hc", "usr_hc"], guardianUserIds: ["usr_mum", "usr_dad"] };

describe("transfer notices", () => {
  it("a request goes to the approvers once each, with no child tied to it", () => {
    const out = transferNoticeIntents(m("requested"), who);
    expect(out.map((i) => i.recipientUserId)).toEqual(["usr_hc"]);
    expect(out[0]).toMatchObject({
      category: "announcements",
      kind: "transfer_update",
      athleteId: null,
      data: { transferId: "trf_1", change: "requested", teamName: "U12 Blue" },
    });
    expect(kindChannels(out[0]!)).toEqual(["in_app", "push"]);
  });

  it("an approval goes to the guardians, never the approvers", () => {
    const out = transferNoticeIntents(m("approved"), who);
    expect(out.map((i) => i.recipientUserId).sort()).toEqual(["usr_dad", "usr_mum"]);
    for (const i of out)
      expect(i).toMatchObject({ athleteId: "ath_1", data: { change: "approved" } });
  });

  it("the requester is never sent their own request, and hears the decision (NL3)", () => {
    const withRequester = (status: string) => ({ ...m(status), requestedByUserId: "usr_hc" });
    expect(transferNoticeIntents(withRequester("requested"), who)).toEqual([]);
    const approved = transferNoticeIntents(withRequester("approved"), who);
    expect(approved.map((i) => i.recipientUserId).sort()).toEqual(["usr_dad", "usr_hc", "usr_mum"]);
    const declined = transferNoticeIntents(withRequester("rejected"), who);
    expect(declined.map((i) => i.recipientUserId)).toEqual(["usr_hc"]);
    expect(declined[0]).toMatchObject({ data: { transferId: "trf_1", change: "declined" } });
    expect(JSON.stringify(declined)).not.toMatch(/usr_mum|usr_dad/);
  });

  it("without a requester id, rejected, cancelled and completed tell nobody", () => {
    for (const s of ["rejected", "cancelled", "completed"]) {
      expect(transferNoticeIntents(m(s), who)).toEqual([]);
      expect(transferAudience(s)).toBeNull();
    }
  });

  it("carries the team name and ids only: no child, branch, requester or date", () => {
    const full = {
      ...m("approved"),
      athleteName: "Dana Haddad",
      fromTeamName: "U12 Red",
      fromBranchName: "North",
      requestedByName: "Coach Sami",
    };
    const s = JSON.stringify(transferNoticeIntents(full, who));
    for (const leak of ["Dana", "Haddad", "U12 Red", "North", "Sami"])
      expect(s).not.toContain(leak);
    for (const i of transferNoticeIntents(full, who)) expect(i.body.length).toBeLessThanOrEqual(90);
  });

  it("a redelivered event keeps the same keys", () => {
    expect(transferNoticeIntents(m("requested"), who).map((i) => i.dedupeKey)).toEqual(
      transferNoticeIntents(m("requested"), who).map((i) => i.dedupeKey),
    );
  });
});
