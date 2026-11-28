import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ApiError } from "@academorix/api";
import { EMPTY_TENANT_THEME, type TenantThemeInput } from "@academorix/theming";

import {
  CREST_MAX_BYTES,
  STARTS_IN,
  STUDIO_TABS,
  changedFields,
  crestAccept,
  crestProblem,
  saveFailure,
} from "./studio-model";

const SAVED: TenantThemeInput = {
  ...EMPTY_TENANT_THEME,
  logo: { light: "fil_light", dark: null },
  primary: "#173f5f",
  accent: "#3399cc",
  defaultMode: "light",
  allowUserMode: true,
};

describe("changedFields (the save bar's count)", () => {
  it("is empty for an untouched draft", () => {
    assert.deepEqual(changedFields(SAVED, { ...SAVED }), []);
  });

  it("counts each changed field once, the logo per slot, in a fixed order", () => {
    const draft: TenantThemeInput = {
      ...SAVED,
      allowUserMode: false,
      logo: { light: "fil_light", dark: "fil_dark" },
      defaultMode: "dark",
    };
    assert.deepEqual(changedFields(SAVED, draft), ["logo.dark", "defaultMode", "allowUserMode"]);
  });

  it("reads a colour by value, whatever its case or spaces", () => {
    assert.deepEqual(changedFields(SAVED, { ...SAVED, primary: " #173F5F " }), []);
    assert.deepEqual(changedFields(SAVED, { ...SAVED, primary: null }), ["primary"]);
  });

  it("goes back to nothing once the draft is put back (Discard)", () => {
    const edited = { ...SAVED, accent: "#ff0000" };
    assert.equal(changedFields(SAVED, edited).length, 1);
    assert.equal(changedFields(SAVED, { ...edited, accent: SAVED.accent }).length, 0);
  });
});

describe("saveFailure", () => {
  it("an aborted save asks for a reload", () => {
    assert.deepEqual(saveFailure(new ApiError("aborted", "changed")), { kind: "aborted" });
  });

  it("server findings go back to their controls, unknown ones are dropped", () => {
    const e = new ApiError("invalid_argument", "bad", [
      { field: "primary", message: "BRAND_TENANT_COLOR_INVALID" },
      { field: "token:link", message: "CONTRAST_UNRESOLVABLE" },
      { field: "nowhere", message: "BRAND_TENANT_COLOR_INVALID" },
      { field: "accent", message: "NOT_A_CODE" },
    ]);
    assert.deepEqual(saveFailure(e), {
      kind: "fields",
      findings: [
        { code: "BRAND_TENANT_COLOR_INVALID", subject: "primary" },
        { code: "CONTRAST_UNRESOLVABLE", subject: "token:link" },
      ],
    });
  });

  it("anything else keeps the server's words, or none", () => {
    assert.deepEqual(saveFailure(new ApiError("unavailable", "Try again soon")), {
      kind: "failed",
      message: "Try again soon",
    });
    assert.deepEqual(saveFailure(new Error("boom")), { kind: "failed", message: null });
    assert.deepEqual(saveFailure(new ApiError("invalid_argument", "bad", [])), {
      kind: "failed",
      message: "bad",
    });
  });
});

describe("crest drop zone limits", () => {
  const png = { name: "crest.png", type: "image/png", size: 40_000 };

  it("takes a PNG up to 2 MB", () => {
    assert.equal(CREST_MAX_BYTES, 2 * 1024 * 1024);
    assert.equal(crestProblem(png, false), null);
    assert.equal(crestProblem({ ...png, size: CREST_MAX_BYTES }, false), null);
  });

  it("refuses a file over 2 MB with the size reason", () => {
    assert.equal(crestProblem({ ...png, size: CREST_MAX_BYTES + 1 }, false), "size");
  });

  it("refuses a PDF, and an SVG unless SVG crests are on", () => {
    assert.equal(crestProblem({ name: "a.pdf", type: "application/pdf", size: 10 }, false), "type");
    const svg = { name: "crest.svg", type: "image/svg+xml", size: 3_000 };
    assert.equal(crestProblem(svg, false), "type");
    assert.equal(crestProblem(svg, true), null);
    assert.ok(crestAccept(true).includes("image/svg+xml"));
    assert.ok(!crestAccept(false).includes("image/svg+xml"));
  });

  it("refuses an empty file", () => {
    assert.equal(crestProblem({ ...png, size: 0 }, false), "empty");
  });
});

describe("tabs and starts-in", () => {
  it("has the board's three tabs and three starting themes", () => {
    assert.deepEqual(STUDIO_TABS, ["look", "preview", "address"]);
    assert.deepEqual(STARTS_IN, ["light", "dark", "system"]);
  });
});
