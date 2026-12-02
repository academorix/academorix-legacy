/*
 * ACA-2928 wave 3: the app shows its full-screen state against an API that is down or in
 * maintenance, never a crash, a blank page or the sign-in screen. Done-when line: "The mobile app
 * shows the screen when the API is down."
 *
 * The chain is the app's own, end to end in node: the failed cold-start read → `bootFailure`
 * (session-boot.function.ts, as session.tsx uses it) → the root screen; the edge's status file
 * (`/_status.json`, ACA-2938) → `readStatusFile` → `holdStatusFile` → `statusView` → the root
 * screen; the remote config's maintenance (spec 042) → the root screen. `rootScreen` is what
 * `src/app/_layout.tsx` renders.
 */
import { MaintenanceError, type UpdateDecision } from "@academorix/api";
import { HttpApiError, toApiError } from "@academorix/api/http";
import { STATUS_URL } from "@academorix/domain";
import { IdentityError } from "@academorix/identity";
import { describe, expect, it } from "vitest";

import type { Status } from "@/src/components/session/session";

import { rootScreen, type RootScreenInput } from "../root-screen.function";
import { bootFailure } from "../session-boot.function";
import {
  holdStatusFile,
  readStatusFile,
  STATUS_HOLD_EMPTY,
  STATUS_HOLD_FAILED_READS,
  statusView,
  type StatusFetch,
  type StatusHold,
  type StatusView,
} from "../status-file.function";

