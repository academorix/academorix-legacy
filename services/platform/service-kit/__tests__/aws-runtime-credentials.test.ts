import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  AwsCredentialsError,
  IMDS_HOST,
  REFRESH_BEFORE_MS,
  runningSelfHosted,
  RuntimeCredentials,
  runtimeCredentials,
  SELFHOST_REGION_ENV,
  SELFHOST_REGIONS,
  activeSelfHostRegion,
  type CredentialsFetch,
} from "../aws-runtime-credentials";

/*
 * Keyless AWS credentials (ACA-3137 x7): container credentials, IRSA, and the EC2 instance role
 * through IMDSv2 on a self-host only. Every value here is a throwaway made for the test.
 */

const run = `${process.pid}${Date.now()}`;
const CREDS = {
  AccessKeyId: `ASIA-throwaway-${run}`,
  SecretAccessKey: `secret-throwaway-${run}`,
  Token: `session-throwaway-${run}`,
  Expiration: "2030-01-01T00:00:00Z",
};

/** A fake IMDSv2: token PUT first, then the role name, then its credentials (token header required). */
function fakeImds(opts: { role?: string | null; v1Only?: boolean } = {}) {
  const calls: { url: string; method: string; headers: Record<string, string> }[] = [];
  const token = `imds-token-${run}`;
  const send: CredentialsFetch = async (url, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, method: init?.method ?? "GET", headers });
    if (url === `${IMDS_HOST}/latest/api/token`) {
      if (opts.v1Only || init?.method !== "PUT") return new Response("", { status: 405 });
      return new Response(token);
    }
    if (headers["x-aws-ec2-metadata-token"] !== token) return new Response("", { status: 401 });
    const base = `${IMDS_HOST}/latest/meta-data/iam/security-credentials/`;
    if (url === base)
      return opts.role === null
        ? new Response("", { status: 404 })
        : new Response(`${opts.role ?? "AcademorixSelfhostApp-HostRole"}\n`);
    if (url === `${base}${opts.role ?? "AcademorixSelfhostApp-HostRole"}`)
      return new Response(JSON.stringify({ Code: "Success", ...CREDS }));
    return new Response("", { status: 404 });
  };
  return { send, calls };
}

describe("runtimeCredentials", () => {
  it("takes the EC2 instance role through IMDSv2 on a self-host (token first, never IMDSv1)", async () => {
    const imds = fakeImds();
    const c = await runtimeCredentials({
      env: {},
      send: imds.send,
      region: "me-central-1",
      imds: true,
    });
    expect(c).toEqual({
      accessKeyId: CREDS.AccessKeyId,
      secretAccessKey: CREDS.SecretAccessKey,
      sessionToken: CREDS.Token,
      expiresAt: Date.parse(CREDS.Expiration),
    });
    expect(imds.calls[0]).toMatchObject({ method: "PUT", url: `${IMDS_HOST}/latest/api/token` });
    expect(imds.calls.slice(1).every((x) => x.headers["x-aws-ec2-metadata-token"])).toBe(true);
  });

  it("never asks IMDS off a self-host: no identity is null (the feature stays off)", async () => {
    const imds = fakeImds();
    expect(
      await runtimeCredentials({ env: {}, send: imds.send, region: "me-central-1", imds: false }),
    ).toBeNull();
    expect(imds.calls).toHaveLength(0);
  });

  it("is null when the instance has no role, and refuses an IMDSv1-only host", async () => {
    expect(
      await runtimeCredentials({
        env: {},
        send: fakeImds({ role: null }).send,
        region: "me-central-1",
        imds: true,
      }),
    ).toBeNull();
    await expect(
      runtimeCredentials({
        env: {},
        send: fakeImds({ v1Only: true }).send,
        region: "me-central-1",
        imds: true,
      }),
    ).rejects.toBeInstanceOf(AwsCredentialsError);
  });

  it("prefers container credentials (ECS / EKS) over IMDS", async () => {
    const seen: string[] = [];
    const send: CredentialsFetch = async (url) => {
      seen.push(url);
      return new Response(JSON.stringify(CREDS));
    };
    const c = await runtimeCredentials({
      env: { AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: "/v2/credentials/x" },
      send,
      region: "me-central-1",
      imds: true,
    });
    expect(c?.sessionToken).toBe(CREDS.Token);
    expect(seen).toEqual(["http://169.254.170.2/v2/credentials/x"]);
  });

  it("errors carry the step and status, never a credential", async () => {
    const send: CredentialsFetch = async () => new Response(CREDS.SecretAccessKey, { status: 500 });
    const e = await runtimeCredentials({
      env: { AWS_CONTAINER_CREDENTIALS_FULL_URI: "http://127.0.0.1:1/creds" },
      send,
      region: "me-central-1",
      imds: false,
    }).catch((x: unknown) => x as Error);
    expect(e).toBeInstanceOf(AwsCredentialsError);
    expect((e as Error).message).not.toContain(CREDS.SecretAccessKey);
  });
});

