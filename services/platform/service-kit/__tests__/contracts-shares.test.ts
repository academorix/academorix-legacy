import type { ShareLink, ShareSnapshot } from "@academorix/api";
import { describe, expect, it } from "vitest";

import type {
  ShareLinkWire,
  ShareSnapshotWire,
} from "../../../academorix/coaching/player-development/src/modules/development/functions/wire.function";

/*
 * Contract drift check for development's share links (type level, like contracts.test.ts):
 * every `SharesApi` result must fit the wire type the endpoint returns, field for field.
 */

type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends (...args: never[]) => unknown
    ? T
    : T extends readonly (infer U)[]
      ? Writable<U>[]
      : T extends object
        ? { -readonly [K in keyof T]: Writable<T[K]> }
        : T;

type Fits<Contract, Wire> = [Writable<Contract>] extends [Wire] ? true : false;
const fits = <T extends true>(v: T) => v;

describe("share wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<ShareSnapshot, ShareSnapshotWire>>(true),
      fits<Fits<ShareLink, ShareLinkWire>>(true),
    ]).toHaveLength(2);
  });
});
