import { describe, expect, it } from "vitest";

import {
  APP_REQUEST_LIMITS,
  APP_REQUEST_RETENTION_DAYS,
  appRequestReference,
  checkAppRequest,
  cleanRequestEmail,
  cleanRequestLine,
  cleanRequestText,
  isRequestEmail,
} from "../app-requests";

/*
 * Request an app (ACA-2607): the one rule the dialog, the store's route and the support service run.
 * What a request may carry, how its words are cleaned, and that nothing else (a tenant, a user, an
 * academy name) is part of it.
 */

const valid = {
  tool: "Zoom",
  purpose: "Online sessions for our swimmers in the off season.",
  email: "hessa@bluewave.example",
  source: "search",
  locale: "en",
};

describe("checkAppRequest", () => {
  it("takes the board's Zoom request as it is", () => {
    expect(checkAppRequest(valid)).toEqual({ ok: true, request: valid });
  });

  it("keeps only the five fields: a tenant, user or academy name sent along is dropped", () => {
    const sent = {
      ...valid,
      tenantId: "ten_01hzx0000000000000000000aa",
      userId: "usr_01hzx0000000000000000000aa",
      academy: "Another Academy",
    };
    const r = checkAppRequest(sent);
    expect(r.ok).toBe(true);
    const keys = r.ok ? Object.keys(r.request).sort() : [];
    expect(keys).toEqual(["email", "locale", "purpose", "source", "tool"]);
  });

  it("names every field that is wrong", () => {
    const r = checkAppRequest({
      tool: "Z",
      purpose: "short",
      email: "nope",
      source: "x",
      locale: "de",
    });
    expect(r).toEqual({ ok: false, problems: ["tool", "purpose", "email", "source", "locale"] });
  });

  it("refuses fields that are not text", () => {
    const r = checkAppRequest({
      tool: 42,
      purpose: ["a"],
      email: null,
      source: "store",
      locale: "ar",
    });
    expect(r).toEqual({ ok: false, problems: ["tool", "purpose", "email"] });
  });

  it("holds the length limits after cleaning, in characters (Arabic counts by letter)", () => {
    const long = "a".repeat(APP_REQUEST_LIMITS.tool.max + 1);
    expect(checkAppRequest({ ...valid, tool: long })).toMatchObject({
      ok: false,
      problems: ["tool"],
    });
    expect(checkAppRequest({ ...valid, tool: "زووم" }).ok).toBe(true);
    const purpose = "ب".repeat(APP_REQUEST_LIMITS.purpose.max);
    expect(checkAppRequest({ ...valid, purpose }).ok).toBe(true);
    expect(checkAppRequest({ ...valid, purpose: `${purpose}ب` }).ok).toBe(false);
    // Spaces that cleaning removes do not count towards the minimum.
    expect(checkAppRequest({ ...valid, purpose: "  a        b  " }).ok).toBe(false);
  });

  it("accepts both sources and the three languages, nothing else", () => {
    for (const source of ["search", "store"])
      for (const locale of ["en", "ar", "ru"])
        expect(checkAppRequest({ ...valid, source, locale }).ok).toBe(true);
    expect(checkAppRequest({ ...valid, source: "console" }).ok).toBe(false);
  });
});

describe("cleaning", () => {
  it("a tool is one line without invisible characters", () => {
    expect(cleanRequestLine("  Zo​om\u0000\n  Meet ")).toBe("Zoom Meet");
    expect(cleanRequestLine("‮mooZ")).toBe("mooZ");
  });

  it("what it should do keeps its lines, folds spaces and at most one empty line", () => {
    expect(cleanRequestText("One\r\n\r\n\r\n\r\nTwo   three\t \n")).toBe("One\n\nTwo three");
    expect(cleanRequestText("a⁦b⁩")).toBe("ab");
  });

  it("an email is lower case with no space, and never carries a line break", () => {
    expect(cleanRequestEmail(" Hessa@BlueWave.Example ")).toBe("hessa@bluewave.example");
    expect(isRequestEmail("hessa@bluewave.example")).toBe(true);
    expect(isRequestEmail("hessa@bluewave")).toBe(false);
    expect(isRequestEmail("a@b.c")).toBe(false);
    expect(isRequestEmail("a b@c.de")).toBe(false);
    expect(isRequestEmail("a@b.de\r\nBcc: x@y.de")).toBe(false);
    expect(isRequestEmail("<a@b.de>")).toBe(false);
    expect(isRequestEmail(`${"a".repeat(250)}@b.de`)).toBe(false);
    // Cleaning removes the line break first, so a header can never be added through it.
    expect(checkAppRequest({ ...valid, email: "a@b.de\r\nBcc: x@y.de" }).ok).toBe(false);
  });
});

describe("retention and reference", () => {
  it("a request is kept 90 days", () => {
    expect(APP_REQUEST_RETENTION_DAYS).toBe(90);
  });

  it("the reference is AR- and the first 8 hex digits of the id", () => {
    expect(appRequestReference("0192f3a4-5b6c-7d8e-9f00-112233445566")).toBe("AR-0192F3A4");
  });
});