describe("RuntimeCredentials (cache)", () => {
  it("reuses credentials until they are about to expire, then loads again", async () => {
    let now = 1_000_000;
    let loads = 0;
    const cache = new RuntimeCredentials(
      async () => {
        loads++;
        return { accessKeyId: "a", secretAccessKey: "b", expiresAt: now + 2 * REFRESH_BEFORE_MS };
      },
      () => now,
    );
    await cache.get();
    await cache.get();
    expect(loads).toBe(1);
    now += REFRESH_BEFORE_MS + 1;
    await cache.get();
    expect(loads).toBe(2);
  });
});

describe("runningSelfHosted", () => {
  it("is the marker ACADEMORIX_SELFHOST=1 or an exact self-hosted environment name", () => {
    expect(runningSelfHosted({ ACADEMORIX_SELFHOST: "1" }, "production")).toBe(true);
    expect(runningSelfHosted({}, "production-selfhost")).toBe(true);
    expect(runningSelfHosted({}, "staging-selfhost")).toBe(true);
    expect(runningSelfHosted({ ACADEMORIX_SELFHOST: "true" }, "production-aws")).toBe(false);
    // ACA-3982 r2: the one marker helper, exactly "1" (no trimming).
    expect(runningSelfHosted({ ACADEMORIX_SELFHOST: " 1 " }, "production-aws")).toBe(false);
    expect(runningSelfHosted({}, "staging-aws")).toBe(false);
  });

  /** The same refusals as the residency tests (`isSelfhostEnvName`, data-regions-interim.test.ts). */
  const LOOKALIKES: readonly (string | null | undefined)[] = [
    "selfhost-dev",
    "my-selfhost",
    "production-selfhost-x",
    "PRODUCTION-SELFHOST",
    "Production-Selfhost",
    "Production-SelfHost",
    "STAGING-SELFHOST",
    "staging-selfhost-2",
    "my-staging-selfhost",
    " production-selfhost",
    "production-selfhost ",
    "production-self-host",
    "production-self-hosted",
    "staging-self-host",
    "prod-selfhost",
    "Prod-Self-Host",
    "prodselfhost2",
    "selfhost",
    "self-host",
    "selfhost-demo",
    "",
    undefined,
    null,
  ];

  it("refuses every lookalike, an empty and an unset name (ACA-3973: exact names, no pattern)", () => {
    for (const name of LOOKALIKES) {
      expect(runningSelfHosted({}, name), JSON.stringify(name)).toBe(false);
      for (const marker of ["", "0", "true", "yes", "11"])
        expect(runningSelfHosted({ ACADEMORIX_SELFHOST: marker }, name), JSON.stringify(name)).toBe(
          false,
        );
    }
  });

  it("the marker, not the name, makes a lookalike self-hosted", () => {
    for (const name of LOOKALIKES)
      expect(runningSelfHosted({ ACADEMORIX_SELFHOST: "1" }, name), JSON.stringify(name)).toBe(
        true,
      );
  });
});

