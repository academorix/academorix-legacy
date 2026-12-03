import { describe, expect, it, vi } from "vitest";

// Plain unit test: no Encore runtime. The env name is always passed; the two key secrets read empty.
vi.mock("encore.dev", () => ({
  appMeta: () => ({ environment: { name: "test", type: "test", cloud: "local" } }),
}));
vi.mock("encore.dev/config", () => ({ secret: () => () => "" }));

import { SELFHOST_REGIONS } from "#lib/aws-runtime-credentials";
import { resolveVideoTarget, VIDEO_BUCKET_REGION } from "../services/video-bucket.service";

/*
 * ACA-3137 x7: the S3 video bucket on a self-host opens with the EC2 instance role (keyless, session
 * token), never IAM user keys; elsewhere a key pair only where both secrets are set, else the
 * runtime's own role. Every value here is a throwaway made for the test.
 */

const run = `${process.pid}${Date.now()}`;
const BUCKETS = { "production-selfhost": "academorix-shp-video-test", "staging-aws": "video-test" };
const ROLE = {
  accessKeyId: `ASIA-role-${run}`,
  secretAccessKey: `role-secret-${run}`,
  sessionToken: `role-session-${run}`,
};
const KEYS = { accessKeyId: `AKIA-user-${run}`, secretAccessKey: `user-secret-${run}` };

describe("resolveVideoTarget", () => {
  it("uses the instance role on a self-host and ignores a key pair even when it is set", async () => {
    let asked = 0;
    const t = await resolveVideoTarget("production-selfhost", {
      buckets: BUCKETS,
      ...KEYS,
      env: { ACADEMORIX_SELFHOST: "1", AWS_REGION: "eu-south-1" },
      credentials: async () => {
        asked++;
        return ROLE;
      },
    });
    expect(asked).toBe(1);
    expect(t).toEqual({
      bucket: BUCKETS["production-selfhost"],
      region: "eu-south-1",
      ...ROLE,
    });
  });

  it("follows the configured self-host region, whichever it is", async () => {
    for (const region of SELFHOST_REGIONS) {
      const t = await resolveVideoTarget("production-selfhost", {
        buckets: BUCKETS,
        env: { ACADEMORIX_SELFHOST: "1", AWS_REGION: region },
        credentials: async () => ROLE,
      });
      expect(t?.region).toBe(region);
    }
  });

  it("is null on a self-host without a configured self-host region, before any credential", async () => {
    for (const AWS_REGION of [undefined, "", "eu-west-1"]) {
      const t = await resolveVideoTarget("production-selfhost", {
        buckets: BUCKETS,
        env: { ACADEMORIX_SELFHOST: "1", AWS_REGION },
        credentials: async () => {
          throw new Error("no region: credentials must not be asked");
        },
      });
      expect(t).toBeNull();
    }
  });

  it("is null (refused) on a self-host without a role, never falling back to keys", async () => {
    const t = await resolveVideoTarget("production-selfhost", {
      buckets: BUCKETS,
      ...KEYS,
      env: { AWS_REGION: "me-south-1" },
      credentials: async () => null,
    });
    expect(t).toBeNull();
  });

  it("keeps an explicitly set key pair off a self-host", async () => {
    const t = await resolveVideoTarget("staging-aws", {
      buckets: BUCKETS,
      ...KEYS,
      env: {},
      credentials: async () => {
        throw new Error("the role must not be asked while keys are set");
      },
    });
    expect(t).toEqual({ bucket: "video-test", region: VIDEO_BUCKET_REGION, ...KEYS });
  });

  it("uses the runtime role off a self-host when the keys are empty", async () => {
    const t = await resolveVideoTarget("staging-aws", {
      buckets: BUCKETS,
      accessKeyId: "",
      secretAccessKey: "",
      env: {},
      credentials: async () => ROLE,
    });
    expect(t?.sessionToken).toBe(ROLE.sessionToken);
  });

  it("is null without a bucket, before any credential is asked", async () => {
    const t = await resolveVideoTarget("development", {
      buckets: BUCKETS,
      env: { ACADEMORIX_SELFHOST: "1" },
      credentials: async () => {
        throw new Error("no bucket: credentials must not be asked");
      },
    });
    expect(t).toBeNull();
  });
});
