import type {
  WorkflowRun,
  WorkflowRunDetail,
  WorkflowRunPage,
  WorkflowStep,
} from "@academorix/api";
import { describe, expect, it } from "vitest";

import type {
  WorkflowRunDetailWire,
  WorkflowRunPageWire,
  WorkflowRunWire,
  WorkflowStepWire,
} from "./workflows";

/*
 * Contract drift check for background processes (backlog 14.15, type level like
 * contracts.test.ts): every `WorkflowsApi` result must fit the wire the endpoints return, and the
 * wire must fit back (the client's literal unions are wider-typed strings on the wire).
 */

type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer U)[]
    ? Writable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Writable<T[K]> }
      : T;

type Fits<Contract, Wire> = [Writable<Contract>] extends [Wire] ? true : false;
type SameKeys<A, B> = [keyof A] extends [keyof B]
  ? [keyof B] extends [keyof A]
    ? true
    : false
  : false;
const fits = <T extends true>(v: T) => v;

describe("workflow wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<WorkflowRun, WorkflowRunWire>>(true),
      fits<Fits<WorkflowStep, WorkflowStepWire>>(true),
      fits<Fits<WorkflowRunDetail, WorkflowRunDetailWire>>(true),
      fits<Fits<WorkflowRunPage, WorkflowRunPageWire>>(true),
      fits<SameKeys<WorkflowRun, WorkflowRunWire>>(true),
      fits<SameKeys<WorkflowStep, WorkflowStepWire>>(true),
      fits<SameKeys<WorkflowRunDetail, WorkflowRunDetailWire>>(true),
    ]).toHaveLength(7);
  });
});
