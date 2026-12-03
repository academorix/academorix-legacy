import { dataRegion, interimRegion } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  RESIDENCY_MAX_AGE_SECONDS,
  cellResidencyStatus,
  residencyResponse,
  residencyUnavailable,
} from "../functions/residency-response.function";

/*
 * GET /platform/residency (ACA-3137 wave h3, CTO 3 Dec 2026): public and cacheable, exactly
 * { active: { key, labelKey, providerRegion, temporary }, paused: [ { key, labelKey } ] }; no personal
 * data, no tenant data, no hostname. No tenant, so no isolation test (the brief). Plain Vitest: the
 * pure response; the action only hands in what the cell knows.
 */
const milan = interimRegion("eu-milan")!;
const paris = interimRegion("eu-paris")!;
const uae = dataRegion("uae")!;

describe("residencyResponse", () => {
  it("answers 200, JSON, public for five minutes", () => {
    const r = residencyResponse({ active: milan, region: uae, envName: "production-selfhost" });
    expect(r.status).toBe(200);
    expect(r.headers).toEqual({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    });
    expect(RESIDENCY_MAX_AGE_SECONDS).toBe(300);
  });

  it("the body has exactly the agreed fields, nothing else", () => {
    for (const cell of [
      { active: milan, region: uae, envName: "production-selfhost", hostRegion: "eu-south-1" },
      { active: paris, region: uae, envName: "production-selfhost", hostRegion: "eu-west-3" },
      { active: null, region: uae, envName: "production-aws" },
      { active: null, region: uae, envName: "production-selfhost", hostRegion: "me-south-1" },
    ]) {
      const body = JSON.parse(residencyResponse(cell).body) as Record<string, unknown>;
      expect(Object.keys(body).sort()).toEqual(["active", "paused"]);
      expect(Object.keys(body.active as object).sort()).toEqual([
        "key",
        "labelKey",
        "providerRegion",
        "temporary",
      ]);
      for (const p of body.paused as object[])
        expect(Object.keys(p).sort()).toEqual(["key", "labelKey"]);
      expect(JSON.stringify(body)).not.toMatch(/https?:|\.com|\.online|@|tenant|selfhost/i);
    }
  });

  it("Milan active (temporary) on interim hosting, the Gulf regions paused", () => {
    const body = JSON.parse(
      residencyResponse({
        active: milan,
        region: uae,
        envName: "production-selfhost",
        hostRegion: "eu-south-1",
      }).body,
    );
    expect(body).toEqual({
      active: {
        key: "eu-milan",
        labelKey: "region.eu_milan",
        providerRegion: "eu-south-1",
        temporary: true,
      },
      paused: [
        { key: "uae", labelKey: "region.uae" },
        { key: "bhr", labelKey: "region.bhr" },
        { key: "ksa", labelKey: "region.ksa" },
      ],
    });
  });

  it("a 503 is never cached and says nothing", () => {
    const r = residencyUnavailable();
    expect(r.status).toBe(503);
    expect(r.headers["Cache-Control"]).toBe("no-store");
    expect(JSON.parse(r.body)).toEqual({ code: "unavailable" });
  });
});

describe("cellResidencyStatus", () => {
  it("a self-hosted cell off interim hosting cites its host's region, never one it is not in", () => {
    expect(
      cellResidencyStatus({
        active: null,
        region: uae,
        envName: "production-selfhost",
        hostRegion: " ME-SOUTH-1 ",
      }).active,
    ).toEqual({
      key: "uae",
      labelKey: "region.uae",
      providerRegion: "me-south-1",
      temporary: false,
    });
  });

  it("an Encore Cloud cell ignores a host region and cites the registry's", () => {
    expect(
      cellResidencyStatus({
        active: null,
        region: uae,
        envName: "production-aws",
        hostRegion: "eu-south-1",
      }).active.providerRegion,
    ).toBe("me-central-1");
  });

  it("a host value that is not a region code never reaches the wire", () => {
    expect(
      cellResidencyStatus({
        active: null,
        region: uae,
        envName: "production-selfhost",
        hostRegion: "db.internal:5432",
      }).active.providerRegion,
    ).toBeNull();
  });
});
