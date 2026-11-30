import { describe, expect, it, vi } from "vitest";

import { GUARDDUTY_OVERDUE_CHECK, overdueCheck } from "../actions/scan.action";
import {
  GCP_OVERDUE_CHECK,
  GCS_GENERATION,
  gcpScanProvider,
  scannerOrigin,
  type GcpScanDeps,
  type GcpScanner,
} from "../services/scan-gcp.service";

/*
 * ACA-2150 (reader 2 on ACA-2103 piece 1): the ID-token audience is the scanner's origin, an ID
 * token or generation the scanner (or the metadata server / bucket) rejects never becomes a
 * verdict, a missing or malformed generation is logged and never sent, and the overdue alert speaks
 * Google Cloud on Google Cloud.
 */

const SCANNER: GcpScanner = { url: "https://academorix-scan-x.a.run.app", region: "me-central1" };

function deps(
  answer: () => Promise<Response> | Response,
  over: Partial<Pick<GcpScanDeps, "idToken" | "generation">> = {},
) {
  const calls: { url: string; init: RequestInit }[] = [];
  const d: GcpScanDeps = {
    fetch: vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return answer();
    }) as unknown as typeof fetch,
    idToken: over.idToken ?? vi.fn(async () => "id-token-sentinel"),
    generation: over.generation ?? vi.fn(async () => "17"),
  };
  return { d, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("the ID token's audience is the scanner's origin", () => {
  it.each([
    "https://academorix-scan-x.a.run.app",
    "https://academorix-scan-x.a.run.app/",
    "https://academorix-scan-x.a.run.app//",
    "https://academorix-scan-x.a.run.app/scan",
    "HTTPS://Academorix-Scan-X.a.run.app",
  ])("%s → https://academorix-scan-x.a.run.app", async (url) => {
    expect(scannerOrigin(url)).toBe("https://academorix-scan-x.a.run.app");
    const { d, calls } = deps(() => json(200, { result: "clean" }));
    expect(await gcpScanProvider(() => ({ ...SCANNER, url }), d).scan("t/f")).toBe("clean");
    expect(d.idToken).toHaveBeenCalledWith("https://academorix-scan-x.a.run.app");
    expect(calls[0]!.url).toBe("https://academorix-scan-x.a.run.app/scan");
  });

  it.each(["", "not a url", "<STAGING_SCANNER_URL>", "http://academorix-scan-x.a.run.app"])(
    "%j is refused before any token or call (the file stays scanning)",
    async (url) => {
      expect(() => scannerOrigin(url)).toThrow();
      const { d, calls } = deps(() => json(200, { result: "clean" }));
      await expect(gcpScanProvider(() => ({ ...SCANNER, url }), d).scan("t/f")).rejects.toThrow();
      expect(d.idToken).not.toHaveBeenCalled();
      expect(calls).toHaveLength(0);
    },
  );
});

describe("ID-token rejects never become a verdict", () => {
  it("the metadata server refusing a token throws: no call, the file stays scanning", async () => {
    const { d, calls } = deps(() => json(200, { result: "clean" }), {
      idToken: vi.fn(async () => {
        throw new Error("metadata identity token: HTTP 404");
      }),
    });
    await expect(gcpScanProvider(() => SCANNER, d).scan("t/f")).rejects.toThrow("HTTP 404");
    expect(calls).toHaveLength(0);
  });

  it.each([
    [401, { error: "unauthenticated" }],
    [403, { error: "forbidden" }],
    [401, "The access token could not be verified"],
  ] as const)("the scanner refusing the token (%i) is no verdict", async (status, body) => {
    const { d } = deps(() =>
      typeof body === "string" ? new Response(body, { status }) : json(status, body),
    );
    expect(await gcpScanProvider(() => SCANNER, d).scan("t/f")).toBeNull();
  });
});

describe("generation rejects never become a verdict", () => {
  it("the scanner refusing the generation (400) or not finding it (404) is no verdict", async () => {
    for (const [status, body] of [
      [400, { error: "bad_request", detail: "generation must be a decimal string" }],
      [404, { error: "object_not_found" }],
    ] as const) {
      const { d } = deps(() => json(status, body));
      expect(await gcpScanProvider(() => SCANNER, d).scan("t/f")).toBeNull();
    }
  });

  it("the bucket failing to report a generation throws: no call, the file stays scanning", async () => {
    const { d, calls } = deps(() => json(200, { result: "clean" }), {
      generation: vi.fn(async () => {
        throw new Error("object attrs: unavailable");
      }),
    });
    await expect(gcpScanProvider(() => SCANNER, d).scan("t/f")).rejects.toThrow("unavailable");
    expect(calls).toHaveLength(0);
  });

  it.each(["0", "-1", "01", "1.5", "abc", "", "123456789012345678901"])(
    "a malformed generation (%j) is never sent: the scanner reads the current object",
    async (generation) => {
      expect(GCS_GENERATION.test(generation)).toBe(false);
      const { d, calls } = deps(() => json(200, { result: "infected" }), {
        generation: vi.fn(async () => generation),
      });
      expect(await gcpScanProvider(() => SCANNER, d).scan("t/f")).toBe("infected");
      expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ objectKey: "t/f" });
    },
  );

  it("a well-formed generation is sent as is", async () => {
    expect(GCS_GENERATION.test("1732620000123456")).toBe(true);
    const { d, calls } = deps(() => json(200, { result: "clean" }), {
      generation: vi.fn(async () => "1732620000123456"),
    });
    await gcpScanProvider(() => SCANNER, d).scan("t/f");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      objectKey: "t/f",
      generation: "1732620000123456",
    });
  });
});

describe("the overdue alert names what to check for the provider that scans", () => {
  it("Google Cloud: the scan service, its region, run.invoker and the bucket read; never AWS", () => {
    expect(overdueCheck("clamav")).toBe(GCP_OVERDUE_CHECK);
    expect(GCP_OVERDUE_CHECK).toMatch(/GCP_SCANNER_BY_ENV_NAME/);
    expect(GCP_OVERDUE_CHECK).toMatch(/run\.invoker/);
    expect(GCP_OVERDUE_CHECK).not.toMatch(/ScanAws|GuardDuty|IAM user|s3:/);
  });

  it("AWS keeps the GuardDuty words", () => {
    expect(overdueCheck("guardduty")).toBe(GUARDDUTY_OVERDUE_CHECK);
    expect(GUARDDUTY_OVERDUE_CHECK).toMatch(/GuardDuty/);
  });

  it("in-process providers name neither cloud", () => {
    for (const p of ["local", "fake"] as const)
      expect(overdueCheck(p)).not.toMatch(/GuardDuty|Cloud Run/);
  });
});
