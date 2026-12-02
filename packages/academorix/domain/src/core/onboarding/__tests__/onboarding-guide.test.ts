import { describe, expect, it } from "vitest";

import {
  decodeGuideValue,
  encodeGuideValue,
  isGuideStep,
  parseGuideAnswer,
} from "../onboarding-guide";

describe("onboarding guide", () => {
  it("offers only steps without credentials or contact details", () => {
    expect(isGuideStep("structure")).toBe(true);
    expect(isGuideStep("security")).toBe(false);
    expect(isGuideStep("staff")).toBe(false);
    expect(isGuideStep("toString")).toBe(false);
  });

  it("keeps proposals that fit the step's allow-list", () => {
    const out = parseGuideAnswer(
      `Sure! {"reply":"Two branches.","proposals":[
        {"field":"branches","value":["Jumeirah","Al Barsha","Jumeirah"]},
        {"field":"seasonName","value":"2026/27"},
        {"field":"branches","value":["Ignored"]},
        {"field":"emails","value":["a@b.c"]},
        {"field":"seasonName","value":"duplicate"}
      ]}`,
      "structure",
    );
    expect(out.reply).toBe("Two branches.");
    expect(out.proposals).toEqual([
      { key: "branches", value: ["Jumeirah", "Al Barsha"] },
      { key: "seasonName", value: "2026/27" },
    ]);
  });

  it("drops enum values outside the list and unknown sports", () => {
    const out = parseGuideAnswer(
      '{"reply":"","proposals":[{"field":"sports","value":["football","quidditch"]}]}',
      "sports",
    );
    expect(out.proposals).toEqual([{ key: "sports", value: ["football"] }]);
    expect(
      parseGuideAnswer('{"proposals":[{"field":"size","value":"huge"}]}', "sample").proposals,
    ).toEqual([]);
  });

  it("treats unparseable output as a plain reply", () => {
    expect(parseGuideAnswer("No JSON here", "profile")).toEqual({
      reply: "No JSON here",
      proposals: [],
    });
  });

  it("round-trips list values through the wire and re-checks them", () => {
    const wire = encodeGuideValue(["card", "cash"]);
    expect(decodeGuideValue("fees", "methods", wire)).toEqual(["card", "cash"]);
    expect(decodeGuideValue("fees", "methods", '["bitcoin"]')).toBeUndefined();
    expect(decodeGuideValue("fees", "methods", "not json")).toBeUndefined();
    expect(decodeGuideValue("fees", "vatStatus", "exempt")).toBe("exempt");
    expect(decodeGuideValue("staff", "role", "coach")).toBeUndefined();
  });
});
