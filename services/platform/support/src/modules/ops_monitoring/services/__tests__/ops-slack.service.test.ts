import { AUDIT_ACTIONS } from "@academorix/audit";
import { describe, expect, it } from "vitest";

import {
  OPS_PLATFORM_ROUTES,
  OPS_SLACK_ROUTES,
  opsPlatformMessage,
  opsSlackMessage,
} from "../ops-slack.service";

const base = {
  tenantId: "ten_01JQ",
  occurredAt: "2026-10-18T10:00:00.000Z",
  target: {
    type: "settings",
    id: "ten_01JQ:academy",
    label: "Falcons Academy",
    athleteId: null,
    eventId: null,
    parent: null,
  },
};

describe("ops slack (row 20.41)", () => {
  it("routes growth vs alerts and ignores everything else", () => {
    expect(
      opsSlackMessage({ ...base, action: "academy.created", changes: [] }, "prod")?.channel,
    ).toBe("#acx-growth");
    expect(
      opsSlackMessage({ ...base, action: "dispute.opened", changes: [] }, "prod")?.channel,
    ).toBe("#acx-alerts-prod");
    expect(opsSlackMessage({ ...base, action: "athlete.created", changes: [] }, "prod")).toBeNull();
  });

  it("carries ids and safe fields only — no label, slug or personal values", () => {
    const msg = opsSlackMessage(
      {
        ...base,
        action: "academy.created",
        changes: [
          { field: "slug", after: "falcons", class: "public" },
          { field: "plan", after: "trial", class: "public" },
          { field: "email", after: "a@b.c", class: "pii" },
        ],
      },
      "prod",
    );
    expect(msg?.text).toContain("ten_01JQ");
    expect(msg?.text).toContain("plan: trial");
    expect(msg?.text.toLowerCase()).not.toContain("falcons");
    expect(msg?.text).not.toContain("a@b.c");
  });

  it("shows before → after on a plan change", () => {
    const msg = opsSlackMessage(
      {
        ...base,
        action: "plan.changed",
        changes: [{ field: "plan", before: "starter", after: "pro", class: "public" }],
      },
      "prod",
    );
    expect(msg?.text).toContain("plan: starter → pro");
  });

  it("ACA-2929: a consistency repair reaches the alerts channel with its counts and nothing else", () => {
    const target = {
      type: "consistency_check",
      id: "safety-dsl-rota-check",
      label: null,
      athleteId: null,
      eventId: null,
      parent: null,
    };
    const rota = opsSlackMessage(
      {
        ...base,
        target,
        action: "consistency.dsl_rota_repaired",
        changes: [
          { field: "added", after: 1, class: "internal" },
          { field: "removed", after: 2, class: "internal" },
          { field: "userId", after: "usr_secret", class: "internal" },
        ],
      },
      "prod",
    );
    expect(rota?.channel).toBe("#acx-alerts-prod");
    expect(rota?.text).toContain("consistency_check safety-dsl-rota-check");
    expect(rota?.text).toContain("added: 1");
    expect(rota?.text).toContain("removed: 2");
    expect(rota?.text).not.toContain("usr_secret");
    const photos = opsSlackMessage(
      {
        ...base,
        target: { ...target, id: "tenancy-staff-photo-leavers" },
        action: "consistency.staff_photo_leavers_repaired",
        changes: [
          { field: "left", after: 3, class: "internal" },
          { field: "removed", after: 0, class: "internal" },
        ],
      },
      "prod",
    );
    expect(photos?.channel).toBe("#acx-alerts-prod");
    expect(photos?.text).toContain("left: 3");
  });

  it("ACA-3088: a concern in a branch with no lead reaches the alerts channel with a count only", () => {
    const m = opsSlackMessage(
      {
        ...base,
        target: {
          type: "safeguarding_case",
          id: "sgc_1",
          label: null,
          athleteId: null,
          eventId: null,
          parent: null,
        },
        action: "safeguarding_case.routed_to_root",
        changes: [
          { field: "rootLeads", after: 2, class: "internal" },
          { field: "summary", after: "a child's words", class: "special" },
        ],
      },
      "prod",
    );
    expect(m?.channel).toBe("#acx-alerts-prod");
    expect(m?.text).toContain("safeguarding_case sgc_1");
    expect(m?.text).toContain("rootLeads: 2");
    expect(m?.text).not.toContain("child");
  });

  it("ACA-3088 s4: open concerns no lead covers reach the alerts channel as a count only", () => {
    const m = opsSlackMessage(
      {
        ...base,
        target: {
          type: "consistency_check",
          id: "safety-no-lead-reminder",
          label: null,
          athleteId: null,
          eventId: null,
          parent: null,
        },
        action: "safeguarding_case.left_without_lead",
        changes: [
          { field: "uncovered", after: 2, class: "internal" },
          { field: "summary", after: "a child's words", class: "special" },
        ],
      },
      "prod",
    );
    expect(m?.channel).toBe("#acx-alerts-prod");
    expect(m?.text).toContain("consistency_check safety-no-lead-reminder");
    expect(m?.text).toContain("uncovered: 2");
    expect(m?.text).not.toContain("child");
  });

  it("ACA-3101 s6: a failed no-lead reminder run reaches the alerts channel with counts only", () => {
    const m = opsSlackMessage(
      {
        ...base,
        target: {
          type: "consistency_check",
          id: "safety-no-lead-reminder",
          label: null,
          athleteId: null,
          eventId: null,
          parent: null,
        },
        action: "safeguarding_reminder.check_failed",
        changes: [
          { field: "attempt", after: 2, class: "internal" },
          { field: "uncovered", after: 1, class: "internal" },
          { field: "summary", after: "a child's words", class: "special" },
        ],
      },
      "prod",
    );
    expect(m?.channel).toBe("#acx-alerts-prod");
    expect(m?.text).toContain("consistency_check safety-no-lead-reminder");
    expect(m?.text).toContain("attempt: 2");
    expect(m?.text).toContain("uncovered: 1");
    expect(m?.text).not.toContain("child");
  });

  it("ACA-3101 s6: a notice sent to the whole lead rota reaches the alerts channel with the rota count only", () => {
    for (const check of ["safety-late-pickups", "safety-incident-notice"]) {
      const m = opsSlackMessage(
        {
          ...base,
          target: {
            type: "consistency_check",
            id: check,
            label: null,
            athleteId: null,
            eventId: null,
            parent: null,
          },
          action: "safeguarding_notice.sent_to_whole_rota",
          changes: [
            { field: "rota", after: 3, class: "internal" },
            { field: "summary", after: "a child's words", class: "special" },
          ],
        },
        "prod",
      );
      expect(m?.channel).toBe("#acx-alerts-prod");
      expect(m?.text).toContain(`consistency_check ${check}`);
      expect(m?.text).toContain("rota: 3");
      expect(m?.text).not.toContain("child");
    }
  });

  it("alerts a Media day reference photo still in the bucket after five tries: ids and counts", () => {
    const stuck = opsSlackMessage(
      {
        ...base,
        target: { ...base.target, type: "media_day_reference_photo", id: "mdr_stuck", label: null },
        action: "media_day_reference_photo.removal_failed",
        changes: [
          { field: "left", after: 2, class: "internal" },
          { field: "tries", after: 5, class: "internal" },
          { field: "fileId", after: "fil_secret", class: "internal" },
        ],
      },
      "prod",
    );
    expect(stuck?.channel).toBe("#acx-alerts-prod");
    expect(stuck?.text).toContain("media_day_reference_photo mdr_stuck");
    expect(stuck?.text).toContain("left: 2");
    expect(stuck?.text).toContain("tries: 5");
    expect(stuck?.text).not.toContain("fil_secret");
  });

  it("routes only catalogued actions", () => {
    const known = new Set(Object.keys(AUDIT_ACTIONS));
    const missing = Object.keys(OPS_SLACK_ROUTES).filter((a) => !known.has(a));
    expect(missing).toEqual([]);
  });

  it("ACA-3115: a no-lead run that could not list academies reaches the alerts channel, tied to no academy", () => {
    const m = opsPlatformMessage(
      {
        action: "safeguarding_reminder.run_failed",
        check: "safety-no-lead-reminder",
        errorClass: "DriverException",
        at: "2026-12-02T07:00:03.120Z",
      },
      "prod",
    );
    expect(m?.channel).toBe("#acx-alerts-prod");
    expect(m?.text).toBe(
      "[prod] safeguarding_reminder.run_failed · platform (no academy) · consistency_check safety-no-lead-reminder · errorClass: DriverException · 2026-12-02T07:00:03.120Z",
    );
    expect(m?.text).not.toContain("tenant");
  });

  it("ACA-3115: free text never posts in a platform alert", () => {
    const m = opsPlatformMessage(
      {
        action: "safeguarding_reminder.run_failed",
        check: "a child's name",
        errorClass: "connect ECONNREFUSED 10.0.0.7",
        at: "not a time",
      },
      "prod",
    );
    expect(m?.text).toContain("consistency_check unknown");
    expect(m?.text).toContain("errorClass: Error");
    expect(m?.text).not.toContain("child");
    expect(m?.text).not.toContain("10.0.0.7");
    expect(
      opsPlatformMessage(
        { action: "academy.created", check: "x", errorClass: "Error", at: "" },
        "prod",
      ),
    ).toBeNull();
  });

  it("ACA-3115: platform alerts are catalogued too", () => {
    const known = new Set(Object.keys(AUDIT_ACTIONS));
    expect(Object.keys(OPS_PLATFORM_ROUTES).filter((a) => !known.has(a))).toEqual([]);
  });
});
