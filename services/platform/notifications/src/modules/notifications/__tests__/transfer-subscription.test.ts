import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import type { TransferChangedV1 } from "../../../../../../academorix/academy/people/src/infra/topics";
import { makeWorld, type World } from "../../../../../../academorix/money/commerce/src/__tests__/test-world";
import { onGuardianLinks } from "../listeners/subscriptions.listener";
import { onTransferChanged } from "../listeners/transfer-subscription.listener";

/* NL3 through the service: who gets the inbox row, once, and nothing about the child in it. */

let W: World;
let X: World;
beforeAll(async () => {
  W = await makeWorld("ntrf");
  X = await makeWorld("ntrx");
  await onGuardianLinks({
    version: 1,
    dedupeKey: "gl-transfers",
    tenantId: W.tenantId,
    athleteId: W.athleteId,
    userId: W.family.userID,
    kind: "linked",
    childCount: 1,
    occurredAt: new Date().toISOString(),
  });
});

const event = (status: string, transferId = newPublicId("transfer")): TransferChangedV1 => ({
  version: 1,
  dedupeKey: `transfer-changed:${transferId}:${status}`,
  tenantId: W.tenantId,
  scopePath: W.rootPath,
  transferId,
  status,
  athleteId: W.athleteId,
  athleteName: "Dana Haddad",
  fromTeamName: "U12 Red",
  toTeamName: "U12 Blue",
  fromBranchName: "Dubai Marina",
  toBranchName: "Dubai Marina",
  effectiveOn: "2026-12-01",
  requestedByName: "Coach Sami",
  requestedAt: new Date().toISOString(),
  occurredAt: new Date().toISOString(),
});

const transfersOf = async (who: World["family"], transferId: string) =>
  (
    await notifications.notifications({ category: "announcements" }, { authData: who })
  ).items.filter((n) => n.kind === "transfer_update" && n.data.transferId === transferId);

describe("notifications ← people transfers", () => {
  // Who the approvers are is iam's answer (grants covering the scope), pinned in
  // transfer-notices.test.ts; here: a request never reaches the family.
  it("a request never reaches the family", async () => {
    const m = event("requested");
    await onTransferChanged(m);
    expect(await transfersOf(W.family, m.transferId)).toHaveLength(0);
  });

  it("an approval reaches the guardian once, with the team name only", async () => {
    const m = event("approved");
    await onTransferChanged(m);
    await onTransferChanged(m);
    expect(await transfersOf(W.family, m.transferId)).toHaveLength(1);
    const [n] = await transfersOf(W.family, m.transferId);
    expect(n?.data).toMatchObject({ change: "approved", teamName: "U12 Blue" });
    const s = JSON.stringify(n);
    for (const leak of ["Dana", "Haddad", "U12 Red", "Sami"]) expect(s).not.toContain(leak);
    expect(await transfersOf(W.owner, m.transferId)).toHaveLength(0);
  });

  it("a rejection tells nobody, and another academy never hears an approval", async () => {
    const m = event("rejected");
    await onTransferChanged(m);
    expect(await transfersOf(W.owner, m.transferId)).toHaveLength(0);
    expect(await transfersOf(W.family, m.transferId)).toHaveLength(0);
    const r = event("approved");
    await onTransferChanged(r);
    expect(await transfersOf(X.family, r.transferId)).toHaveLength(0);
  });
});
