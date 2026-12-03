import { withGlobal } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { SESSION_LOG_HEADER } from "#lib/support-sessions";
import { idem } from "#lib/testing";
import { ImpersonationSessionRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import {
  operatorWithCapabilities,
  supportWorld,
  type SupportWorld,
} from "../contracts/testing/test-world";

/*
 * Support sessions from Ops (ACA-2638, board OpsSupport). Runs where support.opsSessions is on
 * (development and test defaults; OFF in production). Written for ci-box; box 1 runs no Encore
 * suites.
 */

const opts = (a: AuthData) => ({ authData: a });
const fresh = (a: AuthData): AuthData => ({ ...a, secondFactorAt: new Date().toISOString() });
const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return `${err.code}/${errorCodeOf(err.details) ?? "-"}`;
  }
};

describe("support sessions from Ops (ACA-2638)", () => {
  let W: SupportWorld;
  let other: AuthData;

  beforeAll(async () => {
    [W, other] = await Promise.all([
      supportWorld("sops"),
      operatorWithCapabilities(["support"], { name: "Olga Other" }),
    ]);
  });

  async function academyGrant(hours = 4) {
    return support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours, reason: "Invoice shows the wrong branch" },
      { authData: W.owner },
    );
  }

  it("starts a session for the picked length under an open grant, with the reason", async () => {
    const g = await academyGrant(4);
    const before = Date.now();
    const s = await support.startOperatorSession(
      { idempotencyKey: idem(), grantId: g.id, minutes: 60, reason: "Owner asked about invoices" },
      opts(fresh(W.operator)),
    );
    expect(s.sessionId).toMatch(/^ims_/);
    expect(s).toMatchObject({ grantId: g.id, tenantId: W.tenantId });
    const ends = Date.parse(s.expiresAt);
    expect(ends - before).toBeGreaterThanOrEqual(60 * 60_000 - 1000);
    expect(ends).toBeLessThan(Date.parse(g.expiresAt));
    const list = await support.operatorSessions(opts(W.operator));
    const row = list.sessions.find((x) => x.id === s.sessionId);
    expect(row).toMatchObject({
      state: "active",
      startedFrom: "ops",
      reason: "Owner asked about invoices",
      mine: true,
      pages: 0,
    });
    expect(list.canStart).toBe(true);
  });

  it("never runs past the grant", async () => {
    const g = await academyGrant(1);
    const s = await support.startOperatorSession(
      { idempotencyKey: idem(), grantId: g.id, minutes: 240, reason: "Four hours asked for" },
      opts(fresh(W.operator)),
    );
    expect(s.expiresAt).toBe(g.expiresAt);
  });

  it("refuses a length other than 30 minutes, 1 hour or 4 hours, and a short reason", async () => {
    const g = await academyGrant(4);
    expect(
      await code(
        support.startOperatorSession(
          { idempotencyKey: idem(), grantId: g.id, minutes: 45, reason: "Forty-five minutes" },
          opts(fresh(W.operator)),
        ),
      ),
    ).toBe("invalid_argument/support_session_minutes_invalid");
    expect(
      await code(
        support.startOperatorSession(
          { idempotencyKey: idem(), grantId: g.id, minutes: 30, reason: "short" },
          opts(fresh(W.operator)),
        ),
      ),
    ).toMatch(/^invalid_argument\//);
  });

  it("needs a fresh second factor", async () => {
    const g = await academyGrant(4);
    const stale = { ...W.operator, secondFactorAt: new Date(Date.now() - 3_600_000).toISOString() };
    expect(
      await code(
        support.startOperatorSession(
          { idempotencyKey: idem(), grantId: g.id, minutes: 30, reason: "Step-up is required" },
          opts(stale),
        ),
      ),
    ).toMatch(/operator_step_up_required/);
  });

  it("continues only the operator's own open session", async () => {
    const g = await academyGrant(4);
    const s = await support.startOperatorSession(
      { idempotencyKey: idem(), grantId: g.id, minutes: 30, reason: "Continue in the console" },
      opts(fresh(W.operator)),
    );
    const mine = await support.resumeSupportSession({ id: s.sessionId }, opts(fresh(W.operator)));
    expect(mine.sessionId).toBe(s.sessionId);
    expect(mine.token.length).toBeGreaterThan(10);
    expect(await code(support.resumeSupportSession({ id: s.sessionId }, opts(fresh(other))))).toBe(
      "not_found/support_session_not_found",
    );
    await support.exitSession({ id: s.sessionId }, opts(W.operator));
    expect(
      await code(support.resumeSupportSession({ id: s.sessionId }, opts(fresh(W.operator)))),
    ).toBe("failed_precondition/support_session_has_ended");
  });

  it("the preview answers the session and its pages; others' sessions are not mine", async () => {
    const g = await academyGrant(4);
    const s = await support.startOperatorSession(
      { idempotencyKey: idem(), grantId: g.id, minutes: 30, reason: "Preview of the session" },
      opts(fresh(W.operator)),
    );
    const d = await support.operatorSession({ id: s.sessionId }, opts(other));
    expect(d.session).toMatchObject({ id: s.sessionId, mine: false, state: "active" });
    expect(d.pages).toEqual([]);
    expect(await code(support.operatorSession({ id: "ims_missing" }, opts(other)))).toBe(
      "not_found/support_session_not_found",
    );
  });

  it("a session ending by its own time ends only itself", async () => {
    const g = await academyGrant(4);
    const longer = await support.enterGrant(
      { id: g.id, idempotencyKey: idem() },
      opts(fresh(other)),
    );
    const short = await support.startOperatorSession(
      { idempotencyKey: idem(), grantId: g.id, minutes: 30, reason: "Short session to expire" },
      opts(fresh(W.operator)),
    );
    await withGlobal(await getOrm(), (em) =>
      em.nativeUpdate(
        ImpersonationSessionRow,
        { id: short.sessionId as never },
        { expiresAt: new Date(Date.now() - 1000) },
      ),
    );
    expect((await support.impersonationContext({ impersonationId: short.sessionId })).active).toBe(
      false,
    );
    expect((await support.impersonationContext({ impersonationId: longer.sessionId })).active).toBe(
      true,
    );
    const list = await support.operatorSessions(opts(W.operator));
    expect(list.sessions.find((x) => x.id === short.sessionId)?.state).toBe("expired");
  });

  it("exports the log as CSV and refuses an operator without support", async () => {
    const out = await support.exportOperatorSessions(opts(fresh(W.operator)));
    expect(out.csv.split("\r\n")[0]).toBe(SESSION_LOG_HEADER.join(","));
    expect(out.count).toBeGreaterThan(0);
    expect(out.fileName).toMatch(/^support-sessions-\d{4}-\d{2}-\d{2}\.csv$/);
    const websiteOnly = await operatorWithCapabilities(["website"], { name: "Wendy Web" });
    expect(await code(support.exportOperatorSessions(opts(websiteOnly)))).toBe(
      "not_found/support_not_found",
    );
  });
});
