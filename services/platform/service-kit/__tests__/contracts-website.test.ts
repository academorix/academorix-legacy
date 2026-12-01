import type {
  SiteCoachAnswer,
  SiteEditorV2View,
  SiteFormSettingsView,
  SiteImageView,
  TeamSiteView,
} from "@academorix/api";
import { describe, expect, it } from "vitest";

import type { TeamSiteWire } from "../../../academorix/coaching/competitions/src/modules/competition/actions/site-results.action";
import type { SiteCoachAnswerWire } from "../../../academorix/comms/marketing/src/modules/site/actions/site-coach-answers.action";
import type { SiteFormSettingsWire } from "../../../academorix/comms/marketing/src/modules/site/actions/site-forms.action";
import type { SiteImageWire } from "../../../academorix/comms/marketing/src/modules/site/actions/site-images.action";
import type { SiteEditorV2Wire } from "../../../academorix/comms/marketing/src/modules/site/actions/site-v2.action";

/*
 * Contract drift check for the website revamp (type level, like contracts-marketing.test.ts):
 * each `SiteRevampApi` / `MarketingApi` read model the console uses must fit the wire type its
 * endpoint returns, field for field. (The domain-typed wires, news, drafts, schedule, widget keys,
 * saved widgets and the organisation hub, are the same type on both sides.)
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

describe("website revamp wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<SiteImageView, SiteImageWire>>(true),
      fits<Fits<SiteFormSettingsView, SiteFormSettingsWire>>(true),
      fits<Fits<TeamSiteView, TeamSiteWire>>(true),
      fits<Fits<SiteCoachAnswer, SiteCoachAnswerWire>>(true),
      // `languages` is optional on the view (older mocks omit it); the server always sends it.
      fits<Fits<Required<SiteEditorV2View>, SiteEditorV2Wire>>(true),
    ]).toHaveLength(5);
  });
});