describe("activeSelfHostRegion (ACA-3982 r3): the ACTIVE region, never AWS_REGION alone", () => {
  const HOST = "ACADEMORIX_SELFHOST_REGION";
  const marked = { ACADEMORIX_SELFHOST: "1" };

  it("is the host's active region on a self-host, AWS_REGION unset or agreeing", () => {
    for (const r of SELFHOST_REGIONS)
      for (const name of ["production-selfhost", "staging-selfhost"]) {
        if (name === "staging-selfhost" && r.startsWith("eu-")) continue; // staging's own rule
        expect(activeSelfHostRegion({ ...marked, [HOST]: r }, name), `${name} ${r}`).toBe(r);
        expect(
          activeSelfHostRegion({ ...marked, [HOST]: r, [SELFHOST_REGION_ENV]: r }, name),
          `${name} ${r} + AWS_REGION`,
        ).toBe(r);
      }
    expect(
      activeSelfHostRegion(
        { ...marked, [HOST]: " EU-SOUTH-1\n", AWS_REGION: "eu-south-1" },
        "production-selfhost",
      ),
    ).toBe("eu-south-1");
  });

  it("production-selfhost + eu-south-1 is eu-south-1; the GCC pair still resolves when it is active", () => {
    expect(activeSelfHostRegion({ ...marked, [HOST]: "eu-south-1" }, "production-selfhost")).toBe(
      "eu-south-1",
    );
    expect(activeSelfHostRegion({ ...marked, [HOST]: "me-central-1" }, "production-selfhost")).toBe(
      "me-central-1",
    );
  });

  it("never reads AWS_REGION alone: no host region is null whatever AWS_REGION says", () => {
    for (const r of [...SELFHOST_REGIONS, "eu-west-1"])
      for (const name of ["production-selfhost", "staging-selfhost"])
        expect(activeSelfHostRegion({ ...marked, AWS_REGION: r }, name), `${name} ${r}`).toBeNull();
  });

  it("is null when the host region is unknown or AWS_REGION disagrees (fail closed)", () => {
    for (const v of [
      "",
      " ",
      "us-east-1",
      "eu-west-1",
      "eu-south-1x",
      "eu-south-1; rm",
      "me-central-2",
    ])
      expect(activeSelfHostRegion({ ...marked, [HOST]: v }, "production-selfhost"), v).toBeNull();
    expect(
      activeSelfHostRegion(
        { ...marked, [HOST]: "eu-south-1", AWS_REGION: "eu-west-3" },
        "production-selfhost",
      ),
    ).toBeNull();
    expect(
      activeSelfHostRegion(
        { ...marked, [HOST]: "eu-south-1", AWS_REGION: "me-central-1" },
        "production-selfhost",
      ),
    ).toBeNull();
  });

  it("ACA-3982 waves r6, r7: no region of the unsigned-region gate is a self-host region", () => {
    expect([...SELFHOST_REGIONS]).toEqual(["me-central-1", "eu-south-1"]);
    const gate = readFileSync(
      new URL("../../../../infra/selfhost/unsigned-regions.txt", import.meta.url),
      "utf8",
    )
      .split("\n")
      .filter((l) => l !== "" && !l.startsWith("#"));
    expect(gate).toEqual(expect.arrayContaining(["eu-west-3", "me-south-1"]));
    for (const r of gate)
      expect((SELFHOST_REGIONS as readonly string[]).includes(r), r).toBe(false);
  });

  it("ACA-3982 waves r6, r7: me-south-1 and eu-west-3 are never active (fail closed)", () => {
    for (const r of ["me-south-1", "eu-west-3", " EU-WEST-3 "])
      for (const name of ["production-selfhost", "staging-selfhost"]) {
        expect(activeSelfHostRegion({ ...marked, [HOST]: r }, name), `${name} ${r}`).toBeNull();
        expect(
          activeSelfHostRegion({ ...marked, [HOST]: r, AWS_REGION: r.trim().toLowerCase() }, name),
          `${name} ${r} + AWS_REGION`,
        ).toBeNull();
      }
  });

  it("is null for staging's own place (not a self-host region of the CDK app)", () => {
    expect(
      activeSelfHostRegion({ ...marked, [HOST]: "eu-north-1" }, "staging-selfhost"),
    ).toBeNull();
  });

  it("is null off a self-host (Encore Cloud, local, a lookalike without the marker)", () => {
    for (const name of ["production", "production-aws", "staging-aws", "local", "selfhost-dev"])
      expect(
        activeSelfHostRegion({ [HOST]: "eu-south-1", AWS_REGION: "eu-south-1" }, name),
        name,
      ).toBeNull();
  });
});
