import { afterEach, describe, expect, it, vi } from "vitest";
import { deleteObject, objectTags, s3Host } from "../functions/s3.function";
import { SCAN_BUCKET_BY_ENV_NAME, scanBucketFor, scanTarget } from "../actions/scan.action";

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

  it("no me-central-1 bucket can resolve to eu-west-1, and the name decides the region", () => {
    for (const [name, b] of Object.entries(SCAN_BUCKET_BY_ENV_NAME)) {
      expect(scanBucketFor(name)).toBe(b);
      expect(b.region).toBe(b.bucket.endsWith("-aws") ? "me-central-1" : "eu-west-1");
    }
    expect(scanTarget("staging-aws")).toBeNull(); // no secrets in tests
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
