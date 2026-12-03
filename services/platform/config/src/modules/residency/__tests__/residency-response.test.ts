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

describe("the staging place label (wave h4): staging-selfhost only, never production", () => {
  it("staging-selfhost in eu-north-1 answers EU (Sweden), staging, active", () => {
    const r = residencyResponse({
      active: null,
      region: uae,
      envName: "staging-selfhost",
      hostRegion: "eu-north-1",
    });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({
      active: {
        key: "eu-sweden-staging",
        labelKey: "region.eu_sweden_staging",
        providerRegion: "eu-north-1",
        temporary: false,
      },
      paused: [],
    });
    expect(r.body).not.toMatch(/https?:|\.com|\.online|@|tenant|selfhost/i);
  });

  it("production (and every other env) in eu-north-1 is refused: 503, never cached, no place", () => {
    for (const envName of [
      "production-selfhost",
      "production-aws",
      "prod",
      "staging-aws",
      "staging",
      "Staging-Selfhost",
      "staging-selfhost-2",
      "",
    ]) {
      for (const hostRegion of ["eu-north-1", " EU-NORTH-1 "]) {
        const cell = { active: null, region: uae, envName, hostRegion };
        expect(cellResidencyStatus(cell), envName).toBeNull();
        const r = residencyResponse(cell);
        expect(r, envName).toEqual(residencyUnavailable());
        expect(r.body).not.toMatch(/sweden|eu-north-1|staging/i);
      }
    }
  });

  it("staging-selfhost anywhere else keeps the h3 answer (its host region, no staging label)", () => {
    expect(
      cellResidencyStatus({
        active: null,
        region: uae,
        envName: "staging-selfhost",
        hostRegion: "me-south-1",
      }),
    ).toEqual({
      active: {
        key: "uae",
        labelKey: "region.uae",
        providerRegion: "me-south-1",
        temporary: false,
      },
      paused: [],
    });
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
      })!.active,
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
      })!.active.providerRegion,
    ).toBe("me-central-1");
  });

  it("a host value that is not a region code never reaches the wire", () => {
    expect(
      cellResidencyStatus({
        active: null,
        region: uae,
        envName: "production-selfhost",
        hostRegion: "db.internal:5432",
      })!.active.providerRegion,
    ).toBeNull();
  });
});
