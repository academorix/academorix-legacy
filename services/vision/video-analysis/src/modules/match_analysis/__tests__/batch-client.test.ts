import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  AwsCallError,
  runtimeCredentials,
  SigV4BatchClient,
  type AwsCredentials,
  type FetchLike,
} from "../functions/batch-client.function";
import {
  batchTargetFor,
  SUPERSEDED_BATCH_REGION,
  VIDEO_GPU_REGION,
} from "../services/batch-config.service";
import { GPU_REGIONS } from "../../cloudrun/functions/cloudrun-client.function";
import { attemptSeconds, deadlineFor } from "../functions/batch-plan.function";

/*
 * The SigV4 Batch client with the network faked (ADR 0045): it assumes the submit role from the
 * service's own runtime role (same account, no static keys), signs Batch calls with the assumed
 * session, caches it, and names the GPU stack's queue and definition. No identity → refused.
 */

const target = batchTargetFor("staging")!;
const source: AwsCredentials = {
  accessKeyId: "ASIASOURCEEXAMPLE",
  secretAccessKey: "source-secret",
  sessionToken: "source-token",
};

const stsXml = (inner: string) => `<Response><Result>${inner}</Result></Response>`;

function fakeAws() {
  const calls: { url: string; init: RequestInit; body: string }[] = [];
  const send: FetchLike = (url, init = {}) => {
    const body = String(init.body ?? "");
    calls.push({ url, init, body });
    if (url.startsWith("https://sts.")) {
      const action = new URLSearchParams(body).get("Action");
      if (action === "GetCallerIdentity")
        return Promise.resolve(
          new Response(
            stsXml(
              "<Account>123456789012</Account><Arn>arn:aws:sts::123456789012:assumed-role/encore-video/x</Arn>",
            ),
          ),
        );
      return Promise.resolve(
        new Response(
          stsXml(
            `<Credentials><AccessKeyId>ASIAASSUMED</AccessKeyId><SecretAccessKey>assumed-secret</SecretAccessKey><SessionToken>assumed-token</SessionToken><Expiration>${new Date(Date.now() + 900_000).toISOString()}</Expiration></Credentials>`,
          ),
        ),
      );
    }
    if (url.endsWith("/v1/submitjob")) return Promise.resolve(Response.json({ jobId: "aws-1" }));
    if (url.endsWith("/v1/describejobs"))
      return Promise.resolve(
        Response.json({
          jobs: [
            {
              jobId: "aws-1",
              status: "RUNNING",
              jobQueue: "q",
              extra: 1,
              attempts: [{ statusReason: "Host EC2 (instance i-1) terminated." }],
            },
          ],
        }),
      );
    if (url.endsWith("/v1/terminatejob")) return Promise.resolve(Response.json({}));
    return Promise.resolve(new Response("{}", { status: 404 }));
  };
  return { calls, send };
}

const headerOf = (init: RequestInit, name: string) =>
  (init.headers as Record<string, string>)[name];

