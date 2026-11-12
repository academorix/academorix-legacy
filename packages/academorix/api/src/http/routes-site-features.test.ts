import { describe, expect, it, vi } from "vitest";

import type { TenantThemeInputWire } from "../theming";
import type { RouteContext } from "./routes";
import { MARKETING_ROUTES } from "./routes-marketing";

/*
 * The Website editor's newer calls (sites-builder §3, §7.2), made by path until the generated
 * client knows them: "Shown on the website" references and the staged brand. Each goes through
 * the one base client (same auth, tenant hint and error mapping), sends the idempotency key as
 * the header the endpoint declares, and never puts a tenant or scope in the request.
 */

const answer = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

function ctx(body: unknown) {
  const callTypedAPI = vi.fn(async () => answer(body));
  const c = {
    enc: { marketing: { baseClient: { callTypedAPI } } },
    now: () => 0,
    tenancyChanged: () => undefined,
  } as unknown as RouteContext;
  return { c, callTypedAPI };
}

const theme: TenantThemeInputWire = {
  logo: { light: "fil_logo123456", dark: null },
  favicon: null,
  primary: "#0e7c66",
  accent: null,
  radius: "md",
  fontId: null,
  defaultMode: "system",
  allowUserMode: true,
};
const view = { draft: theme, baseVersion: 3, canEdit: true, stale: false };

describe("Website editor routes (by path)", () => {
  it("siteReferences: the kind travels as a query, nothing else", async () => {
    const { c, callTypedAPI } = ctx({ ids: ["tea_abc123456"] });
    const r = await MARKETING_ROUTES.siteReferences!.impl(c)("team");
    expect(r).toEqual({ ids: ["tea_abc123456"] });
    expect(callTypedAPI).toHaveBeenCalledWith("GET", "/marketing/site/references", undefined, {
      query: { kind: "team" },
    });
  });

  it("themeDraft: a plain GET of the caller's own academy (no tenant in the request)", async () => {
    const { c, callTypedAPI } = ctx(view);
    expect(await MARKETING_ROUTES.themeDraft!.impl(c)()).toEqual(view);
    expect(callTypedAPI).toHaveBeenCalledWith("GET", "/tenancy/theme/draft");
  });

  it("stageThemeDraft: theme and base version in the body, the key as the header", async () => {
    const { c, callTypedAPI } = ctx(view);
    await MARKETING_ROUTES.stageThemeDraft!.impl(c)({
      idempotencyKey: "key-1",
      theme,
      baseVersion: 3,
    });
    const [method, path, body, params] = callTypedAPI.mock.calls[0] as unknown as [
      string,
      string,
      string,
      { headers: Record<string, string> },
    ];
    expect([method, path]).toEqual(["PATCH", "/tenancy/theme/draft"]);
    expect(JSON.parse(body)).toEqual({ theme, baseVersion: 3 });
    expect(params).toEqual({ headers: { "idempotency-key": "key-1" } });
  });

  it("discardThemeDraft: DELETE with the key header and no body", async () => {
    const { c, callTypedAPI } = ctx({ ...view, draft: null });
    const r = await MARKETING_ROUTES.discardThemeDraft!.impl(c)({ idempotencyKey: "key-2" });
    expect(r.draft).toBeNull();
    expect(callTypedAPI).toHaveBeenCalledWith("DELETE", "/tenancy/theme/draft", undefined, {
      headers: { "idempotency-key": "key-2" },
    });
  });

  it("names the endpoints the coverage report lists", () => {
    expect(MARKETING_ROUTES.siteReferences!.endpoint).toBe("GET /marketing/site/references");
    expect(MARKETING_ROUTES.themeDraft!.service).toBe("tenancy");
    expect(MARKETING_ROUTES.stageThemeDraft!.endpoint).toBe("PATCH /tenancy/theme/draft");
    expect(MARKETING_ROUTES.discardThemeDraft!.endpoint).toBe("DELETE /tenancy/theme/draft");
  });
});
