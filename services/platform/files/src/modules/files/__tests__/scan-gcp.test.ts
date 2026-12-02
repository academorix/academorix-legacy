import { describe, expect, it, vi } from "vitest";

import { scanProviderFor, scannerConfiguredFor } from "../actions/scan.action";
import {
  GCP_NOT_CONFIGURED,
  GCP_REGION_BY_ENV_NAME,
  GCP_SCANNER_BY_ENV_NAME,
  gcpScannerFor,
  gcpScanProvider,
  isScannerUrl,
  metadataIdToken,
  scannerVerdict,
  type GcpScanDeps,
  type GcpScanner,
} from "../services/scan-gcp.service";

/*
 * ACA-2103 piece 1: the Google Cloud scan provider. Fail-closed, exact environment selection,
 * no file bytes through the backend, and no AWS path on Google Cloud.
 */

const SCANNER: GcpScanner = { url: "https://academorix-scan-x.a.run.app", region: "me-central1" };

function deps(answer: () => Promise<Response> | Response, generation: string | null = "17") {
  const calls: { url: string; init: RequestInit }[] = [];
  const d: GcpScanDeps = {
    fetch: vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return answer();
    }) as unknown as typeof fetch,
    idToken: vi.fn(async () => "id-token-sentinel"),
    generation: vi.fn(async () => generation),
  };
  return { d, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("scanner per Encore environment (exact names, own region)", () => {
  it("production-gcp and staging-gcp are GCP scan environments in their own regions", () => {
    expect(GCP_REGION_BY_ENV_NAME["production-gcp"]).toBe("me-central1");
    expect(GCP_REGION_BY_ENV_NAME["staging-gcp"]).toBe("europe-west1");
    expect(Object.keys(GCP_SCANNER_BY_ENV_NAME).sort()).toEqual(["production-gcp", "staging-gcp"]);
  });

  it.each(["production-gcp", "staging-gcp"])(
    "%s has a scanner only once a real scan URL in its own region is filled in (fail-closed)",
    (name) => {
      const entry = GCP_SCANNER_BY_ENV_NAME[name] ?? null;
      const real =
        entry !== null && isScannerUrl(entry.url) && entry.region === GCP_REGION_BY_ENV_NAME[name];
      expect(gcpScannerFor(name)).toEqual(real ? entry : null);
      // ACA-2192: no scanner means uploads are refused before anything is stored.
      expect(scannerConfiguredFor(name, "gcp")).toBe(real);
    },
  );

  it.each(["production-gcp ", "Production-GCP", "production_gcp", "production-gcp2", "prod", ""])(
    "an unknown name (%j) has no scanner",
    (name) => expect(gcpScannerFor(name)).toBeNull(),
  );
});

describe("isScannerUrl (the pasted terraform output)", () => {
  it.each([
    "https://academorix-scan-abc123def4-ew.a.run.app",
    "https://academorix-scan-123456789012.europe-west1.run.app",
    "https://academorix-scan-123456789012.me-central1.run.app",
  ])("%s is a scanner URL", (url) => expect(isScannerUrl(url)).toBe(true));

  it.each([
    "<STAGING_SCANNER_URL>",
    "<PRODUCTION_SCANNER_URL>",
    "",
    "https://academorix-scan-abc123def4-ew.a.run.app/",
    "https://academorix-scan-abc123def4-ew.a.run.app/scan",
    "https://academorix-scan-abc123def4-ew.a.run.app?x=1",
    "https://academorix-scan-abc123def4-ew.a.run.app:8443",
    "https://user:pw@academorix-scan-abc123def4-ew.a.run.app",
    "http://academorix-scan-abc123def4-ew.a.run.app",
    "https://academorix-scan.example.com",
    "https://other-service-abc123def4-ew.a.run.app",
    "https://academorix-scan-abc123def4-ew.a.run.app.evil.com",
    " https://academorix-scan-abc123def4-ew.a.run.app",
  ])("%j is not a scanner URL", (url) => expect(isScannerUrl(url)).toBe(false));
});

describe("provider selection on deployed environments", () => {
  it.each(["production-gcp", "staging-gcp"])("%s scans with clamd, never GuardDuty", (name) => {
    expect(scanProviderFor(name, "gcp").name).toBe("clamav");
  });

  it("any Google Cloud environment, even an unknown name, gets the fail-closed GCP provider", async () => {
    const p = scanProviderFor("production-gcp-2", "gcp");
    expect(p.name).toBe("clamav");
    await expect(p.scan("t/f")).rejects.toThrow(GCP_NOT_CONFIGURED);
  });

  it("a GCP env name on another cloud still never takes the AWS path", () => {
    expect(scanProviderFor("production-gcp", "aws").name).toBe("clamav");
  });

  it.each(["production-aws", "staging-aws", "staging", "prod"])("%s keeps GuardDuty", (name) => {
    expect(scanProviderFor(name, name.endsWith("-aws") ? "aws" : "encore").name).toBe("guardduty");
  });
});

describe("the clamav provider", () => {
  it("throws while no scanner is configured, so the file stays scanning", async () => {
    const { d, calls } = deps(() => json(200, { result: "clean" }));
    await expect(gcpScanProvider(() => null, d).scan("t/f")).rejects.toThrow(GCP_NOT_CONFIGURED);
    expect(calls).toHaveLength(0);
  });

  it("sends which object to scan, never its bytes, with an ID token for the scanner", async () => {
    const { d, calls } = deps(() => json(200, { result: "clean" }));
    expect(await gcpScanProvider(() => SCANNER, d).scan("tenant/file")).toBe("clean");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://academorix-scan-x.a.run.app/scan");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      objectKey: "tenant/file",
      generation: "17",
    });
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe(
      "Bearer id-token-sentinel",
    );
    expect(d.idToken).toHaveBeenCalledWith(SCANNER.url);
  });

  it("omits the generation when the bucket doesn't report one", async () => {
    const { d, calls } = deps(() => json(200, { result: "clean" }), null);
    await gcpScanProvider(() => SCANNER, d).scan("t/f");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ objectKey: "t/f" });
  });

  it.each([
    [200, { result: "infected" }, "infected"],
    [200, { result: "unscannable" }, "unscannable"],
    [200, { result: "clean" }, "clean"],
  ] as const)("200 %j → %s", async (status, body, verdict) => {
    const { d } = deps(() => json(status, body));
    expect(await gcpScanProvider(() => SCANNER, d).scan("t/f")).toBe(verdict);
  });

  it.each([
    [503, { error: "signatures stale" }],
    [500, {}],
    [403, {}],
    [404, {}],
    [200, { result: "CLEAN" }],
    [200, { result: "ok" }],
    [200, {}],
  ] as const)("%i %j → no verdict (stays queued, never clean)", async (status, body) => {
    const { d } = deps(() => json(status, body));
    expect(await gcpScanProvider(() => SCANNER, d).scan("t/f")).toBeNull();
  });

  it("a body that isn't JSON is no verdict", async () => {
    const { d } = deps(() => new Response("clean", { status: 200 }));
    expect(await gcpScanProvider(() => SCANNER, d).scan("t/f")).toBeNull();
  });

  it("a timeout or a network error is no verdict", async () => {
    const { d } = deps(() => Promise.reject(new DOMException("timed out", "TimeoutError")));
    expect(await gcpScanProvider(() => SCANNER, d).scan("t/f")).toBeNull();
  });

  it("never calls anything but the scanner (no AWS endpoint, no bucket)", async () => {
    const { d, calls } = deps(() => json(200, { result: "clean" }));
    await gcpScanProvider(() => SCANNER, d).scan("t/f");
    for (const c of calls) {
      expect(c.url.startsWith(SCANNER.url)).toBe(true);
      expect(c.url).not.toMatch(/amazonaws|s3\./);
    }
  });
});

describe("scannerVerdict", () => {
  it("only an exact result on 200 decides", () => {
    expect(scannerVerdict(200, { result: "clean" })).toBe("clean");
    expect(scannerVerdict(201, { result: "clean" })).toBeNull();
    expect(scannerVerdict(200, null)).toBeNull();
    expect(scannerVerdict(200, "clean")).toBeNull();
  });
});

describe("metadataIdToken", () => {
  it("asks the metadata server for an ID token for the scanner's audience", async () => {
    const f = vi.fn(async () => new Response("tok\n", { status: 200 }));
    expect(await metadataIdToken(SCANNER.url, f as unknown as typeof fetch)).toBe("tok");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/service-accounts/default/identity?audience=");
    expect(url).toContain(encodeURIComponent(SCANNER.url));
    expect((init.headers as Record<string, string>)["Metadata-Flavor"]).toBe("Google");
  });

  it("fails loudly when the metadata server refuses", async () => {
    const f = vi.fn(async () => new Response("", { status: 404 }));
    await expect(metadataIdToken("a", f as unknown as typeof fetch)).rejects.toThrow("HTTP 404");
  });
});