describe("SigV4BatchClient", () => {
  it("names this environment's GPU stack", () => {
    expect(target).toEqual({
      region: "me-central-1",
      jobQueue: "academorix-video-staging",
      jobDefinition: "academorix-video-worker-staging",
      submitRoleName: "academorix-video-submit-staging",
    });
    expect(batchTargetFor("production")!.jobQueue).toBe("academorix-video-production");
    expect(batchTargetFor("local")).toBeNull();
    expect(batchTargetFor("test")).toBeNull();
  });

  it("ACA-3982 wave r6: no Batch target on a self-host, whatever the environment", () => {
    for (const env of ["staging", "production", "local", "test"] as const)
      expect(batchTargetFor(env, true), env).toBeNull();
    expect(batchTargetFor("production", false)?.region).toBe(SUPERSEDED_BATCH_REGION);
  });

  it("batchRuntime passes runningSelfHosted to batchTargetFor (never the hard-coded region on a self-host)", () => {
    const src = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../services/batch-config.service.ts"),
      "utf8",
    );
    expect(src).toMatch(
      /batchTargetFor\(\s*selectEnvName\(appMeta\(\)\.environment\),\s*runningSelfHosted\(/,
    );
  });

  it("assumes the submit role in its own account and signs Batch calls with that session", async () => {
    const aws = fakeAws();
    const c = new SigV4BatchClient(target, () => Promise.resolve(source), aws.send);
    const r = await c.submitJob({
      jobName: "vjb-1",
      jobQueue: target.jobQueue,
      jobDefinition: target.jobDefinition,
      attemptDurationSeconds: 5400,
      environment: [{ name: "VIDEO_JOB_ID", value: "vjb_1" }],
      tags: { app: "academorix" },
    });
    expect(r.jobId).toBe("aws-1");
    const [who, assume, submit] = aws.calls;
    expect(who!.url).toBe("https://sts.me-central-1.amazonaws.com/");
    expect(headerOf(who!.init, "x-amz-security-token")).toBe("source-token");
    const p = new URLSearchParams(assume!.body);
    expect(p.get("Action")).toBe("AssumeRole");
    expect(p.get("RoleArn")).toBe("arn:aws:iam::123456789012:role/academorix-video-submit-staging");
    expect(p.get("DurationSeconds")).toBe("900");
    expect(submit!.url).toBe("https://batch.me-central-1.amazonaws.com/v1/submitjob");
    expect(headerOf(submit!.init, "x-amz-security-token")).toBe("assumed-token");
    expect(headerOf(submit!.init, "authorization")).toMatch(
      /^AWS4-HMAC-SHA256 Credential=ASIAASSUMED\/\d{8}\/me-central-1\/batch\/aws4_request, ?SignedHeaders=content-type;host;x-amz-date;x-amz-security-token, ?Signature=[0-9a-f]{64}$/,
    );
    expect(JSON.parse(submit!.body)).toEqual({
      jobName: "vjb-1",
      jobQueue: "academorix-video-staging",
      jobDefinition: "academorix-video-worker-staging",
      timeout: { attemptDurationSeconds: 5400 },
      containerOverrides: { environment: [{ name: "VIDEO_JOB_ID", value: "vjb_1" }] },
      tags: { app: "academorix" },
      propagateTags: true,
    });
    // The assumed session is cached: two more calls, no more STS.
    expect(await c.describeJobs(["aws-1"])).toEqual([
      { jobId: "aws-1", status: "RUNNING", statusReason: undefined, attemptsEnded: 1 },
    ]);
    await c.terminateJob("aws-1", "Academorix: deadline passed");
    expect(aws.calls.filter((x) => x.url.startsWith("https://sts.")).length).toBe(2);
    expect(JSON.parse(aws.calls.at(-1)!.body)).toEqual({
      jobId: "aws-1",
      reason: "Academorix: deadline passed",
    });
  });

  it("refuses without a runtime identity, and reports AWS errors by type only", async () => {
    const none = new SigV4BatchClient(target, () => Promise.resolve(null), fakeAws().send);
    await expect(none.describeJobs(["x"])).rejects.toMatchObject({
      action: "Credentials",
      type: "no_runtime_identity",
    });
    const aws = fakeAws();
    const failing: FetchLike = (url, init) =>
      url.includes("batch.")
        ? Promise.resolve(
            Response.json(
              { __type: "ClientException", message: "queue not found" },
              { status: 400 },
            ),
          )
        : aws.send(url, init);
    const c = new SigV4BatchClient(target, () => Promise.resolve(source), failing);
    const e = await c.describeJobs(["x"]).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(AwsCallError);
    expect((e as AwsCallError).message).toBe("aws DescribeJobs failed: 400 ClientException");
  });
});

describe("runtimeCredentials", () => {
  it("reads ECS task credentials, or answers null with no workload identity", async () => {
    const seen: string[] = [];
    const send: FetchLike = (url) => {
      seen.push(url);
      return Promise.resolve(
        Response.json({
          AccessKeyId: "ASIATASK",
          SecretAccessKey: "s",
          Token: "t",
          Expiration: "2030-01-01T00:00:00Z",
        }),
      );
    };
    const c = await runtimeCredentials(
      { AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: "/v2/credentials/abc" },
      send,
      "me-central-1",
    );
    expect(seen).toEqual(["http://169.254.170.2/v2/credentials/abc"]);
    expect(c).toMatchObject({ accessKeyId: "ASIATASK", sessionToken: "t" });
    expect(await runtimeCredentials({}, send, "me-central-1")).toBeNull();
  });
});

describe("timeouts", () => {
  it("an attempt gets about 3x the video, the deadline adds the queue and one retry", () => {
    expect(attemptSeconds(5400)).toBe(16_200);
    expect(attemptSeconds(60)).toBe(900);
    expect(attemptSeconds(null)).toBe(21_600); // unknown length: one full 2-hour video
    const now = new Date("2026-11-12T00:00:00Z");
    expect(deadlineFor(now, 5400).toISOString()).toBe("2026-11-12T11:00:00.000Z");
  });
});

describe("VIDEO_GPU_REGION is the infrastructure's GPU region (ACA-2506)", () => {
  it("equals gpu_region in infra/gcp-vision (both tfvars, the only value allowed) and GPU_REGIONS.eu", () => {
    const infra = join(
      dirname(fileURLToPath(import.meta.url)),
      "../../../../../../../infra/gcp-vision",
    );
    const value = (rel: string, re: RegExp) => re.exec(readFileSync(join(infra, rel), "utf8"))?.[1];
    for (const env of ["staging", "production"])
      expect([env, value(`envs/${env}.tfvars`, /^gpu_region\s*=\s*"([^"]*)"\s*$/m)]).toEqual([
        env,
        VIDEO_GPU_REGION,
      ]);
    expect(value("variables.tf", /condition\s*=\s*var\.gpu_region\s*==\s*"([^"]*)"/)).toBe(
      VIDEO_GPU_REGION,
    );
    expect(VIDEO_GPU_REGION).toBe(GPU_REGIONS.eu);
    expect(VIDEO_GPU_REGION).toBe("europe-west4");
  });

  it("the refused AWS Batch seam keeps its own AWS region, never the GPU region", () => {
    expect(batchTargetFor("staging")?.region).toBe(SUPERSEDED_BATCH_REGION);
    expect(SUPERSEDED_BATCH_REGION).not.toBe(VIDEO_GPU_REGION);
  });
});
