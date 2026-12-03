import { describe, expect, it, vi } from "vitest";

// Plain unit test: no Encore runtime. The env name is always passed; the two key secrets read empty.
vi.mock("encore.dev", () => ({
  appMeta: () => ({ environment: { name: "test", type: "test", cloud: "local" } }),
}));
vi.mock("encore.dev/config", () => ({ secret: () => () => "" }));

import { SELFHOST_REGIONS } from "#lib/aws-runtime-credentials";
import { resolveVideoTarget, videoBucketRegion } from "../services/video-bucket.service";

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
      env: {
        ACADEMORIX_SELFHOST: "1",
        ACADEMORIX_SELFHOST_REGION: "eu-south-1",
        AWS_REGION: "eu-south-1",
      },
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
    // ACA-3982 wave r6: me-south-1 has no hosting words of its own, so it is never active (below)
    for (const region of SELFHOST_REGIONS.filter((r) => r !== "me-south-1")) {
      const t = await resolveVideoTarget("production-selfhost", {
        buckets: BUCKETS,
        env: { ACADEMORIX_SELFHOST: "1", ACADEMORIX_SELFHOST_REGION: region, AWS_REGION: region },
        credentials: async () => ROLE,
      });
      expect(t?.region).toBe(region);
    }
  });

  it("ACA-3982 wave r6: me-south-1 and eu-west-3 are refused before any credential", async () => {
    for (const region of ["me-south-1", "eu-west-3"]) {
      const t = await resolveVideoTarget("production-selfhost", {
        buckets: BUCKETS,
        env: { ACADEMORIX_SELFHOST: "1", ACADEMORIX_SELFHOST_REGION: region, AWS_REGION: region },
        credentials: async () => {
          throw new Error(`${region}: credentials must not be asked`);
        },
      });
      expect(t, region).toBeNull();
    }
  });

  it("is null on a self-host without a configured self-host region, before any credential", async () => {
    for (const AWS_REGION of [undefined, "", "eu-west-1"]) {
      const t = await resolveVideoTarget("production-selfhost", {
        buckets: BUCKETS,
        env: { ACADEMORIX_SELFHOST: "1", ACADEMORIX_SELFHOST_REGION: AWS_REGION, AWS_REGION },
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
    // off a self-host the region is the one the region model gives staging-aws (its data region's)
    expect(t).toEqual({ bucket: "video-test", region: "me-central-1", ...KEYS });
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

// ACA-3982: the video bucket's region is the cell's ONE active region, from ACADEMORIX_SELFHOST_REGION
// and the environment name (the region model), never me-central-1 by default; unknown = refused.
describe("videoBucketRegion follows the active region (ACA-3982)", () => {
  it("production-selfhost + eu-south-1 is eu-south-1", async () => {
    const env = { ACADEMORIX_SELFHOST_REGION: "eu-south-1", AWS_REGION: "eu-south-1" };
    expect(videoBucketRegion("production-selfhost", env)).toBe("eu-south-1");
    const t = await resolveVideoTarget("production-selfhost", {
      buckets: BUCKETS,
      env,
      credentials: async () => ROLE,
    });
    expect(t?.region).toBe("eu-south-1");
  });

  it("staging-selfhost + eu-north-1 is eu-north-1", () => {
    expect(
      videoBucketRegion("staging-selfhost", { ACADEMORIX_SELFHOST_REGION: "eu-north-1" }),
    ).toBe("eu-north-1");
  });

  it("the GCC default pair still resolves while it is the active region", () => {
    expect(
      videoBucketRegion("production-selfhost", { ACADEMORIX_SELFHOST_REGION: "me-central-1" }),
    ).toBe("me-central-1");
    expect(videoBucketRegion("production-aws", {})).toBe("me-central-1");
  });

  it.each([undefined, "", "us-east-1", "eu-north-1"])(
    "production-selfhost with ACADEMORIX_SELFHOST_REGION=%j has none: the target is refused before any credential",
    async (host) => {
      const env = { ACADEMORIX_SELFHOST_REGION: host, AWS_REGION: "eu-south-1" };
      expect(videoBucketRegion("production-selfhost", env)).toBeNull();
      const t = await resolveVideoTarget("production-selfhost", {
        buckets: BUCKETS,
        env,
        credentials: async () => {
          throw new Error("no region: credentials must not be asked");
        },
      });
      expect(t).toBeNull();
    },
  );

  it("refuses when the two host variables disagree", () => {
    expect(
      videoBucketRegion("production-selfhost", {
        ACADEMORIX_SELFHOST_REGION: "eu-south-1",
        AWS_REGION: "me-central-1",
      }),
    ).toBeNull();
  });
});
