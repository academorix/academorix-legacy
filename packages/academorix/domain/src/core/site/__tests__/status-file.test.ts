import { describe, expect, it } from "vitest";

import {
  parseStatusFile,
  STATUS_FILE_PATH,
  STATUS_URL,
  statusBanner,
  statusDismissKey,
  statusFileUrl,
  type StatusFile,
} from "../status-file";

const base = {
  v: 1,
  title: "Academorix: We are investigating a problem with sign-in",
  start: "2026-11-30T18:00:00.000Z",
  end: null,
  url: `${STATUS_URL}/incident/1140656`,
  id: "incident/1140656",
  checkedAt: "2026-11-30T18:05:00.000Z",
};
const incident = { ...base, state: "incident", phase: null };
const planned = {
  ...base,
  state: "maintenance",
  phase: "planned",
  url: `${STATUS_URL}/maintenance/9`,
  id: "maintenance/9",
};
const running = { ...planned, phase: "running" };

describe("parseStatusFile (ACA-2938)", () => {
  it("reads the three states", () => {
    expect(parseStatusFile(incident)?.state).toBe("incident");
    expect(parseStatusFile(planned)?.phase).toBe("planned");
    expect(
      parseStatusFile({ v: 1, state: "operational", phase: null, url: STATUS_URL })?.state,
    ).toBe("operational");
  });

  it("is null for anything that is not a version-1 status file, never a throw", () => {
    for (const bad of [
      null,
      undefined,
      "",
      "<html>",
      42,
      [],
      {},
      { ...incident, v: 2 },
      { ...incident, state: "degraded" },
      { ...planned, phase: "later" },
    ])
      expect(parseStatusFile(bad)).toBeNull();
  });

  it("never hands on a link off the status page", () => {
    expect(parseStatusFile({ ...incident, url: "https://evil.example/x" })?.url).toBe(STATUS_URL);
    expect(parseStatusFile({ ...incident, url: "http://status.academorix.com/x" })?.url).toBe(
      STATUS_URL,
    );
    expect(parseStatusFile({ ...incident, url: "javascript:alert(1)" })?.url).toBe(STATUS_URL);
    expect(parseStatusFile(incident)?.url).toBe(`${STATUS_URL}/incident/1140656`);
  });

  it("keeps a title to 140 characters", () => {
    expect(parseStatusFile({ ...incident, title: "x".repeat(400) })?.title).toHaveLength(140);
  });
});

describe("statusBanner (ACA-2938)", () => {
  const file = (v: unknown) => parseStatusFile(v) as StatusFile;

  it("shows nothing when operational or unreadable", () => {
    expect(statusBanner(null, null)).toBeNull();
    expect(
      statusBanner(file({ v: 1, state: "operational", phase: null, url: STATUS_URL }), null),
    ).toBeNull();
  });

  it("picks the banner by state and phase", () => {
    expect(statusBanner(file(incident), null)?.kind).toBe("incident");
    expect(statusBanner(file(planned), null)?.kind).toBe("maintenancePlanned");
    expect(statusBanner(file(running), null)?.kind).toBe("maintenanceRunning");
    expect(statusBanner(file(incident), null)?.url).toBe(`${STATUS_URL}/incident/1140656`);
  });

  it("stays closed for the report it was closed on, and shows again when the state changes", () => {
    const closed = statusDismissKey(file(planned));
    expect(statusBanner(file(planned), closed)).toBeNull();
    // Maintenance to come started: another key, the banner is back.
    expect(statusBanner(file(running), closed)?.kind).toBe("maintenanceRunning");
    // Another report: back as well.
    expect(
      statusBanner(file({ ...incident, id: "incident/2" }), statusDismissKey(file(incident))),
    ).not.toBeNull();
  });
});

describe("statusFileUrl", () => {
  it("is the same-origin path on the given origin", () => {
    expect(statusFileUrl("https://console.academorix.com")).toBe(
      `https://console.academorix.com${STATUS_FILE_PATH}`,
    );
    expect(statusFileUrl("not a url")).toBeNull();
  });
});
