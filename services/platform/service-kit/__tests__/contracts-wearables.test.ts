import type {
  ConnectStart,
  EptsQuote,
  EptsTimelineView,
  FamilyAcademorixIds,
  FamilyLinkRequest,
  FootbarIntegrationOverview,
  PersonLinksOverview,
  PersonLinkView,
  WearableConnectionView,
  WearableSessionDetail,
  WearableSessionRow,
} from "@academorix/api";
import type { SharedRecord } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type {
  FamilyAcademorixIdsWire,
  FamilyLinkRequestWire,
  PersonLinksOverviewWire,
  PersonLinkViewWire,
  SharedRecordWire,
} from "../../identity/person-registry/src/modules/person_registry/actions/views.action";
import type {
  ConnectStartWire,
  WearableConnectionViewWire,
} from "../../../academorix/coaching/wearables/src/modules/wearables/actions/connect.action";
import type { EptsQuoteWire } from "../../../academorix/coaching/wearables/src/modules/wearables/actions/epts.action";
import type { EptsTimelineWire } from "../../../academorix/coaching/wearables/src/modules/wearables/functions/epts-view.function";
import type { FootbarIntegrationWire } from "../../../academorix/coaching/wearables/src/modules/wearables/services/integration.service";
import type {
  WearableSessionDetailWire,
  WearableSessionRowWire,
} from "../../../academorix/coaching/wearables/src/modules/wearables/services/sessions.service";

/*
 * Contract drift check for wearables (Footbar) and person-registry's Academorix ID links (type
 * level, like contracts.test.ts): every contract value must fit the wire type the endpoint
 * returns, field for field.
 *
 * `Covers` is `Fits` for wires that carry a few EXTRA top-level fields the contract doesn't name
 * (a session detail also carries the row's summary numbers; the integration carries `sandbox`):
 * every contract key must exist on the wire and fit it; extra wire keys are ignored.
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
type Covers<Contract, Wire> = [Exclude<keyof Contract, keyof Wire>] extends [never]
  ? Fits<Contract, Pick<Wire, Extract<keyof Wire, keyof Contract>>>
  : false;
const fits = <T extends true>(v: T) => v;

describe("wearables + person-link wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      // wearables (Footbar)
      fits<Fits<WearableConnectionView, WearableConnectionViewWire>>(true),
      fits<Fits<ConnectStart, ConnectStartWire>>(true),
      fits<Fits<WearableSessionRow, WearableSessionRowWire>>(true),
      fits<Covers<WearableSessionDetail, WearableSessionDetailWire>>(true),
      fits<Fits<EptsQuote, EptsQuoteWire>>(true),
      fits<Fits<EptsTimelineView, EptsTimelineWire>>(true),
      // `pendingSuggestions` is people's count, joined by the client route.
      fits<Covers<Omit<FootbarIntegrationOverview, "pendingSuggestions">, FootbarIntegrationWire>>(
        true,
      ),
      // person-registry (Academorix ID links)
      fits<Fits<PersonLinkView, PersonLinkViewWire>>(true),
      fits<Fits<PersonLinksOverview, PersonLinksOverviewWire>>(true),
      fits<Fits<SharedRecord, SharedRecordWire>>(true),
      fits<Fits<FamilyLinkRequest, FamilyLinkRequestWire>>(true),
      fits<Fits<FamilyAcademorixIds, FamilyAcademorixIdsWire>>(true),
    ]).toHaveLength(12);
  });
});
