import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryView } from "@/src/components/ui/query-view";

import { familyHomeModel, soonestNext, type HomeChild } from "../home-model";

const NOW = new Date("2026-11-17T10:00:00.000Z");

const child = (
  id: string,
  next?: { startsAt: string; status?: string; replies?: string[] },
): HomeChild => ({
  athlete: { id },
  nextEvent: next
    ? {
        event: {
          status: (next.status ?? "scheduled") as "scheduled",
          startsAt: next.startsAt,
        },
        mine: (next.replies ?? []).map((status) => ({ status })),
      }
    : null,
});

const later = { startsAt: "2026-11-18T16:00:00.000Z" };
const soon = { startsAt: "2026-11-17T16:00:00.000Z" };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("family Home state (QueryState → queryView)", () => {
  const base = { data: undefined, isError: false, error: null, fetchStatus: "fetching" };
  it("loads, fails, goes offline and is ready", () => {
    expect(queryView(base, true)).toBe("loading");
    expect(queryView({ ...base, isError: true, error: new Error("x") }, true)).toBe("error");
    expect(queryView(base, false)).toBe("offline");
    expect(queryView({ ...base, data: { children: [] } }, true)).toBe("data");
  });
});

describe("familyHomeModel: empty family", () => {
  const m = familyHomeModel([]);
  it("shows the empty state and the tone pool, no poster, no AI card", () => {
    expect(m.empty).toBe(true);
    expect(m.single).toBe(false);
    expect(m.top).toBe("glow");
    expect(m.posterChild).toBeNull();
  });
});

describe("familyHomeModel: top block", () => {
  it("shows the tone pool when no child has a session coming", () => {
    const m = familyHomeModel([child("a"), child("b")]);
    expect(m.top).toBe("glow");
    expect(m.empty).toBe(false);
  });

  it("shows the poster for the soonest session across children", () => {
    const m = familyHomeModel([child("a", later), child("b", soon)]);
    expect(m.top).toBe("poster");
    expect(m.posterChild?.athlete.id).toBe("b");
  });

  it("keeps the first child on a tie", () => {
    expect(soonestNext([child("a", soon), child("b", soon)])?.athlete.id).toBe("a");
  });
});

describe("familyHomeModel: the one accent action", () => {
  it("gives the poster the action when no reply is waiting", () => {
    const m = familyHomeModel([child("a", { ...soon, replies: ["going"] })]);
    expect(m.replyChild).toBeUndefined();
    expect(m.posterWithAction).toBe(true);
  });

  it("takes it away when a reply is owed, and gives the volt Going to that child", () => {
    const m = familyHomeModel([
      child("a", { ...soon, replies: ["going"] }),
      child("b", { ...later, replies: ["pending"] }),
    ]);
    expect(m.replyChild).toBe("b");
    expect(m.posterWithAction).toBe(false);
    expect(m.emphasis("b")).toBe("primary");
    expect(m.emphasis("a")).toBe("neutral");
  });

  it("does not count a pending reply once replies are closed", () => {
    const cancelled = child("a", { ...soon, status: "cancelled", replies: ["pending"] });
    const started = child("b", { startsAt: "2026-11-17T09:00:00.000Z", replies: ["pending"] });
    expect(familyHomeModel([cancelled, started]).posterWithAction).toBe(true);
  });
});

describe("familyHomeModel: layout", () => {
  it("is single for one child", () => {
    expect(familyHomeModel([child("a")]).single).toBe(true);
    expect(familyHomeModel([child("a"), child("b")]).single).toBe(false);
  });

  it("names up to two children in the AI title, then says this week", () => {
    expect(familyHomeModel([child("a"), child("b")]).aiTitle).toBe("names");
    expect(familyHomeModel([child("a"), child("b"), child("c")]).aiTitle).toBe("many");
  });
});
