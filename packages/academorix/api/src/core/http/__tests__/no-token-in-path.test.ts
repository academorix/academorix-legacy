import { describe, expect, it, vi } from "vitest";

import type { BaseClient } from "../../generated/encore/base";
import { commerce } from "../../generated/encore/commerce";
import { competition } from "../../generated/encore/competition";
import { development } from "../../generated/encore/development";
import { identity } from "../../generated/encore/identity";
import { notifications } from "../../generated/encore/notifications";
import { people } from "../../generated/encore/people";
import { HTTP_ROUTES, type RouteContext } from "../routes";
import { FAMILY_INVITE_ROUTES } from "../routes-family-invites";
import { MATCH_ROUTES } from "../routes-match";
import { OPS_ROUTES } from "../routes-ops";

/*
 * ACA-2952 u5 (CTO 1 Dec 2026): a token never rides an API path or query, where request logs,
 * traces and proxies keep it. Each moved call is driven through the generated Encore client with a
 * fake transport that records what would go on the wire: the token must be in the body only.
 */

const TOKEN = "ExponentPushToken[fake-no-token-in-path-01]";

/** A transport that records each call's method, path (with any query) and body. */
function transport() {
  const calls: { method: string; path: string; body: string | undefined }[] = [];
  const base = {
    callTypedAPI: vi.fn(async (method: string, path: string, body?: string) => {
      calls.push({ method, path, body });
      return new Response(JSON.stringify({ devices: 0 }), {
        headers: { "content-type": "application/json" },
      });
    }),
  } as unknown as BaseClient;
  return { base, calls };
}

/** The token is never in the path or query, and is in the body. */
function expectBodyOnly(call: { path: string; body: string | undefined }, token: string) {
  expect(call.path).not.toContain(token);
  expect(call.path).not.toContain(encodeURIComponent(token));
  expect(call.body ?? "").toContain(JSON.stringify(token));
}

describe("G5: revoking a push device", () => {
  it("the generated client POSTs the push token in the body, never the path", async () => {
    const { base, calls } = transport();
    await new notifications.ServiceClient(base).unregisterPushDevice({ token: TOKEN });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/notifications/push-devices/revoke");
    expectBodyOnly(calls[0]!, TOKEN);
  });

  it("the app's and console's contract call reaches the body form", async () => {
    const { base, calls } = transport();
    const c = {
      enc: { notifications: new notifications.ServiceClient(base) },
    } as unknown as RouteContext;
    expect(OPS_ROUTES.unregisterPushDevice!.endpoint).toBe(
      "POST /notifications/push-devices/revoke",
    );
    await OPS_ROUTES.unregisterPushDevice!.impl(c)({ token: TOKEN });
    expect(calls.map((x) => x.method)).toEqual(["POST"]);
    expectBodyOnly(calls[0]!, TOKEN);
  });
});

describe("R1: the family invite preview", () => {
  const INVITE = "ten_0000000000000000000001.fake-invite-secret-0001";

  it("the generated client POSTs the invite token in the body, never the path", async () => {
    const { base, calls } = transport();
    await new people.ServiceClient(base).previewFamilyInvite({ token: INVITE });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/people/invites/preview");
    expectBodyOnly(calls[0]!, INVITE);
  });

  it("the join screen's contract call (useFamilyInvitePreview) reaches the body form", async () => {
    const { base, calls } = transport();
    const c = { enc: { people: new people.ServiceClient(base) } } as unknown as RouteContext;
    expect(FAMILY_INVITE_ROUTES.previewFamilyInvite!.endpoint).toBe("POST /people/invites/preview");
    await FAMILY_INVITE_ROUTES.previewFamilyInvite!.impl(c)(INVITE);
    expect(calls.map((x) => x.method)).toEqual(["POST"]);
    expectBodyOnly(calls[0]!, INVITE);
  });
});

