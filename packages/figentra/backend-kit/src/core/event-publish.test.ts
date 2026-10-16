import { describe, expect, it, vi } from "vitest";

import { EventVersionError, publishVersions, versioned } from "./event-publish";

interface V1 {
  version: 1;
  dedupeKey: string;
}
interface V2 {
  version: 2;
  dedupeKey: string;
  extra: string;
}

function topic<T>(id: string, fail?: Error) {
  return {
    publish: vi.fn(async (_m: T) => {
      if (fail) throw fail;
      return id;
    }),
  };
}

describe("publishVersions", () => {
  it("publishes every version of one fact, newest first, and returns the message ids", async () => {
    const t1 = topic<V1>("m1");
    const t2 = topic<V2>("m2");
    const ids = await publishVersions([
      versioned(t1, { version: 1, dedupeKey: "k" }),
      versioned(t2, { version: 2, dedupeKey: "k", extra: "x" }),
    ]);
    expect(ids).toEqual(["m2", "m1"]);
    expect(t1.publish).toHaveBeenCalledWith({ version: 1, dedupeKey: "k" });
    expect(t2.publish).toHaveBeenCalledWith({ version: 2, dedupeKey: "k", extra: "x" });
  });

  it("refuses legs that do not share a dedupeKey", async () => {
    const t1 = topic<V1>("m1");
    await expect(
      publishVersions([
        versioned(t1, { version: 1, dedupeKey: "a" }),
        versioned(topic<V2>("m2"), { version: 2, dedupeKey: "b", extra: "" }),
      ]),
    ).rejects.toBeInstanceOf(EventVersionError);
    expect(t1.publish).not.toHaveBeenCalled();
  });

  it("refuses the same version twice and an empty call", async () => {
    await expect(
      publishVersions([
        versioned(topic<V1>("a"), { version: 1, dedupeKey: "k" }),
        versioned(topic<V1>("b"), { version: 1, dedupeKey: "k" }),
      ]),
    ).rejects.toBeInstanceOf(EventVersionError);
    await expect(publishVersions([])).rejects.toBeInstanceOf(EventVersionError);
  });

  it("still publishes the other version when one leg fails, then throws naming the failed one", async () => {
    const t1 = topic<V1>("m1", new Error("broker down"));
    const t2 = topic<V2>("m2");
    const run = publishVersions([
      versioned(t1, { version: 1, dedupeKey: "k" }, "athlete-registered"),
      versioned(t2, { version: 2, dedupeKey: "k", extra: "" }, "athlete-registered-v2"),
    ]);
    await expect(run).rejects.toMatchObject({
      name: "AggregateError",
      message: expect.stringContaining("athlete-registered of athlete-registered-v2"),
    });
    expect(t2.publish).toHaveBeenCalledTimes(1);
    expect(t1.publish).toHaveBeenCalledTimes(1);
  });
});
