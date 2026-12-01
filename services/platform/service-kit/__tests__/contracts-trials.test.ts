import type { TrialBoard, TrialCandidateView, TrialSlotView } from "@academorix/api";
import { describe, expect, it } from "vitest";

import type {
  TrialBoardWire,
  TrialCandidateViewWire,
  TrialSlotViewWire,
} from "../../../academorix/academy/people/src/modules/people/functions/wire.function";

/*
 * Contract drift check for Teams › Trials (type level, like contracts.test.ts): every
 * `TrialsApi` result must fit the wire type people's endpoint returns, field for field.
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

describe("trial wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<TrialSlotView, TrialSlotViewWire>>(true),
      fits<Fits<TrialCandidateView, TrialCandidateViewWire>>(true),
      fits<Fits<TrialBoard, TrialBoardWire>>(true),
    ]).toHaveLength(3);
  });
});
