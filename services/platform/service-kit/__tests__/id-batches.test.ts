import { describe, expect, it } from "vitest";

import { USER_DIRECTORY_MAX, inChunks, withinCap } from "../id-batches";

/*
 * Id lists across a capped service call (auth realm r4): identity's `userDirectory` answers at most
 * 500 ids, iam's lockout read at most 500 academies. A lockout or guest check over more must see
 * every one (read in chunks) or refuse (fail closed), never a silent slice.
 */

const ids = (n: number, prefix = "usr_") =>
  Array.from({ length: n }, (_, i) => `${prefix}${String(i).padStart(5, "0")}`);

/** A directory that answers at most `USER_DIRECTORY_MAX` ids per call, as identity does. */
function cappedDirectory() {
  const calls: number[] = [];
  const read = async (chunk: string[]) => {
    calls.push(chunk.length);
    return chunk
      .slice(0, USER_DIRECTORY_MAX)
      .map((userId) => ({ userId, email: `${userId}@elitegroup.ae` }));
  };
  return { calls, read };
}

describe("reading more than 500 people through the directory", () => {
  it("answers every one of 1,201 holders, 500 at a time", async () => {
    const dir = cappedDirectory();
    const all = ids(1201);
    const users = await inChunks(all, USER_DIRECTORY_MAX, dir.read);
    expect(dir.calls).toEqual([500, 500, 201]);
    expect(users.map((u) => u.userId)).toEqual(all);
    // The holder past the 500th has an address: they are not taken for a guest.
    expect(users[750]?.email).toBe("usr_00750@elitegroup.ae");
  });

  it("asks once per unique id and not at all for none", async () => {
    const dir = cappedDirectory();
    const users = await inChunks([...ids(501), ...ids(501)], USER_DIRECTORY_MAX, dir.read);
    expect(users).toHaveLength(501);
    expect(dir.calls).toEqual([500, 1]);
    const none = cappedDirectory();
    expect(await inChunks([], USER_DIRECTORY_MAX, none.read)).toEqual([]);
    expect(none.calls).toEqual([]);
  });

  it("refuses a chunk size under one", async () => {
    await expect(inChunks(ids(2), 0, async () => [])).rejects.toThrow(RangeError);
  });
});

describe("refusing more academies than the cap allows", () => {
  const refuse = () => new Error("too many");

  it("501 academies are refused, never sliced to 500", () => {
    expect(() => withinCap(ids(501, "ten_"), 500, refuse)).toThrow("too many");
  });

  it("500 (or fewer, duplicates counted once) pass whole", () => {
    expect(withinCap(ids(500, "ten_"), 500, refuse)).toHaveLength(500);
    expect(withinCap([...ids(500, "ten_"), "ten_00000"], 500, refuse)).toHaveLength(500);
  });
});
