/**
 * @file impersonation-first-party.test.ts
 * @description Purpose: ACA-3114, the self-approval rule comes first. A support session pressing
 * an outside assistant's approval is refused with `permission_denied` whatever the Support
 * Service recorder does: healthy (the refusal is recorded) or failing (logged, refused anyway).
 * Boundary: the pure decision (`guardDecision`) and the middleware's refusal step
 * (`refuseFirstPartyOnly`) with a fake recorder; no Encore app, no database.
 * Runtime: vitest (encore test).
 * Governing contract: spec 046 (support access), ACA-2723 threat SA.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { ActingFor } from "../auth-data";
import {
  refuseFirstPartyOnly,
  type ImpersonatedRoute,
  type ImpersonationRecorder,
} from "../impersonation";
import {
  FINANCIAL_TAG,
  FIRST_PARTY_ONLY_REFUSAL,
  FIRST_PARTY_ONLY_TAG,
  guardDecision,
} from "../support-access";

const acting: ActingFor = {
  operatorUserID: "usr_op",
  grantID: "sag_x",
  grantScope: "academy",
  sessionID: "ims_x",
  special: false,
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
};

const route: ImpersonatedRoute = {
  service: "assistant",
  endpoint: "approveOutsideApproval",
  method: "POST",
  path: "/assistant/approvals/requests/oap_x/approve",
};

/** A recorder that keeps what it was asked to record; `fail` makes begin or end throw. */
function fakeRecorder(fail: "none" | "begin" | "end") {
  const calls: { begin: ImpersonatedRoute[]; end: { requestId: string; outcome: string }[] } = {
    begin: [],
    end: [],
  };
  const rec: ImpersonationRecorder = {
    begin: async (r) => {
      calls.begin.push(r);
      if (fail === "begin") throw new Error("support service down");
      return { requestId: "sar_1" };
    },
    end: async (r) => {
      calls.end.push(r);
      if (fail === "end") throw new Error("support service down");
      return undefined;
    },
  };
  return { rec, calls };
}

const DENIED = { code: "permission_denied", message: FIRST_PARTY_ONLY_REFUSAL };

describe("first-party-only endpoints in a support session (ACA-3114)", () => {
  it("the decision refuses them first, before the financial rule and the recording", () => {
    expect(
      guardDecision({ operator: false, actingFor: acting, tags: [FIRST_PARTY_ONLY_TAG] }),
    ).toEqual({ kind: "first_party_only" });
    expect(
      guardDecision({
        operator: false,
        actingFor: acting,
        tags: [FINANCIAL_TAG, FIRST_PARTY_ONLY_TAG],
      }),
    ).toEqual({ kind: "first_party_only" });
    // Outside a session the tag changes nothing: the person passes, an operator is not_found.
    expect(
      guardDecision({ operator: false, actingFor: null, tags: [FIRST_PARTY_ONLY_TAG] }),
    ).toEqual({ kind: "pass" });
    expect(
      guardDecision({ operator: true, actingFor: null, tags: [FIRST_PARTY_ONLY_TAG] }),
    ).toEqual({ kind: "not_found" });
  });

  it("recording healthy: refused with permission_denied, and the refusal is recorded", async () => {
    const { rec, calls } = fakeRecorder("none");
    await expect(refuseFirstPartyOnly(rec, route)).rejects.toMatchObject(DENIED);
    expect(calls.begin).toEqual([route]);
    expect(calls.end).toEqual([{ requestId: "sar_1", outcome: "refused:first_party_only" }]);
  });

  it("recording failing at the start: still permission_denied, never 'could not be recorded'", async () => {
    const { rec, calls } = fakeRecorder("begin");
    await expect(refuseFirstPartyOnly(rec, route)).rejects.toMatchObject(DENIED);
    expect(calls.begin).toHaveLength(1);
    expect(calls.end).toEqual([]);
  });

  it("recording failing at the end: still permission_denied", async () => {
    const { rec } = fakeRecorder("end");
    await expect(refuseFirstPartyOnly(rec, route)).rejects.toMatchObject(DENIED);
  });

  it("the four outside-approval endpoints carry the tag (list, read, approve, decline)", () => {
    const src = readFileSync(
      join(
        import.meta.dirname,
        "../../../academorix/assistant/src/modules/ai_consent/functions/approvals/outside-api.ts",
      ),
      "utf8",
    );
    expect(src.match(/tags: \["first-party-only"\]/g)).toHaveLength(4);
    expect(FIRST_PARTY_ONLY_TAG).toBe("first-party-only");
  });
});