describe("u5: the live score link", () => {
  const LIVE = "fake-live-score-token-0000000000000000000001";

  it("the generated client POSTs the live score token in the body, never the path", async () => {
    const { base, calls } = transport();
    await new competition.ServiceClient(base).publicScoreboardLink({ token: LIVE });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/public/scoreboard");
    expectBodyOnly(calls[0]!, LIVE);
  });

  it("the contract call reaches the body form", async () => {
    const { base, calls } = transport();
    const c = {
      enc: { competition: new competition.ServiceClient(base) },
    } as unknown as RouteContext;
    expect(MATCH_ROUTES.publicScoreboard!.endpoint).toBe("POST /public/scoreboard");
    await MATCH_ROUTES.publicScoreboard!.impl(c)(LIVE);
    expect(calls.map((x) => x.method)).toEqual(["POST"]);
    expectBodyOnly(calls[0]!, LIVE);
  });
});

describe("u5: the pay link", () => {
  const PAY = "fake-pay-link-token-000000000000000000000001";

  it("the generated client POSTs the pay token in the body for the read and the intent", async () => {
    const { base, calls } = transport();
    const client = new commerce.ServiceClient(base);
    await client.payLinkView({ token: PAY });
    await client.payLinkIntent({ token: PAY, idempotencyKey: "k1" });
    expect(calls.map((x) => [x.method, x.path])).toEqual([
      ["POST", "/commerce/pay-links/view"],
      ["POST", "/commerce/pay-links/intent"],
    ]);
    for (const call of calls) expectBodyOnly(call, PAY);
  });
});

describe("u5: the authority (Oversight) invitation lookup", () => {
  const INVITATION = "fake-authority-invitation-token-00000000001";

  it("the generated client POSTs the invitation token in the body, never the path", async () => {
    const { base, calls } = transport();
    await new identity.ServiceClient(base).authorityInvitation({ token: INVITATION });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/public/authority/invitations/lookup");
    expectBodyOnly(calls[0]!, INVITATION);
  });
});

describe("trace leak f2: the share links", () => {
  const SHARE = "fake-share-token-0000000000000000000000000001";

  it("the generated client POSTs the share token in the body for the revoke and the public view", async () => {
    const { base, calls } = transport();
    const client = new development.ServiceClient(base);
    await client.revokeShareLinkByBody({ token: SHARE, idempotencyKey: "k1" });
    await client.publicShareView({ token: SHARE });
    expect(calls.map((x) => [x.method, x.path])).toEqual([
      ["POST", "/development/shares/revoke"],
      ["POST", "/public/shares/view"],
    ]);
    for (const call of calls) expectBodyOnly(call, SHARE);
  });

  it("the contract calls (console, app, website) reach the body forms", async () => {
    const { base, calls } = transport();
    const c = {
      enc: { development: new development.ServiceClient(base) },
    } as unknown as RouteContext;
    expect(HTTP_ROUTES.revokeShareLink!.endpoint).toBe("POST /development/shares/revoke");
    expect(HTTP_ROUTES.publicShare!.endpoint).toBe("POST /public/shares/view");
    await HTTP_ROUTES.revokeShareLink!.impl(c)({ token: SHARE, idempotencyKey: "k2" });
    await HTTP_ROUTES.publicShare!.impl(c)(SHARE);
    expect(calls.map((x) => x.method)).toEqual(["POST", "POST"]);
    for (const call of calls) expectBodyOnly(call, SHARE);
  });
});

describe("trace leak f2: revoking a notification short link", () => {
  const CODE = "AbCdEfGhIjKlMnOpQrStUv";

  it("the generated client POSTs the code in the body, never the path", async () => {
    const { base, calls } = transport();
    await new notifications.ServiceClient(base).revokeShortLinkByBody({
      code: CODE,
      idempotencyKey: "k1",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.path).toBe("/notifications/short-links/revoke");
    expectBodyOnly(calls[0]!, CODE);
  });
});
