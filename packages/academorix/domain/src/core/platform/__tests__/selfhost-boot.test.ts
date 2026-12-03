import { describe, expect, it } from "vitest";

import {
  isSelfhostLookalikeName,
  isSelfhostMarker,
  SELFHOST_ENV_NAMES,
  SELFHOST_MARKER_NAME,
  SELFHOST_MARKER_VALUE,
  selfhostBootRefusal,
} from "../data-regions";
import * as markerModule from "../selfhost-marker";

/*
 * The self-host boot check (ACA-3982 wave r2, CTO 3 Dec): the marker `ACADEMORIX_SELFHOST=1` and an
 * exact self-hosted environment name (`production-selfhost`, `staging-selfhost`) come together or not
 * at all; anything else refuses to start. The one marker helper is exact: `"1"` and nothing else.
 */

/** Names that look self-hosted but are not exactly one of the two (h5 lookalikes), and other names. */
const NOT_SELFHOST_NAMES: readonly (string | null | undefined)[] = [
  "selfhost-dev",
  "my-selfhost",
  "production-selfhost-x",
  "PRODUCTION-SELFHOST",
  "Staging-Selfhost",
  " production-selfhost",
  "staging-selfhost ",
  "production-self-host",
  "selfhost",
  "production",
  "staging",
  "production-aws",
  "local",
  "test",
  "",
  undefined,
  null,
];

/** Encore Cloud and local names: no marker, not self-hosted. */
const ENCORE_CLOUD_NAMES = [
  "production",
  "staging",
  "production-aws",
  "staging-aws",
  "pr12",
  "local",
  "test",
];

/** Values of the variable that are not the marker (not exactly "1"). */
const NOT_MARKER = ["0", "true", "yes", "TRUE", " 1", "1 ", " 1 ", "01", "11", "1\n"];

/** Names that look self-hosted (`/self[-_ ]?host/i`) but are not exactly one of the two (ACA-3982 r3). */
const LOOKALIKE_NAMES = [
  "selfhost-dev",
  "my-selfhost",
  "production-selfhost-x",
  "PRODUCTION-SELFHOST",
  "Production-Selfhost",
  "Staging-Selfhost",
  " production-selfhost",
  "staging-selfhost ",
  "production-self-host",
  "production-self-hosted",
  "staging-self-host",
  "prod-selfhost",
  "prodselfhost2",
  "production_selfhost",
  "self host",
  "selfhost",
  "self-host",
];

describe("isSelfhostMarker: the one marker helper", () => {
  it("names the variable and its one value", () => {
    expect(SELFHOST_MARKER_NAME).toBe("ACADEMORIX_SELFHOST");
    expect(SELFHOST_MARKER_VALUE).toBe("1");
  });

  it("is defined once, in ./selfhost-marker.ts, and re-exported by the region model", () => {
    expect(SELFHOST_MARKER_NAME).toBe(markerModule.SELFHOST_MARKER_NAME);
    expect(SELFHOST_MARKER_VALUE).toBe(markerModule.SELFHOST_MARKER_VALUE);
    expect(isSelfhostMarker).toBe(markerModule.isSelfhostMarker);
  });

  it("is exactly 1: no trimming, no other truthy word", () => {
    expect(isSelfhostMarker("1")).toBe(true);
    for (const v of [...NOT_MARKER, "", undefined, null])
      expect(isSelfhostMarker(v), JSON.stringify(v)).toBe(false);
  });
});

describe("selfhostBootRefusal (ACA-3982 r2)", () => {
  it("boots the two good pairs: ACADEMORIX_SELFHOST=1 with exactly production-selfhost / staging-selfhost", () => {
    expect(selfhostBootRefusal("1", "production-selfhost")).toBeNull();
    expect(selfhostBootRefusal("1", "staging-selfhost")).toBeNull();
    for (const env of SELFHOST_ENV_NAMES) expect(selfhostBootRefusal("1", env)).toBeNull();
  });

  it("boots Encore Cloud, local and test: no marker, a name that is not self-hosted", () => {
    for (const env of ENCORE_CLOUD_NAMES) {
      expect(selfhostBootRefusal(undefined, env), env).toBeNull();
      expect(selfhostBootRefusal("", env), env).toBeNull();
    }
  });

  it("refuses the marker on a lookalike or any other name", () => {
    for (const env of NOT_SELFHOST_NAMES)
      expect(selfhostBootRefusal("1", env), JSON.stringify(env)).toBe(
        "marker_without_selfhost_name",
      );
  });

  it("refuses an exact self-hosted name without exactly the marker", () => {
    for (const env of SELFHOST_ENV_NAMES)
      for (const marker of [undefined, null, "", ...NOT_MARKER])
        expect(selfhostBootRefusal(marker, env), `${env} ${JSON.stringify(marker)}`).toBe(
          "selfhost_name_without_marker",
        );
  });

  it("refuses a lookalike name WITHOUT the marker (ACA-3982 r3): never boots, marker or not", () => {
    for (const env of LOOKALIKE_NAMES) {
      expect(isSelfhostLookalikeName(env), JSON.stringify(env)).toBe(true);
      expect(selfhostBootRefusal(undefined, env), JSON.stringify(env)).toBe(
        "selfhost_name_lookalike",
      );
      expect(selfhostBootRefusal("", env), JSON.stringify(env)).toBe("selfhost_name_lookalike");
      expect(selfhostBootRefusal(null, env), JSON.stringify(env)).toBe("selfhost_name_lookalike");
      expect(selfhostBootRefusal("1", env), JSON.stringify(env)).toBe(
        "marker_without_selfhost_name",
      );
      for (const m of NOT_MARKER)
        expect(selfhostBootRefusal(m, env), `${env} ${JSON.stringify(m)}`).not.toBeNull();
    }
  });

  it("never calls an exact self-hosted name, an Encore Cloud name or an empty one a lookalike", () => {
    for (const env of [...SELFHOST_ENV_NAMES, ...ENCORE_CLOUD_NAMES, "", undefined, null])
      expect(isSelfhostLookalikeName(env), JSON.stringify(env)).toBe(false);
  });

  it("refuses an ambiguous marker value under any other name", () => {
    for (const env of [...ENCORE_CLOUD_NAMES, "selfhost-dev", ""])
      for (const marker of NOT_MARKER)
        expect(selfhostBootRefusal(marker, env), `${env} ${JSON.stringify(marker)}`).toBe(
          "marker_not_exact",
        );
  });
});
