import { describe, expect, it } from "vitest";
import { z } from "zod";

import { Handles } from "../../chat/functions/handles.function";
import { selectTools, withHandles } from "../../chat/functions/rows.function";
import type { AgentTool } from "../../chat/functions/types.function";
import { NO_PROFILE } from "../../chat/functions/profile.function";

/* agent/rows.ts: handles on listed items (ids stay on the server) and the tools a caller gets. */

describe("withHandles", () => {
  it("puts a handle on each listed item; the facts the model reads carry no id", () => {
    const h = new Handles();
    const facts = { children: [{ firstName: "Maya", comingSessions: [{ title: "U10" }] }] };
    const out = withHandles(
      facts,
      {
        children: [{ kind: "athlete", id: "ath_1", label: "Maya" }],
        "children.0.comingSessions": [{ kind: "session", id: "evt_1", label: "U10" }],
      },
      h,
    );
    expect(out).toEqual({
      children: [
        { firstName: "Maya", handle: "r1", comingSessions: [{ title: "U10", handle: "r2" }] },
      ],
    });
    expect(JSON.stringify(out)).not.toMatch(/ath_|evt_/);
    expect(facts.children[0]).not.toHaveProperty("handle"); // the builder's facts are untouched
  });
});

describe("selectTools", () => {
  const t = (name: string, kind: "read" | "write", audiences: AgentTool["audiences"]) =>
    ({ name, kind, audiences, description: name, input: z.object({}) }) as unknown as AgentTool;
  const all = [
    t("my_schedule", "read", ["staff"]),
    t("children", "read", ["family"]),
    t("book_session", "write", ["family"]),
  ];

  it("by audience; writes only with ai.agent.writeTools on", () => {
    const family = { ...NO_PROFILE, family: true };
    const staff = { ...NO_PROFILE, staff: true };
    expect(selectTools(all, family, false).map((x) => x.name)).toEqual(["children"]);
    expect(selectTools(all, family, true).map((x) => x.name)).toEqual(["children", "book_session"]);
    expect(selectTools(all, staff, true).map((x) => x.name)).toEqual(["my_schedule"]);
  });
});
