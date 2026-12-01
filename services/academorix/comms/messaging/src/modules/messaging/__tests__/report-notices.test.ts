import { deepLinkFor, defaultPreference, shouldDeliver } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { reportNotices } from "../functions/report-notices.function";

/*
 * NL11: a reported message tells only the people who oversee messages (the DSL rota), never the
 * reporter or the sender, in the inbox only; ids and a count, never the body or a name.
 */

const AT = "2026-11-11T10:00:00.000Z";
const base = {
  messageId: "msg_1",
  threadId: "thr_1",
  reports: 1,
  reporterUserId: "usr_mum",
  senderUserId: "usr_coach",
  overseerUserIds: ["usr_dsl", "usr_dsl", "usr_coach", "usr_mum"],
  at: AT,
};

describe("message reported notices", () => {
  it("reaches the overseers only: never the reporter, never the reported sender", () => {
    expect(reportNotices(base).map((i) => i.recipientUserId)).toEqual(["usr_dsl"]);
  });

  it("is an inbox pointer to the thread: in-app only (safety already pushes the concern)", () => {
    const [i] = reportNotices(base);
    expect(i).toMatchObject({
      category: "staff",
      kind: "message_reported",
      title: "Message reported",
      body: "A message was reported for review.",
      channels: ["in_app"],
      data: { reportId: "msg_1", threadId: "thr_1", reports: 1 },
    });
    const sent = shouldDeliver(i!, defaultPreference("usr_dsl"), new Date(AT), {
      pushPermitted: true,
    })
      .decisions.filter((d) => d.action === "send")
      .map((d) => d.channel);
    expect(sent).toEqual(["in_app"]);
    expect(deepLinkFor(i!)?.console).toBe("/messages?thread=thr_1");
  });

  it("carries no body, attachment, name, note or concern reference: ids and a count", () => {
    const s = JSON.stringify(reportNotices(base));
    for (const leak of ["usr_mum", "usr_coach", "SG-", "photo.jpg", "Dana", "see you at 6"])
      expect(s).not.toContain(leak);
    expect(Object.keys(reportNotices(base)[0]!.data).sort()).toEqual([
      "reportId",
      "reports",
      "threadId",
    ]);
  });

  it("a second reporter is a new notice; a retry of the same report is not", () => {
    const one = reportNotices(base)[0]!.dedupeKey;
    expect(reportNotices(base)[0]!.dedupeKey).toBe(one);
    expect(reportNotices({ ...base, reports: 2 })[0]!.dedupeKey).not.toBe(one);
  });
});
