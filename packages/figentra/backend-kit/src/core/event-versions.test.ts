import { describe, expect, it } from "vitest";

import { splitTopicName, topicNameForVersion, validateEventVersions } from "./event-versions";

const TODAY = new Date(Date.UTC(2026, 9, 16));

const v1 = (extra = "") => `
import { Topic } from "encore.dev/pubsub";
/**
 * The first version.${extra}
 */
export interface AthleteRegisteredV1 {
  version: 1;
  dedupeKey: string;
  athlete: { firstName: string; version: 9 };
}
export const athleteRegistered = new Topic<AthleteRegisteredV1>("athlete-registered", {
  deliveryGuarantee: "at-least-once",
});
`;

const v2 = (supersedes = "\n * @supersedes athlete-registered", version = "2") => `
/**
 * The second version.${supersedes}
 */
export interface AthleteRegisteredV2 {
  version: ${version};
  dedupeKey: string;
}
export const athleteRegisteredV2 = new Topic<AthleteRegisteredV2>("athlete-registered-v2", {
  deliveryGuarantee: "at-least-once",
});
`;

const deprecation = (sunset = "2026-12-01") =>
  `\n * @deprecated\n * @successor athlete-registered-v2\n * @sunset ${sunset}`;

const codes = (text: string, subscriber = "") =>
  validateEventVersions(
    [
      { path: "people/events.ts", text },
      ...(subscriber ? [{ path: "commerce/wiring.ts", text: subscriber }] : []),
    ],
    { today: TODAY },
  ).problems.map((p) => p.code);

describe("topic names", () => {
  it("maps versions to names and back", () => {
    expect(topicNameForVersion("athlete-registered", 1)).toBe("athlete-registered");
    expect(topicNameForVersion("athlete-registered", 3)).toBe("athlete-registered-v3");
    expect(splitTopicName("athlete-registered")).toEqual({
      base: "athlete-registered",
      version: 1,
    });
    expect(splitTopicName("athlete-registered-v2")).toEqual({
      base: "athlete-registered",
      version: 2,
    });
  });

  it("rejects a -v1 suffix and a name that is not kebab-case", () => {
    expect(codes(v1().replace('"athlete-registered"', '"athlete-registered-v1"'))).toContain(
      "bad-topic-name",
    );
    expect(codes(v1().replace('"athlete-registered"', '"AthleteRegistered"'))).toContain(
      "bad-topic-name",
    );
  });

  it("rejects the same topic name declared twice", () => {
    expect(
      codes(
        v1() + v1().replace("AthleteRegisteredV1", "Other").replace("athleteRegistered", "other"),
      ),
    ).toContain("duplicate-topic");
  });
});

describe("the message version", () => {
  it("accepts a v1 topic whose message says version: 1 (nested version fields are ignored)", () => {
    expect(codes(v1())).toEqual([]);
  });

  it("requires a version field", () => {
    expect(codes(v1().replace("version: 1;", ""))).toEqual(["missing-version"]);
  });

  it("requires the version to match the topic name", () => {
    expect(codes(v1().replace("version: 1;", "version: 2;"))).toEqual(["version-mismatch"]);
  });

  it("exempts a private queue", () => {
    expect(codes(v1("\n * @internal-queue").replace("version: 1;", ""))).toEqual([]);
  });

  it("reports a message type it cannot find", () => {
    expect(codes(v1().replace("export interface AthleteRegisteredV1", "interface Other"))).toEqual([
      "message-type-not-found",
    ]);
  });

  it("uses the type declared in the same file when two services share a type name", () => {
    const a = { path: "a/events.ts", text: v1() };
    const b = {
      path: "b/events.ts",
      text: v1()
        .replace("version: 1;", "")
        .replace("athlete-registered", "other-thing")
        .replace("athleteRegistered", "otherThing"),
    };
    const report = validateEventVersions([a, b], { today: TODAY });
    expect(report.problems.map((p) => [p.file, p.code])).toEqual([
      ["b/events.ts", "missing-version"],
    ]);
  });
});