const NOW = Date.parse("2026-12-02T20:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

/** What session.tsx's cold start settles on when the session read throws `e`. */
const bootStatus = (e: unknown): Status =>
  bootFailure(e) === "unreachable" ? "unreachable" : "signedOut";

const NONE: StatusView = { kind: "none" };

/** A root input with everything fine; each case changes what it tests. */
const input = (over: Partial<RootScreenInput> = {}): RootScreenInput => ({
  ready: true,
  configError: false,
  session: "signedIn",
  gate: { decision: "none", maintenance: null },
  statusView: NONE,
  ...over,
});

/** The status file the edge answers while maintenance is under way. */
const RUNNING = {
  v: 1,
  state: "maintenance",
  phase: "running",
  title: "Academorix: Scheduled maintenance on Wednesday 2 December 2026",
  start: iso(NOW - 600_000),
  end: iso(NOW + 3_600_000),
  url: `${STATUS_URL}/maintenance/9`,
  id: "maintenance/9",
  checkedAt: iso(NOW - 30_000),
};

const answers =
  (body: unknown): StatusFetch =>
  async () => ({ ok: true, status: 200, json: async () => body });

/** The edge's outage page or a dead API: a 503 with an HTML body (not JSON). */
const outage503: StatusFetch = async () => ({
  ok: false,
  status: 503,
  json: async () => {
    throw new SyntaxError("Unexpected token '<'");
  },
});

const noConnection: StatusFetch = async () => {
  throw new TypeError("Network request failed");
};

const read = (fetch: StatusFetch) =>
  readStatusFile({ fetch, url: "https://console.academorix.com/_status.json", now: () => NOW });

/** One status-file read folded into the hold, as useStatusFile does, and the view it gives. */
async function afterRead(prev: StatusHold, fetch: StatusFetch) {
  const hold = holdStatusFile(prev, await read(fetch));
  return { hold, view: statusView(hold.file, null) };
}

describe("the API is down at cold start (ACA-2949 can't-reach, the full screen)", () => {
  const down: [string, unknown][] = [
    ["no connection", toApiError(new TypeError("Network request failed"))],
    [
      "the API answers 503 (the edge's outage page)",
      new HttpApiError("unavailable", "Service Unavailable", [], "unavailable", 503),
    ],
    [
      "an internal error (500)",
      new HttpApiError("unavailable", "Internal Server Error", [], "internal", 500),
    ],
    [
      "the identity server cannot be reached",
      new IdentityError("network", "Network request failed"),
    ],
    ["the identity server answers 503", new IdentityError("unknown", "Service Unavailable")],
    ["the client refuses for maintenance", new MaintenanceError(null)],
    ["an error nobody has seen yet", new Error("boom")],
  ];

  it.each(down)("%s: the full-screen can't-reach state, never sign-in or a blank", (_, e) => {
    const session = bootStatus(e);
    expect(session).toBe("unreachable");
    // The config and the status file can't be read either while everything is down.
    const screen = rootScreen(input({ session }));
    expect(screen).toEqual({ kind: "unreachable" });
  });

  it("only a real refusal goes to sign-in (the stack), so the outage never signs anyone out", () => {
    const session = bootStatus(new IdentityError("unauthenticated"));
    expect(session).toBe("signedOut");
    expect(rootScreen(input({ session })).kind).toBe("app");
  });
});

describe("maintenance under way (the full-screen maintenance state)", () => {
  it("the edge's status file says maintenance is running: the maintenance screen with its end", async () => {
    const { view } = await afterRead(STATUS_HOLD_EMPTY, answers(RUNNING));
    expect(view).toEqual({ kind: "maintenance", until: RUNNING.end });
    for (const session of ["signedIn", "signedOut"] as const)
      expect(rootScreen(input({ session, statusView: view }))).toEqual({
        kind: "maintenance",
        message: null,
        until: RUNNING.end,
      });
  });

  it("the edge's 503 outage page between reads keeps the maintenance screen up, then lets go", async () => {
    let { hold, view } = await afterRead(STATUS_HOLD_EMPTY, answers(RUNNING));
    for (let i = 0; i < STATUS_HOLD_FAILED_READS; i++) {
      ({ hold, view } = await afterRead(hold, i % 2 ? noConnection : outage503));
      expect(rootScreen(input({ statusView: view })).kind).toBe("maintenance");
    }
    ({ hold, view } = await afterRead(hold, outage503));
    expect(rootScreen(input({ statusView: view })).kind).toBe("app");
  });

  it("a 503 or no connection alone never makes up a maintenance screen", async () => {
    for (const fetch of [outage503, noConnection]) {
      const { view } = await afterRead(STATUS_HOLD_EMPTY, fetch);
      expect(view).toEqual(NONE);
      expect(rootScreen(input({ statusView: view })).kind).toBe("app");
    }
  });

  it("the remote config says maintenance: the maintenance screen with the operator's message", () => {
    const maintenance = { message: "Back at 22:00", until: iso(NOW + 7_200_000) };
    expect(rootScreen(input({ gate: { decision: "none", maintenance } }))).toEqual({
      kind: "maintenance",
      ...maintenance,
    });
    // The config wins over the status file (the root layout's order).
    expect(
      rootScreen(
        input({
          gate: { decision: "notice", maintenance },
          statusView: { kind: "maintenance", until: null },
        }),
      ),
    ).toEqual({ kind: "maintenance", ...maintenance });
  });
});

describe("the root layout's order, and never a blank once ready", () => {
  it("keeps the launch screen only while loading; a missing backend says so", () => {
    expect(rootScreen(input({ ready: false })).kind).toBe("launch");
    expect(rootScreen(input({ ready: false, configError: true })).kind).toBe("launch");
    expect(rootScreen(input({ configError: true })).kind).toBe("notConfigured");
  });

  it("can't-reach comes before force-update and maintenance; force-update before maintenance", () => {
    const maintenance = { message: null, until: null };
    const running: StatusView = { kind: "maintenance", until: null };
    expect(
      rootScreen(
        input({
          session: "unreachable",
          gate: { decision: "force", maintenance },
          statusView: running,
        }),
      ).kind,
    ).toBe("unreachable");
    expect(
      rootScreen(input({ gate: { decision: "force", maintenance }, statusView: running })).kind,
    ).toBe("update");
  });

  it("every settled combination renders a screen (never the launch screen once ready)", () => {
    const sessions: Status[] = ["signedIn", "signedOut", "unreachable"];
    const decisions: UpdateDecision[] = ["none", "notice", "force"];
    const gates = [null, { message: null, until: null }];
    const views: StatusView[] = [NONE, { kind: "maintenance", until: null }];
    for (const session of sessions)
      for (const decision of decisions)
        for (const maintenance of gates)
          for (const view of views) {
            const kind = rootScreen(
              input({ session, gate: { decision, maintenance }, statusView: view }),
            ).kind;
            const expected =
              session === "unreachable"
                ? "unreachable"
                : decision === "force"
                  ? "update"
                  : maintenance || view.kind === "maintenance"
                    ? "maintenance"
                    : "app";
            expect(kind).not.toBe("launch");
            expect(kind).toBe(expected);
          }
  });
});
