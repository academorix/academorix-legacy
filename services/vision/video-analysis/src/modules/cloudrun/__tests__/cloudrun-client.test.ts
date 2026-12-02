// Academorix file contract:
// Purpose: proves the Cloud Run client for the Doha CPU job and the EU / US GPU jobs: each job in its one region (me-central1 unless a GPU region is asked for exactly), one execution per run with the overrides it was given, executions of this job only (the project id or its configured number), Cloud Run's counters mapped to one state, failures mapped to stable codes, the US fallback only on a capacity refusal, errors that never carry a token or an override value, and the metadata token cached.
// Boundary: no network, no real project, no real token; pure (no Encore runtime), so plain vitest runs it.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { describe, expect, it } from "vitest";

import {
  checkCloudRunTargets,
  CLOUD_RUN_API,
  CLOUD_RUN_REGION,
  CloudRunError,
  executionRegion,
  executionView,
  FAKE_CLOUD_RUN_TARGET,
  FAKE_GPU_EU_TARGET,
  FAKE_GPU_US_TARGET,
  FakeCloudRunClient,
  failureCode,
  GPU_REGIONS,
  isCapacityRefusal,
  isExecutionOf,
  jobPath,
  metadataToken,
  RestCloudRunClient,
  withCapacityFallback,
  type CloudRunTarget,
  type FetchLike,
} from "../functions/cloudrun-client.function";

const T: CloudRunTarget = {
  project: "academorix-prod-doha",
  projectNumber: "123456789012",
  region: CLOUD_RUN_REGION,
  job: "academorix-video-worker-production",
};
const JOB = `projects/${T.project}/locations/me-central1/jobs/${T.job}`;
const EXEC = `${JOB}/executions/${T.job}-abc12`;
const TOKEN = "fake-oauth-token-for-tests";
const ENROL = "ab".repeat(32);

interface Seen {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: { overrides?: { timeout?: string } } | undefined;
}

