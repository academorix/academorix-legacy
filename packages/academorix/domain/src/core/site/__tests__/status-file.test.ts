import { describe, expect, it } from "vitest";

import {
  parseStatusFile,
  STATUS_FILE_PATH,
  STATUS_URL,
  statusBanner,
  statusDismissKey,
  statusFileUrl,
  statusLine,
  statusSecondary,
  statusTitleLanguage,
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

const asFile = (v: unknown) => parseStatusFile(v) as StatusFile;

describe("statusLine: the localised line comes first (ACA-2938 bb3)", () => {
  it("an incident reads as investigating, all services, while the file is version 1", () => {
    expect(statusLine(asFile(incident))).toEqual({
      stage: "investigating",
      affected: "all",
      start: "2026-11-30T18:00:00.000Z",
      end: null,
    });
  });

  it("maintenance reads as its phase, with the window for {date}, {start} and {end}", () => {
    const window = { start: "2026-12-06T02:00:00.000Z", end: "2026-12-06T04:00:00.000Z" };
    expect(statusLine(asFile({ ...planned, ...window }))).toEqual({
      stage: "maintenanceSoon",
      affected: "all",
      ...window,
    });
    expect(statusLine(asFile({ ...running, ...window }))?.stage).toBe("maintenanceRunning");
  });

  it("operational or no file asks for no line", () => {
    expect(statusLine(null)).toBeNull();
    expect(
      statusLine(asFile({ v: 1, state: "operational", phase: null, url: STATUS_URL })),
    ).toBeNull();
  });
});

describe("statusSecondary: the posted title only in its own language (ACA-2938 bb3)", () => {
  const POST = `${STATUS_URL}/incident/481207`;
  const EN = "Academorix: We are investigating a problem with sign-in";
  const AR = "أكاديموريكس: نتحقق من مشكلة في تسجيل الدخول";

  it("reads a title's language from its script, without the product's name", () => {
    expect(statusTitleLanguage(EN)).toBe("en");
    expect(statusTitleLanguage(AR)).toBe("ar");
    // the templates' {product} lead is Latin in both languages
    expect(statusTitleLanguage("Academorix: نتحقق من مشكلة في تسجيل الدخول")).toBe("ar");
    expect(statusTitleLanguage(`${EN} / ${AR}`)).toBeNull();
    expect(statusTitleLanguage("Academorix: 2026")).toBeNull();
    expect(statusTitleLanguage(null)).toBeNull();
  });

  it("the post carries the screen's language: the title shows", () => {
    expect(statusSecondary({ title: EN, url: POST }, "en")).toEqual({
      kind: "title",
      title: EN,
      lang: "en",
    });
    expect(statusSecondary({ title: AR, url: POST }, "ar")).toEqual({
      kind: "title",
      title: AR,
      lang: "ar",
    });
    expect(statusSecondary({ title: AR, url: POST }, "ar-AE").kind).toBe("title");
  });

  it("an Arabic title writes the product أكاديموريكس, never the Latin name", () => {
    const posted = "Academorix: نتحقق من مشكلة في تسجيل الدخول";
    const s = statusSecondary({ title: posted, url: POST }, "ar");
    expect(s).toEqual({ kind: "title", title: AR, lang: "ar" });
    expect(s.kind === "title" && /[A-Za-z]/.test(s.title)).toBe(false);
  });

  it("the post lacks the screen's language: no title, the link to the post instead", () => {
    // an English post on an Arabic screen never shows its Latin title
    expect(statusSecondary({ title: EN, url: POST }, "ar")).toEqual({ kind: "details", url: POST });
    // the templates are approved in English and Arabic only: every other screen links
    for (const lang of ["fr", "de", "ur", "fa", "zh-Hans", "pt-BR"])
      expect(statusSecondary({ title: EN, url: POST }, lang)).toEqual({
        kind: "details",
        url: POST,
      });
    expect(statusSecondary({ title: AR, url: POST }, "en")).toEqual({ kind: "details", url: POST });
  });

  it("a mixed or missing title links to the post on every screen", () => {
    expect(statusSecondary({ title: `${EN} / ${AR}`, url: POST }, "en").kind).toBe("details");
    expect(statusSecondary({ title: null, url: POST }, "en")).toEqual({
      kind: "details",
      url: POST,
    });
    expect(statusSecondary({ title: null, url: STATUS_URL }, "ar")).toEqual({
      kind: "details",
      url: STATUS_URL,
    });
  });
});