describe("v1 → v2", () => {
  it("accepts a v2 that names its predecessor while v1 is deprecated with a sunset", () => {
    expect(codes(v1(deprecation()) + v2())).toEqual([]);
  });

  it("requires a v2 to declare its v1 predecessor", () => {
    expect(codes(v1(deprecation()) + v2(""))).toEqual(["missing-supersedes"]);
  });

  it("requires the predecessor to be the previous version's topic", () => {
    expect(codes(v1(deprecation()) + v2("\n * @supersedes athlete-registered-v3"))).toContain(
      "wrong-predecessor",
    );
  });

  it("checks the message version of the v2 topic", () => {
    expect(codes(v1(deprecation()) + v2(undefined, "3"))).toEqual(["version-mismatch"]);
  });

  it("requires the v1 type to be deprecated while both are declared", () => {
    expect(codes(v1() + v2())).toEqual(["predecessor-not-deprecated"]);
  });

  it("requires a successor, a sunset and a real date on the deprecated topic", () => {
    expect(codes(v1("\n * @deprecated") + v2())).toEqual(["missing-successor", "missing-sunset"]);
    expect(codes(v1(deprecation("2026-13-40")) + v2())).toEqual(["bad-sunset"]);
    expect(codes(v1(deprecation("soon")) + v2())).toEqual(["bad-sunset"]);
  });

  it("requires the successor to be the next version and to exist", () => {
    expect(
      codes(v1(deprecation().replace("athlete-registered-v2", "athlete-registered-v3")) + v2()),
    ).toContain("wrong-successor");
    expect(codes(v1(deprecation()))).toEqual(["successor-not-found"]);
  });

  it("requires the successor to point back at the deprecated topic", () => {
    expect(codes(v1(deprecation()) + v2(""))).toEqual(["missing-supersedes"]);
  });

  it("warns about a consumer that has not cut over, without failing", () => {
    const sub = `new Subscription(athleteRegistered, "commerce-athlete-registered", { handler });`;
    const report = validateEventVersions(
      [
        { path: "people/events.ts", text: v1(deprecation()) + v2() },
        { path: "commerce/wiring.ts", text: sub },
      ],
      { today: TODAY },
    );
    expect(report.problems).toEqual([]);
    expect(report.warnings).toHaveLength(1);
    expect(report.warnings[0]?.message).toContain("commerce-athlete-registered");
  });
});

describe("sunset and removal", () => {
  it("fails a deprecated topic after its sunset and names the consumers still on it", () => {
    const sub = `new Subscription(athleteRegistered, "commerce-athlete-registered", { handler });`;
    const report = validateEventVersions(
      [
        { path: "people/events.ts", text: v1(deprecation("2026-10-01")) + v2() },
        { path: "commerce/wiring.ts", text: sub },
      ],
      { today: TODAY },
    );
    expect(report.problems.map((p) => p.code)).toEqual(["past-sunset"]);
    expect(report.problems[0]?.message).toContain("cut them over");
  });

  it("tells you to remove the topic when nothing consumes it after the sunset", () => {
    const report = validateEventVersions(
      [{ path: "people/events.ts", text: v1(deprecation("2026-10-01")) + v2() }],
      { today: TODAY },
    );
    expect(report.problems.map((p) => p.code)).toEqual(["past-sunset"]);
    expect(report.problems[0]?.message).toContain("remove the topic");
  });

  it("allows the sunset day itself", () => {
    expect(codes(v1(deprecation("2026-10-16")) + v2())).toEqual([]);
  });

  it("is clean once v1 is gone and v2 keeps its @supersedes line", () => {
    expect(codes(v2())).toEqual([]);
  });

  it("supports a third version the same way", () => {
    const v3 = `
/**
 * The third version.
 * @supersedes athlete-registered-v2
 */
export interface AthleteRegisteredV3 {
  version: 3;
  dedupeKey: string;
}
export const athleteRegisteredV3 = new Topic<AthleteRegisteredV3>("athlete-registered-v3", {
  deliveryGuarantee: "at-least-once",
});
`;
    const v2dep = v2(
      "\n * @supersedes athlete-registered\n * @deprecated\n * @successor athlete-registered-v3\n * @sunset 2027-01-01",
    );
    expect(codes(v2dep + v3)).toEqual([]);
    expect(codes(v2() + v3)).toEqual(["predecessor-not-deprecated"]);
  });
});
