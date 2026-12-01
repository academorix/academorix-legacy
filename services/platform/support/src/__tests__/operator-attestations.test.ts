import { ATTESTATION_KEYS, ATTESTATIONS, isAttestationKey } from "@academorix/api";
import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import { idem } from "../../../service-kit/testing";
import { attestationTrailBody } from "../modules/support/actions/operator-console.action";
import { supportWorld, type SupportWorld } from "../contracts/testing/test-world";

/*
 * ACA-2587 on the Ops console's side: the flag list carries each attestation's statement, version
 * and status; switching one on needs the version the operator confirmed; the operator trail keeps
 * ids and the version, never the reason. `ai.anthropic.globalAssessed` is used here (the config
 * suite walks `video.privacy.assessmentSigned` through its whole life), and nothing below depends
 * on its status at a given moment, because the AI suite switches it too.
 */

const KEY = "ai.anthropic.globalAssessed";
const NOW = ATTESTATIONS[KEY].version;
const REASON = "The DPO signed the global inference revision";
const ATTESTATION_ID =
  /attestation [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\)$/;

describe("attestationTrailBody", () => {
  it("names the key, the version and the record id, and nothing else", () => {
    expect(
      attestationTrailBody(KEY, { id: "0193-x", state: "attested", version: "2026-11-25" }),
    ).toBe(`${KEY} attested at version 2026-11-25 (attestation 0193-x)`);
    expect(
      attestationTrailBody(KEY, { id: "0193-y", state: "withdrawn", version: "2026-11-25" }),
    ).toBe(`${KEY} withdrawn, version 2026-11-25 was in force (attestation 0193-y)`);
  });
});

describe("attestation flags in the Ops console (ACA-2587)", () => {
  let W: SupportWorld;

  beforeAll(async () => {
    W = await supportWorld("supatt");
  });

  it("the flag list carries every attestation's statement, version and status; other flags none", async () => {
    const { flags } = await support.operatorFlags({ authData: W.operator });
    for (const key of ATTESTATION_KEYS) {
      const f = flags.find((x) => x.key === key);
      expect(f?.attestation, key).toMatchObject({
        document: ATTESTATIONS[key].document,
        version: ATTESTATIONS[key].version,
        statement: ATTESTATIONS[key].statement,
      });
      expect(["current", "legacy", "stale", "off"]).toContain(f?.attestation?.status);
    }
    const others = flags.filter((f) => !isAttestationKey(f.key));
    expect(others.length).toBeGreaterThan(0);
    expect(others.every((f) => f.attestation === null)).toBe(true);
  });

  it("switching an attestation on without the confirmed version is refused", async () => {
    const e = await support
      .setGlobalFlag(
        { idempotencyKey: idem(), key: KEY, value: true, reason: REASON },
        { authData: W.operator },
      )
      .then(
        () => null,
        (x: { code?: string; details?: unknown }) => x,
      );
    expect(e?.code).toBe("invalid_argument");
    expect(errorCodeOf(e?.details)).toBe("config_attestation_version_required");
  });

  it("an older version is refused, so the console reloads the statement", async () => {
    const e = await support
      .setGlobalFlag(
        {
          idempotencyKey: idem(),
          key: KEY,
          value: true,
          reason: REASON,
          attestedVersion: "2001-01-01",
        },
        { authData: W.operator },
      )
      .then(
        () => null,
        (x: { code?: string; details?: unknown }) => x,
      );
    expect(e?.code).toBe("failed_precondition");
    expect(errorCodeOf(e?.details)).toBe("config_attestation_version_stale");
  });

  it("attesting and withdrawing leave trail rows with ids and the version, never the reason", async () => {
    const as = { authData: W.operator };
    await expect(
      support.setGlobalFlag(
        { idempotencyKey: idem(), key: KEY, value: true, reason: REASON, attestedVersion: NOW },
        as,
      ),
    ).resolves.toEqual({ key: KEY, value: true });
    await expect(
      support.setGlobalFlag({ idempotencyKey: idem(), key: KEY, value: null, reason: REASON }, as),
    ).resolves.toEqual({ key: KEY, value: null });

    const { entries } = await support.operatorChangeHistory({ source: "trail", key: KEY }, as);
    const mine = entries.filter((e) => e.actorId === W.operator.userID);
    const attested = mine.find((e) => e.action === "flag_attestation.attested");
    const withdrawn = mine.find((e) => e.action === "flag_attestation.withdrawn");
    expect(attested?.reason).toMatch(
      new RegExp(`^${KEY.replace(/\./g, "\\.")} attested at version ${NOW} `),
    );
    expect(attested?.reason).toMatch(ATTESTATION_ID);
    expect(withdrawn?.reason).toMatch(ATTESTATION_ID);
    for (const e of [attested, withdrawn]) {
      expect(e?.tenantId).toBeNull();
      expect(JSON.stringify(e)).not.toContain(REASON);
    }
    // An attestation write is not also logged as a plain flag override.
    expect(mine.some((e) => e.action === "feature_flag.overridden")).toBe(false);
  });
});