/** A recording fetch that answers each call from a script. */
function fakeFetch(answer: (url: string, method: string) => Response) {
  const seen: Seen[] = [];
  const f: FetchLike = (url, init) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    seen.push({
      url,
      method: init?.method ?? "GET",
      headers,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return Promise.resolve(answer(url, init?.method ?? "GET"));
  };
  return { f, seen };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const client = (answer: (url: string, method: string) => Response) => {
  const { f, seen } = fakeFetch(answer);
  return { c: new RestCloudRunClient(T, () => Promise.resolve(TOKEN), f), seen };
};

describe("the job is in Doha only (ADR 0073)", () => {
  it("refuses any region but me-central1 and malformed names", () => {
    expect(checkCloudRunTargets({ production: T })).toEqual({ production: T });
    for (const region of ["me-central2", "europe-west1", "us-central1", "ME-CENTRAL1", ""])
      expect(() => checkCloudRunTargets({ production: { ...T, region } })).toThrow(/me-central1/);
    expect(() => checkCloudRunTargets({ p: { ...T, project: "Bad Project" } })).toThrow(
      /project id/,
    );
    expect(() => checkCloudRunTargets({ p: { ...T, job: "../other" } })).toThrow(/job name/);
    for (const projectNumber of ["", "12345", "1234567890123456789012", "academorix", "12a456789"])
      expect(() => checkCloudRunTargets({ p: { ...T, projectNumber } })).toThrow(/project number/);
    expect(
      () => new RestCloudRunClient({ ...T, region: "europe-west4" }, async () => ""),
    ).toThrow();
  });

  it("accepts an execution of this job only (project id or number), never another job or region", () => {
    expect(isExecutionOf(T, EXEC)).toBe(true);
    expect(isExecutionOf(T, EXEC.replace(T.project, "123456789012"))).toBe(true);
    // Only the configured project number: any other number is another project.
    expect(isExecutionOf(T, EXEC.replace(T.project, "999999999999"))).toBe(false);
    expect(
      isExecutionOf({ ...T, projectNumber: "" }, EXEC.replace(T.project, "123456789012")),
    ).toBe(false);
    expect(isExecutionOf(T, EXEC.replace(T.project, "someone-else"))).toBe(false);
    expect(isExecutionOf(T, EXEC.replace("me-central1", "europe-west1"))).toBe(false);
    expect(isExecutionOf(T, EXEC.replace(T.job, "other-job"))).toBe(false);
    expect(isExecutionOf(T, `${EXEC}/../../x`)).toBe(false);
    expect(isExecutionOf(T, "aws-job-1")).toBe(false);
  });
});

describe("the GPU jobs: the EU, and the US fallback (ADR 0073 addendum)", () => {
  it("a GPU job is accepted only in its own GPU region, asked for exactly", () => {
    const eu = FAKE_GPU_EU_TARGET;
    const us = FAKE_GPU_US_TARGET;
    expect(eu.region).toBe(GPU_REGIONS.eu);
    expect(us.region).toBe(GPU_REGIONS.us);
    expect(checkCloudRunTargets({ staging: eu }, GPU_REGIONS.eu)).toEqual({ staging: eu });
    expect(checkCloudRunTargets({ staging: us }, GPU_REGIONS.us)).toEqual({ staging: us });
    // The default is still Doha: a GPU target without its region asked for is refused.
    expect(() => checkCloudRunTargets({ staging: eu })).toThrow(/me-central1/);
    // One region per call: the EU check refuses the US job and the reverse.
    expect(() => checkCloudRunTargets({ staging: us }, GPU_REGIONS.eu)).toThrow(/europe-west4/);
    expect(() => checkCloudRunTargets({ staging: eu }, GPU_REGIONS.us)).toThrow(/us-central1/);
    // No region outside the three is ever allowed, even when asked for.
    for (const region of ["europe-west1", "asia-east1", "me-central2"])
      expect(() => checkCloudRunTargets({ s: { ...eu, region } }, region)).toThrow(/may not be/);
    expect(() => new RestCloudRunClient(eu, async () => "", fetch, GPU_REGIONS.eu)).not.toThrow();
    expect(() => new RestCloudRunClient(eu, async () => "", fetch, GPU_REGIONS.us)).toThrow();
  });

  it("an EU execution belongs to the EU job only, a US one to the US job only", () => {
    const euExec = `${jobPath(FAKE_GPU_EU_TARGET)}/executions/academorix-vision-gpu-x1`;
    const usExec = `${jobPath(FAKE_GPU_US_TARGET)}/executions/academorix-vision-gpu-x2`;
    expect(isExecutionOf(FAKE_GPU_EU_TARGET, euExec)).toBe(true);
    expect(isExecutionOf(FAKE_GPU_US_TARGET, euExec)).toBe(false);
    expect(isExecutionOf(FAKE_GPU_US_TARGET, usExec)).toBe(true);
    expect(isExecutionOf(FAKE_CLOUD_RUN_TARGET, euExec)).toBe(false);
    expect(executionRegion(euExec)).toBe("europe-west4");
    expect(executionRegion(usExec)).toBe("us-central1");
    expect(executionRegion("aws-job-1")).toBeNull();
    expect(executionRegion(null)).toBeNull();
  });

  it("the fake client runs the GPU job in its region", async () => {
    const fake = new FakeCloudRunClient(FAKE_GPU_EU_TARGET);
    const { execution } = await fake.runJob({ env: [], timeoutSeconds: 900 });
    expect(execution).toContain("/locations/europe-west4/jobs/academorix-vision-gpu/");
    expect(isExecutionOf(FAKE_GPU_EU_TARGET, execution)).toBe(true);
  });
});

describe("the US fallback answers a capacity refusal only", () => {
  const noCapacity = new CloudRunError("run", 429, "RESOURCE_EXHAUSTED");
  it("knows a capacity refusal from any other failure", () => {
    expect(isCapacityRefusal(noCapacity)).toBe(true);
    expect(isCapacityRefusal(new CloudRunError("run", 503, "RUN_FAILED"))).toBe(true);
    expect(isCapacityRefusal(new CloudRunError("run", 400, "UNAVAILABLE"))).toBe(true);
    expect(isCapacityRefusal(new CloudRunError("run", 403, "PERMISSION_DENIED"))).toBe(false);
    expect(isCapacityRefusal(new CloudRunError("run", 404, "NOT_FOUND"))).toBe(false);
    expect(isCapacityRefusal(new Error("boom"))).toBe(false);
  });

  it("runs on the EU job; on no capacity, on the US job when one is given", async () => {
    const seen: string[] = [];
    let fellBack = 0;
    const run = (t: string) => {
      seen.push(t);
      return t === "eu" ? Promise.reject(noCapacity) : Promise.resolve(`ran-${t}`);
    };
    await expect(withCapacityFallback("eu", "us", run, () => fellBack++)).resolves.toBe("ran-us");
    expect(seen).toEqual(["eu", "us"]);
    expect(fellBack).toBe(1);
  });

  it("without a fallback (the switch off) the refusal stands; other failures never fall back", async () => {
    await expect(withCapacityFallback("eu", null, () => Promise.reject(noCapacity))).rejects.toBe(
      noCapacity,
    );
    const denied = new CloudRunError("run", 403, "PERMISSION_DENIED");
    const seen: string[] = [];
    await expect(
      withCapacityFallback("eu", "us", (t) => {
        seen.push(t);
        return Promise.reject(denied);
      }),
    ).rejects.toBe(denied);
    expect(seen).toEqual(["eu"]);
    await expect(withCapacityFallback("eu", "us", (t) => Promise.resolve(t))).resolves.toBe("eu");
  });
});

describe("run, get, cancel", () => {
  it("runs one execution with task count 1, the timeout and the given environment only", async () => {
    const { c, seen } = client(() => json(200, { name: "operations/x", metadata: { name: EXEC } }));
    const env = [
      { name: "VIDEO_JOB_ID", value: "vjb_1" },
      { name: "VIDEO_ENROL_TOKEN", value: ENROL },
    ];
    expect(await c.runJob({ env, timeoutSeconds: 21_600 })).toEqual({ execution: EXEC });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      url: `${CLOUD_RUN_API}/${JOB}:run`,
      method: "POST",
      body: { overrides: { containerOverrides: [{ env }], taskCount: 1, timeout: "21600s" } },
    });
    expect(seen[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(seen[0]?.url).not.toContain(TOKEN);
  });

  it("clamps the timeout to Cloud Run's limits (1 minute to 7 days)", async () => {
    const { c, seen } = client(() => json(200, { metadata: { name: EXEC } }));
    await c.runJob({ env: [], timeoutSeconds: 5 });
    await c.runJob({ env: [], timeoutSeconds: 10 ** 9 });
    const timeouts = seen.map((s) => s.body?.overrides?.timeout);
    expect(timeouts).toEqual(["60s", "604800s"]);
  });

  it("refuses a run whose answer names no execution of this job", async () => {
    for (const metadata of [{}, { name: EXEC.replace(T.job, "other-job") }]) {
      const { c } = client(() => json(200, { metadata }));
      await expect(c.runJob({ env: [], timeoutSeconds: 900 })).rejects.toMatchObject({
        action: "run",
        reason: "NO_EXECUTION_NAME",
      });
    }
  });

  it("errors carry the action, status and Google's reason code only", async () => {
    const { c } = client(() =>
      json(403, { error: { status: "PERMISSION_DENIED", message: `denied for ${TOKEN}` } }),
    );
    const env = [{ name: "VIDEO_ENROL_TOKEN", value: ENROL }];
    const e = await c.runJob({ env, timeoutSeconds: 900 }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(CloudRunError);
    expect(e).toMatchObject({ action: "run", status: 403, reason: "PERMISSION_DENIED" });
    const text = e instanceof Error ? e.message : "";
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(ENROL);
    // A reason that is not an enum word is never copied.
    const odd = client(() => json(500, { error: { status: "<b>x</b>" } }));
    await expect(odd.c.runJob({ env: [], timeoutSeconds: 900 })).rejects.toMatchObject({
      reason: "RUN_FAILED",
    });
  });

  it("reads an execution of this job, null when it is gone; refuses any other name", async () => {
    const { c, seen } = client((url) =>
      url.endsWith("gone")
        ? json(404, {})
        : json(200, { name: EXEC, runningCount: 1, retriedCount: 1 }),
    );
    expect(await c.getExecution(EXEC)).toEqual({ name: EXEC, state: "running", retried: 1 });
    expect(seen[0]).toMatchObject({ url: `${CLOUD_RUN_API}/${EXEC}`, method: "GET" });
    expect(await c.getExecution(`${JOB}/executions/gone`)).toBeNull();
    await expect(
      c.getExecution("projects/x/locations/europe-west1/jobs/j/executions/e"),
    ).rejects.toMatchObject({
      reason: "NOT_THIS_JOB",
    });
    expect(seen).toHaveLength(2);
  });

  it("cancels an execution; already gone or finished is not an error", async () => {
    let status = 200;
    const { c, seen } = client(() => json(status, {}));
    await c.cancelExecution(EXEC);
    expect(seen[0]).toMatchObject({ url: `${CLOUD_RUN_API}/${EXEC}:cancel`, method: "POST" });
    for (status of [404, 409]) await c.cancelExecution(EXEC);
    status = 500;
    await expect(c.cancelExecution(EXEC)).rejects.toMatchObject({ action: "cancel", status: 500 });
    await expect(c.cancelExecution("aws-job-1")).rejects.toMatchObject({ reason: "NOT_THIS_JOB" });
  });
});

describe("Cloud Run's counters -> one state", () => {
  const done = "2026-11-27T12:00:00Z";
  it("maps pending, running, succeeded, failed and cancelled", () => {
    expect(executionView({ name: EXEC }).state).toBe("pending");
    expect(executionView({ runningCount: 1 }).state).toBe("running");
    expect(executionView({ succeededCount: 1, completionTime: done }).state).toBe("succeeded");
    expect(executionView({ failedCount: 1, completionTime: done }).state).toBe("failed");
    // Finished without a success counts as failed; a cancellation wins over everything.
    expect(executionView({ completionTime: done }).state).toBe("failed");
    expect(executionView({ cancelledCount: 1, runningCount: 1 }).state).toBe("cancelled");
    expect(executionView({ retriedCount: 2, runningCount: 1 }).retried).toBe(2);
    expect(executionView({ retriedCount: -3 }).retried).toBe(0);
  });

  it("keeps Cloud Run's reason only as an enum word, and maps failures to stable codes", () => {
    const failed = executionView({
      failedCount: 1,
      completionTime: done,
      conditions: [{ type: "Completed", executionReason: "NON_ZERO_EXIT_CODE" }],
    });
    expect(failed.reason).toBe("NON_ZERO_EXIT_CODE");
    expect(failureCode(failed)).toBe("worker_failed");
    expect(failureCode({ ...failed, reason: "TASK_TIMEOUT" })).toBe("timeout");
    expect(failureCode(executionView({ cancelledCount: 1 }))).toBe("cancelled");
    const odd = executionView({
      completionTime: done,
      conditions: [{ type: "Completed", reason: "task failed: see /tmp/x" }],
    });
    expect(odd.reason).toBeUndefined();
  });
});

describe("the runtime identity", () => {
  it("asks the metadata server once and keeps the token until a minute before it expires", async () => {
    let now = 1_000_000;
    let calls = 0;
    const f: FetchLike = (url, init) => {
      calls++;
      expect(url).toContain("metadata.google.internal");
      expect(new Headers(init?.headers).get("Metadata-Flavor")).toBe("Google");
      return Promise.resolve(json(200, { access_token: `t${calls}`, expires_in: 3600 }));
    };
    const token = metadataToken(f, () => now);
    expect(await token()).toBe("t1");
    now += 3500 * 1000;
    expect(await token()).toBe("t1");
    now += 60 * 1000;
    expect(await token()).toBe("t2");
    expect(calls).toBe(2);
  });

  it("fails closed without a token", async () => {
    const empty: FetchLike = () => Promise.resolve(json(200, {}));
    await expect(metadataToken(empty)()).rejects.toMatchObject({
      reason: "METADATA_TOKEN_MISSING",
    });
    const down: FetchLike = () => Promise.resolve(json(500, {}));
    await expect(metadataToken(down)()).rejects.toMatchObject({ status: 500 });
  });
});

describe("the fake client (for the service's tests)", () => {
  it("records runs, scripts states, and cancels", async () => {
    const fake = new FakeCloudRunClient();
    const { execution } = await fake.runJob({
      env: [{ name: "VIDEO_JOB_ID", value: "vjb_1" }],
      timeoutSeconds: 900,
    });
    expect(isExecutionOf(FAKE_CLOUD_RUN_TARGET, execution)).toBe(true);
    expect(execution.startsWith(jobPath(FAKE_CLOUD_RUN_TARGET))).toBe(true);
    expect(fake.envOf(0)).toEqual({ VIDEO_JOB_ID: "vjb_1" });
    expect(await fake.getExecution(execution)).toMatchObject({ state: "pending", retried: 0 });
    fake.setState(execution, "running", 1);
    expect(await fake.getExecution(execution)).toMatchObject({ state: "running", retried: 1 });
    await fake.cancelExecution(execution);
    expect(await fake.getExecution(execution)).toMatchObject({ state: "cancelled" });
    fake.failRun = true;
    await expect(fake.runJob({ env: [], timeoutSeconds: 900 })).rejects.toBeInstanceOf(
      CloudRunError,
    );
  });
});
