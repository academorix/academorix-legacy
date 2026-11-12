import { afterEach, describe, expect, it, vi } from "vitest";
import { objectTags, s3Host } from "./s3";
import { scanBucketFor, scanTarget } from "./scan";

describe("scan bucket per Encore environment", () => {
  it.each([
    ["staging", "staging", "academorix-scan-staging", "eu-west-1"],
    ["prod", "production", "academorix-scan-prod", "eu-west-1"],
    ["staging-aws", "staging", "academorix-scan-staging-aws", "me-central-1"],
    ["prod-aws", "production", "academorix-scan-prod-aws", "me-central-1"],
  ] as const)("%s", (name, type, bucket, region) => {
    expect(scanBucketFor(name, type)).toEqual({ bucket, region });
  });

  it("falls back by type for another cloud environment name", () => {
    expect(scanBucketFor("pr42", "staging")?.region).toBe("eu-west-1");
    expect(scanBucketFor("live", "production")?.bucket).toBe("academorix-scan-prod");
  });

  it("is not configured locally or in tests", () => {
    expect(scanBucketFor("local", "local")).toBeNull();
    expect(scanBucketFor("test", "test")).toBeNull();
    expect(scanTarget("staging", "staging-aws")).toBeNull(); // no secrets in tests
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
    const b = scanBucketFor("staging-aws", "staging")!;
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
});
