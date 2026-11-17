import { describe, expect, it, vi } from "vitest";

import type { TenantThemeInputWire } from "../theming";
import type { RouteContext } from "./routes";
import { MARKETING_ROUTES as GENERATED_MARKETING_ROUTES } from "./routes-marketing";
import { MARKETING_CUSTOM_ROUTES } from "./routes-marketing-custom";

// The site preview and theme draft routes moved, unchanged, to the hand-written table beside the
// generated one (2c84f0997); routes.ts spreads both, so the test reads both.
const MARKETING_ROUTES = { ...GENERATED_MARKETING_ROUTES, ...MARKETING_CUSTOM_ROUTES };

/*
 * The Website editor's calls (sites-builder §3, §7.2, §10): "Shown on the website" references,
 * the staged brand and the preview token. Each is a method called in place on its service client
 * (same auth, tenant hint and error mapping), sends the idempotency key in the field the
 * generated client turns into the header, and never puts a tenant or scope in the request.
 */

function ctx<S extends "marketing" | "tenancy">(service: S, method: string, body: unknown) {
  const call = vi.fn(async (_params?: unknown) => body);
  const c = { enc: { [service]: { [method]: call } } } as unknown as RouteContext;
  return { c, call };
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

describe("Website editor routes", () => {
  it("siteReferences: the kind and nothing else", async () => {
    const { c, call } = ctx("marketing", "siteReferences", { ids: ["tea_abc123456"] });
    const r = await MARKETING_ROUTES.siteReferences!.impl(c)("team");
    expect(r).toEqual({ ids: ["tea_abc123456"] });
    expect(call).toHaveBeenCalledWith({ kind: "team" });
  });

  it("themeDraft: the caller's own academy (no tenant in the request)", async () => {
    const { c, call } = ctx("tenancy", "themeDraft", view);
    expect(await MARKETING_ROUTES.themeDraft!.impl(c)()).toEqual(view);
    expect(call).toHaveBeenCalledWith();
  });

  it("stageThemeDraft: theme, base version and the key", async () => {
    const { c, call } = ctx("tenancy", "stageThemeDraft", view);
    await MARKETING_ROUTES.stageThemeDraft!.impl(c)({
      idempotencyKey: "key-1",
      theme,
      baseVersion: 3,
    });
    expect(call).toHaveBeenCalledWith({ idempotencyKey: "key-1", theme, baseVersion: 3 });
  });

  it("discardThemeDraft: the key and nothing else", async () => {
    const { c, call } = ctx("tenancy", "discardThemeDraft", { ...view, draft: null });
    const r = await MARKETING_ROUTES.discardThemeDraft!.impl(c)({ idempotencyKey: "key-2" });
    expect(r.draft).toBeNull();
    expect(call).toHaveBeenCalledWith({ idempotencyKey: "key-2" });
  });

  it("mintSitePreview: a renewal presents the current token; a first mint sends none", async () => {
    const { c, call } = ctx("marketing", "mintSitePreview", { token: "t", expiresAt: "x" });
    await MARKETING_ROUTES.mintSitePreview!.impl(c)();
    expect(call).toHaveBeenLastCalledWith({ current: undefined });
    await MARKETING_ROUTES.mintSitePreview!.impl(c)("tok_1");
    expect(call).toHaveBeenLastCalledWith({ current: "tok_1" });
  });

  it("mintSitePreviewView trades the token; endSitePreview sends nothing", async () => {
    const v = ctx("marketing", "mintPreviewView", { handle: "h" });
    await MARKETING_ROUTES.mintSitePreviewView!.impl(v.c)("tok_1");
    expect(v.call).toHaveBeenCalledWith({ token: "tok_1" });
    const e = ctx("marketing", "endSitePreview", undefined);
    await MARKETING_ROUTES.endSitePreview!.impl(e.c)();
    expect(e.call).toHaveBeenCalledWith();
  });

  it("names the endpoints the coverage report lists", () => {
    expect(MARKETING_ROUTES.siteReferences!.endpoint).toBe("GET /marketing/site/references");
    expect(MARKETING_ROUTES.themeDraft!.service).toBe("tenancy");
    expect(MARKETING_ROUTES.stageThemeDraft!.endpoint).toBe("PATCH /tenancy/theme/draft");
    expect(MARKETING_ROUTES.discardThemeDraft!.endpoint).toBe("DELETE /tenancy/theme/draft");
  });
});
