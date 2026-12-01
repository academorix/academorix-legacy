import { afterEach, describe, expect, it, vi } from "vitest";

import type { AuthData } from "../auth-data";
import { NAME_TTL_MS, callerNameVia, type CallerNamesCall } from "../caller-name";

/* ACA-2952 trace leak lane 1: the caller's name is fetched per request, never read from AuthData. */
const member = { userID: "usr_member" } as Pick<AuthData, "userID" | "actorLabel" | "actingFor">;

function identityOf(names: Record<string, string>) {
  const asked: string[][] = [];
  const ask: CallerNamesCall = async ({ userIds }) => {
    asked.push(userIds);
    return {
      names: userIds.filter((id) => id in names).map((id) => ({ userId: id, name: names[id]! })),
    };
  };
  return { ask, asked };
}

describe("callerNameVia", () => {
  afterEach(() => vi.useRealTimers());

  it("asks identity for the caller's name, once within the reuse window", async () => {
    vi.useFakeTimers();
    const { ask, asked } = identityOf({ usr_member: "Sara Haddad" });
    const { callerName } = callerNameVia(ask);
    expect(await callerName(member)).toBe("Sara Haddad");
    expect(await callerName(member)).toBe("Sara Haddad");
    expect(asked).toEqual([["usr_member"]]);
    vi.advanceTimersByTime(NAME_TTL_MS + 1);
    expect(await callerName(member)).toBe("Sara Haddad");
    expect(asked).toHaveLength(2);
  });

  it("a server actor's label wins and needs no call; an unknown member is empty", async () => {
    const { ask, asked } = identityOf({});
    const { callerName, actorNames } = callerNameVia(ask);
    expect(await callerName({ userID: "usr_x", actorLabel: "Calendar sync" })).toBe(
      "Calendar sync",
    );
    expect(await actorNames({ userID: "usr_x", actorLabel: "Go live", actingFor: null })).toEqual({
      name: "Go live",
      operatorName: null,
    });
    expect(asked).toEqual([]);
    expect(await callerName({ userID: "usr_gone" })).toBe("");
    expect(await callerName({ userID: "system" })).toBe("System");
  });

  it("names the operator of an Impersonation Session from identity, in the same call", async () => {
    const { ask, asked } = identityOf({ usr_member: "Sara Haddad", usr_op: "Omar (Support)" });
    const { actorNames, operatorName } = callerNameVia(ask);
    const acting = {
      userID: "usr_member",
      actingFor: { operatorUserID: "usr_op" },
    } as unknown as Pick<AuthData, "userID" | "actorLabel" | "actingFor">;
    expect(await actorNames(acting)).toEqual({
      name: "Sara Haddad",
      operatorName: "Omar (Support)",
    });
    expect(asked).toEqual([["usr_member", "usr_op"]]);
    expect(await operatorName({ actingFor: null })).toBeNull();
  });

  it("asks in chunks identity can answer", async () => {
    const names = Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [`usr_${i}`, `N${i}`]));
    const { ask, asked } = identityOf(names);
    const { namesOf } = callerNameVia(ask);
    const got = await namesOf(Object.keys(names));
    expect(got.size).toBe(1200);
    expect(asked.map((x) => x.length)).toEqual([500, 500, 200]);
  });
});
