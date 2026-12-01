import type {
  AcademyBillingView,
  AcademyPlanView,
  BuyAiTopUpResult,
  CreatedAcademy,
  RegisterAccountResult,
  SignupOutboxEntry,
  SubscribeAcademyPlanResult,
  WorkspaceSlugAvailability,
} from "@academorix/api";
import { describe, expect, it } from "vitest";

import type {
  RegisterAccountResponse,
  SignupOutboxResponse,
} from "../../identity/accounts/src/modules/signup/actions/signup.action";
import type { BuyTopUpResponse } from "../../identity/tenancy/src/modules/tenancy/actions/ai-top-ups.action";
import type {
  AcademyBillingWire,
  SubscribeResponse,
} from "../../identity/tenancy/src/modules/billing/actions/billing.action";
import type { AcademyPlanWire } from "../../identity/tenancy/src/modules/tenancy/actions/plans.action";
import type {
  CreatedAcademyWire,
  SlugAvailabilityWire,
} from "../../identity/tenancy/src/modules/tenancy/actions/signup.action";

/*
 * Contract drift check for self-serve sign-up (type level, like contracts.test.ts): every
 * `SignupApi` result must fit the wire type its endpoint returns, field for field.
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

describe("sign-up wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<RegisterAccountResult, RegisterAccountResponse>>(true),
      fits<Fits<SignupOutboxEntry | null, SignupOutboxResponse["entry"]>>(true),
      fits<Fits<WorkspaceSlugAvailability, SlugAvailabilityWire>>(true),
      fits<Fits<CreatedAcademy, CreatedAcademyWire>>(true),
      fits<Fits<AcademyPlanView, AcademyPlanWire>>(true),
      fits<Fits<AcademyBillingView, AcademyBillingWire>>(true),
      fits<Fits<SubscribeAcademyPlanResult, SubscribeResponse>>(true),
      fits<Fits<BuyAiTopUpResult, BuyTopUpResponse>>(true),
    ]).toHaveLength(8);
  });
});
