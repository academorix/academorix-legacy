import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { createIntentKey, isApiError, isCancelled } from "../index";
import {
  downloadExport,
  exportReducer,
  initialExportState,
  pollDelayMs,
  runExport,
  type ExportEvent,
  type ExportPhase,
  type ExportState,
} from "../core/react/export-job";

/*
 * The export a screen runs, at the level of pure functions: the poll's delay, the reducer of its
 * phases, and `runExport` / `downloadExport` over the fixture's jobs.
 */

async function make(extra: { exportMaxRows?: number } = {}) {
  const clock = { at: Date.parse("2026-11-14T12:00:00Z") };
  const api = createFixtureOversightApi({
    latencyMs: 0,
    authorityId: "auth_nysa",
    clock: () => clock.at,
    ...extra,
  });
  const o = (await api.demo!.listDemoOfficials()).find((x) => x.role === "chairman")!;
  await api.demo!.signInAs({ officialId: o.id, idempotencyKey: "export-hook-in" });
  const events: ExportEvent[] = [];
  const waits: number[] = [];
  let state: ExportState = initialExportState;
  return {
    api,
    events,
    waits,
    get state() {
      return state;
    },
    dispatch: (e: ExportEvent) => {
      events.push(e);
      state = exportReducer(state, e);
    },
    wait: async (ms: number) => {
      waits.push(ms);
      clock.at += ms;
    },
    phases: () => {
      const seen: ExportPhase[] = [];
      let s = initialExportState;
      for (const e of events) {
        s = exportReducer(s, e);
        if (seen.at(-1) !== s.phase) seen.push(s.phase);
      }
      return seen;
    },
  };
}

describe("the poll's delay", () => {
  it("backs off 1 s, 2 s, 4 s up to 10 s, and never waits less than the server said", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((n) => pollDelayMs(n))).toEqual([
      1000, 2000, 4000, 8000, 10_000, 10_000, 10_000,
    ]);
    expect(pollDelayMs(0, 30)).toBe(30_000);
    expect(pollDelayMs(3, 2)).toBe(8000);
  });
});

describe("the export reducer", () => {
  const job = (state: string, reason?: string) =>
    ({
      exportId: "e",
      surface: "export_bands",
      format: "csv",
      state,
      reason,
      requestedAt: "",
      suppression: null,
      etag: "x",
    }) as never;

  it("maps a job's state to a phase, with the reason of a failed one", () => {
    const at = (state: string, reason?: string) =>
      exportReducer(initialExportState, { type: "job", job: job(state, reason) });
    expect(at("queued").phase).toBe("waiting");
    expect(at("running").phase).toBe("waiting");
    expect(at("ready").phase).toBe("ready");
    expect(at("failed", "too_many_rows")).toMatchObject({
      phase: "failed",
      reason: "too_many_rows",
    });
    expect(at("cancelled").phase).toBe("cancelled");
    expect(at("expired").phase).toBe("expired");
    expect(exportReducer(at("ready"), { type: "reset" })).toEqual(initialExportState);
  });
});

describe("runExport", () => {
  it("requests, polls on the server's hint and the backoff, and stops at ready", async () => {
    const t = await make();
    const job = await runExport(
      t.api,
      { surface: "export_register", format: "csv" },
      createIntentKey(),
      { dispatch: t.dispatch, wait: t.wait },
    );
    expect(job.state).toBe("ready");
    expect(t.phases()).toEqual(["requesting", "waiting", "ready"]);
    // The first wait is the server's hint (the job needs two seconds), never less than the backoff.
    expect(t.waits[0]).toBe(2000);
    expect(t.waits.length).toBeGreaterThanOrEqual(1);
    expect(t.state.job?.file?.name).toMatch(/^register-\d{8}\.csv$/);
  });

  it("downloads the ready file as a blob of the size the job says", async () => {
    const t = await make();
    const job = await runExport(
      t.api,
      { surface: "export_bands", format: "csv" },
      createIntentKey(),
      { dispatch: t.dispatch, wait: t.wait },
    );
    const { blob, download } = await downloadExport(t.api, job);
    expect(blob.size).toBe(job.file!.size);
    expect(download.fileName).toBe(job.file!.name);
    expect(blob.type).toContain("text/csv");
  });

  it("ends in the failed phase, with the job's reason, when the job fails", async () => {
    const t = await make({ exportMaxRows: 1 });
    const job = await runExport(
      t.api,
      { surface: "export_register", format: "csv" },
      createIntentKey(),
      { dispatch: t.dispatch, wait: t.wait },
    );
    expect(job.state).toBe("failed");
    expect(t.state).toMatchObject({ phase: "failed", reason: "too_many_rows" });
  });

  it("rejects with the refusal of a request and shows its reason", async () => {
    const t = await make();
    const error = await runExport(
      t.api,
      { surface: "export_register", format: "xlsx" },
      createIntentKey(),
      { dispatch: t.dispatch, wait: t.wait },
    ).catch((e: unknown) => e);
    expect(isApiError(error, "invalid_argument")).toBe(true);
    expect(t.state).toMatchObject({ phase: "failed", reason: "unsupported_format" });
  });

  it("is cancelled by its signal while it waits, and a retry under the same intent makes no second job", async () => {
    const t = await make();
    const intent = createIntentKey();
    const controller = new AbortController();
    const first = await runExport(t.api, { surface: "export_bands", format: "csv" }, intent, {
      dispatch: t.dispatch,
      signal: controller.signal,
      wait: async () => controller.abort(),
    }).catch((e: unknown) => e);
    expect(isCancelled(first)).toBe(true);
    expect(t.state.phase).toBe("cancelled");
    const requested = t.state.job!.exportId;
    const again = await runExport(t.api, { surface: "export_bands", format: "csv" }, intent, {
      dispatch: t.dispatch,
      wait: t.wait,
    });
    expect(again.exportId).toBe(requested);
    expect(again.state).toBe("ready");
    expect(
      (await t.api.listReportExports()).items.filter((i) => i.exportId === requested),
    ).toHaveLength(1);
  });
});
