import { activeCloudRegion } from "@academorix/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deleteObject, objectTags, s3Host } from "../functions/s3.function";
import {
  LEGACY_SCAN_BUCKET_BY_ENV_NAME,
  SCAN_BUCKET_BY_ENV_NAME,
  scanBucketFor,
  scanTarget,
} from "../actions/scan.action";

describe("scan bucket per Encore environment", () => {
  it.each([
    ["staging", "academorix-scan-staging", "eu-west-1"],
    ["prod", "academorix-scan-prod", "eu-west-1"],
    ["staging-aws", "academorix-scan-staging-aws", "me-central-1"],
    ["production-aws", "academorix-scan-prod-aws", "me-central-1"],
  ] as const)("%s", (name, bucket, region) => {
    expect(scanBucketFor(name)).toEqual({ bucket, region });
  });

  it.each([
    "prod_aws",
    "Prod-AWS",
    "production-aws-2",
    "staging-aws2",
    "pr42",
    "live",
    "local",
    "test",
    "",
  ])("an unknown name (%s) is not configured, never another region", (name) => {
    expect(scanBucketFor(name)).toBeNull();
    expect(scanTarget(name)).toBeNull();
  });

  it("the legacy pair stays in eu-west-1; the AWS buckets take the cell's active region", () => {
    for (const [name, b] of Object.entries(LEGACY_SCAN_BUCKET_BY_ENV_NAME)) {
      expect(scanBucketFor(name)).toBe(b);
      expect(b.region).toBe("eu-west-1");
    }
    for (const [name, bucket] of Object.entries(SCAN_BUCKET_BY_ENV_NAME)) {
      expect(bucket.endsWith("-aws")).toBe(true);
      // off a self-host: the region the model gives the name (its data region's cloud region)
      expect(scanBucketFor(name)).toEqual({ bucket, region: activeCloudRegion(name, undefined) });
    }
    expect(scanTarget("staging-aws")).toBeNull(); // no secrets in tests
  });

  // ACA-3982: the production-aws scan bucket's region derives from the ONE active region.
  it.each([
    ["production-selfhost", "eu-south-1"],
    ["staging-selfhost", "eu-north-1"],
    ["production-selfhost", "me-central-1"],
  ] as const)("the production-aws bucket follows %s + %s", (cell, host) => {
    expect(scanBucketFor("production-aws", activeCloudRegion(cell, host))).toEqual({
      bucket: "academorix-scan-prod-aws",
      region: host,
    });
  });

  it("no active region (an unknown host region) = no bucket, never me-central-1", () => {
    for (const host of [undefined, "", "us-east-1", "eu-west-1"]) {
      const active = activeCloudRegion("production-selfhost", host);
      expect(active).toBeNull();
      expect(scanBucketFor("production-aws", active)).toBeNull();
      expect(scanBucketFor("staging-aws", active)).toBeNull();
    }
  });
});

describe("S3 request region", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("staging-aws goes to the me-central-1 host and signs for me-central-1", async () => {
    const calls: { url: string; auth: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, auth: (init.headers as Record<string, string>).authorization! });
        return new Response("<Tagging><TagSet></TagSet></Tagging>", { status: 200 });
      }),
    );
    const b = scanBucketFor("staging-aws")!;
    const t = {
      ...b,
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "sentinel-scan-ab12-never-printed",
    };
    expect(s3Host(t)).toBe("academorix-scan-staging-aws.s3.me-central-1.amazonaws.com");
    await objectTags(t, "t/f");
    expect(calls[0]!.url).toBe(
      "https://academorix-scan-staging-aws.s3.me-central-1.amazonaws.com/t/f?tagging=",
    );
    expect(calls[0]!.auth).toContain("/me-central-1/s3/aws4_request");
  });

  it("production-aws goes to the me-central-1 host and signs for me-central-1", async () => {
    const calls: { url: string; auth: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, auth: (init.headers as Record<string, string>).authorization! });
        return new Response(null, { status: 204 });
      }),
    );
    const t = {
      ...scanBucketFor("production-aws")!,
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "sentinel-scan-cd34-never-printed",
    };
    await deleteObject(t, "t/f");
    expect(calls[0]!.url).toBe(
      "https://academorix-scan-prod-aws.s3.me-central-1.amazonaws.com/t/f",
    );
    expect(calls[0]!.auth).toContain("/me-central-1/s3/aws4_request");
  });
});
