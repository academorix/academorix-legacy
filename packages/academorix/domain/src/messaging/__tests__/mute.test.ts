import { describe, expect, it } from "vitest";

import { checkCanMute, isMuted, MUTED_FOREVER, muteUntil, unmutedIntents } from "../mute";

const now = new Date("2026-10-17T10:00:00.000Z");

describe("thread mute", () => {
  it("maps each choice to an end time", () => {
    expect(muteUntil("8h", now)?.toISOString()).toBe("2026-10-17T18:00:00.000Z");
    expect(muteUntil("1w", now)?.toISOString()).toBe("2026-10-24T10:00:00.000Z");
    expect(muteUntil("forever", now)?.toISOString()).toBe(MUTED_FOREVER);
    expect(muteUntil("off", now)).toBeNull();
  });

  it("is muted only before the end time", () => {
    const m = { userId: "u", addedBy: "creator", mutedUntil: "2026-10-17T11:00:00.000Z" };
    expect(isMuted(m, now)).toBe(true);
    expect(isMuted(m, new Date("2026-10-17T11:00:00.000Z"))).toBe(false);
    expect(isMuted({ ...m, mutedUntil: null }, now)).toBe(false);
  });

  it("never mutes the guardian copy", () => {
    expect(checkCanMute({ addedBy: "system" })).not.toBeNull();
    expect(checkCanMute({ addedBy: "creator" })).toBeNull();
    expect(isMuted({ userId: "g", addedBy: "system", mutedUntil: MUTED_FOREVER }, now)).toBe(false);
  });

  it("drops only muted members' intents", () => {
    const intents = [{ recipientUserId: "a" }, { recipientUserId: "b" }, { recipientUserId: "g" }];
    const members = [
      { userId: "a", addedBy: "creator", mutedUntil: MUTED_FOREVER },
      { userId: "b", addedBy: "creator", mutedUntil: null },
      { userId: "g", addedBy: "system", mutedUntil: MUTED_FOREVER },
    ];
    expect(
      unmutedIntents(intents as never[], members, now).map(
        (i) => (i as { recipientUserId: string }).recipientUserId,
      ),
    ).toEqual(["b", "g"]);
  });
});
