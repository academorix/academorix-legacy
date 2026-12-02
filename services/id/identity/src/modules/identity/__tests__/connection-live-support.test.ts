/**
 * `identity.connectionLive` for a socket opened under support access (ACA-2769 g2), through the
 * real Support Service: once the grant is revoked or expires the next check answers "revoked"
 * (`support_ended`; the sync socket closes `signed_out`), even while this instance's 3 s context
 * cache still says active (as on an instance that did not end the session); the operator's next
 * HTTP request is refused; the member's own connection stays live. The guard's timing (≤ 60 s, no
 * outage grace) is connection-live-support-rule.test.ts.
 */

import { withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { idem } from "../../../../../../platform/service-kit/testing";
import { SupportGrantRow } from "../../../../../../platform/support/src/database/entities/entities";
import { getOrm as getSupportOrm } from "../../../../../../platform/support/src/database/orm";
import {
  supportWorld,
  type SupportWorld,
} from "../../../../../../platform/support/src/contracts/testing/test-world";
import { resolveAuth } from "../services/auth.service";
import {
  connectionLiveFor,
  connectionLiveGate,
  readSocketRevocationFlag,
} from "../actions/connection-live";
import { forgetSupportCaches, impersonationContextCached } from "../actions/impersonation.action";

beforeAll(() => {
  connectionLiveGate.flag = async () => true;
});
afterAll(() => {
  connectionLiveGate.flag = readSocketRevocationFlag;
});

describe("identity.connectionLive under support access", () => {
  let W: SupportWorld;

  beforeAll(async () => {
    W = await supportWorld("clsg");
  });

  /** A fresh academy grant, entered by the operator: the session token and its AuthData. */
  async function operatorSocket() {
    const g = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 4, reason: "Sync socket support test" },
      { authData: W.owner },
    );
    const r = await support.enterGrant(
      { id: g.id, idempotencyKey: idem() },
      { authData: W.operator },
    );
    forgetSupportCaches();
    const inside: AuthData = await resolveAuth({ authorization: `Bearer ${r.token}` });
    expect(inside.actingFor?.sessionID).toBe(r.sessionId);
    return { grantId: g.id, token: r.token, sessionId: r.sessionId, inside, openedAt: Date.now() };
  }

  it("revoke: the operator's socket is refused support_ended, HTTP is refused, the member's stays live", async () => {
    const o = await operatorSocket();
    expect(await connectionLiveFor(o.inside, { openedAt: o.openedAt })).toEqual({
      verdict: "live",
      reason: null,
      checked: true,
    });
    await support.revokeGrant({ id: o.grantId, idempotencyKey: idem() }, { authData: W.owner });
    expect(await connectionLiveFor(o.inside, { openedAt: o.openedAt })).toEqual({
      verdict: "revoked",
      reason: "support_ended",
      checked: true,
    });
    // The operator's next HTTP write never gets past the authHandler.
    await expect(resolveAuth({ authorization: `Bearer ${o.token}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    // The member's own connection is untouched.
    expect(await connectionLiveFor(W.owner, { openedAt: o.openedAt })).toMatchObject({
      verdict: "live",
    });
  });

  it("expiry seen by support, while this instance's cache still says active: refused", async () => {
    const o = await operatorSocket();
    // Prime the 3 s cache, as the authHandler did on an instance that will not end the session.
    expect((await impersonationContextCached(o.sessionId)).active).toBe(true);
    const past = new Date(Date.now() - 60_000);
    await withTenant(await getSupportOrm(), W.owner, (em) =>
      em.nativeUpdate(SupportGrantRow, { id: o.grantId as never }, { expiresAt: past }),
    );
    // The cached read still trusts the grant …
    expect((await impersonationContextCached(o.sessionId)).active).toBe(true);
    // … the socket's check does not.
    expect(await connectionLiveFor(o.inside, { openedAt: o.openedAt })).toEqual({
      verdict: "revoked",
      reason: "support_ended",
      checked: true,
    });
    await expect(resolveAuth({ authorization: `Bearer ${o.token}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect(await connectionLiveFor(W.owner, { openedAt: o.openedAt })).toMatchObject({
      verdict: "live",
    });
  });

  it("a support service that cannot answer fails closed", async () => {
    const o = await operatorSocket();
    const read = connectionLiveGate.support;
    connectionLiveGate.support = async () => {
      throw new Error("support down");
    };
    try {
      expect(await connectionLiveFor(o.inside, { openedAt: o.openedAt })).toMatchObject({
        verdict: "revoked",
        reason: "support_ended",
      });
      // Not support access: never asked.
      expect(await connectionLiveFor(W.owner, { openedAt: o.openedAt })).toMatchObject({
        verdict: "live",
      });
    } finally {
      connectionLiveGate.support = read;
    }
  });
});
