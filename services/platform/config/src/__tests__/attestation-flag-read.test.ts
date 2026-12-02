import { ATTESTATIONS } from "@academorix/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { configAcademy, idem, operatorAuth, type ConfigAcademy } from "./test-world";

/*
 * An attestation flag switched on for the platform never takes the flag store down (ACA-2630, 22d
 * round 4b). The ledger read bound a JavaScript array to `ANY(?::text[])`, which Postgres refused
 * (42601), so while `video.privacy.assessmentSigned` or `ai.anthropic.globalAssessed` was on every
 * flag read served the catalogue only (`source: "defaults"`): an academy's module OFF stopped
 * refusing at the server gates and the AI kill switch read off. With the flag on here, an academy's
 * override still answers from the store, and the Ops console's attestation list answers.
 */

const KEY = "video.privacy.assessmentSigned";
const op = operatorAuth();

const setAttestation = (value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
      key: KEY,
      value,
      reason: "owner signed the video assessment (store read test)",
      ...(value === true ? { attestedVersion: ATTESTATIONS[KEY].version } : {}),
    },
    { authData: op },
  );

const setMessages = (tenantId: string, value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      key: "messages",
      value,
      tenantId,
      reason: "attestation store read test",
    },
    { authData: op },
  );

describe("flag reads with an attestation flag switched on for the platform", () => {
  let A: ConfigAcademy;

  beforeAll(async () => {
    A = await configAcademy("attread");
    await setAttestation(true);
    await setMessages(A.tenantId, false);
  });

  afterAll(async () => {
    await setMessages(A.tenantId, null);
    await setAttestation(null);
  });

  it("the attestation flag itself reads on from the store", async () => {
    expect(await config.platformCapabilityFlag({ key: KEY })).toEqual({
      on: true,
      source: "store",
    });
  });

  it("an academy's override OFF reads off from the store (a server gate refuses it)", async () => {
    // Config's moduleFlag answers the module's global kill switch with the flag (22d round 4,
    // CTO ruling 30 Nov): additive to { on, source }, and clear here (no global OFF stored). The
    // academy's own OFF says so with academyOff (the platform's kill switch does not).
    expect(await config.moduleFlag({ key: "messages" }, { authData: A.owner })).toEqual({
      on: false,
      source: "store",
      killSwitch: "clear",
      academyOff: true,
    });
  });

  it("a module with no override reads its catalogue default from the store", async () => {
    expect(await config.moduleFlag({ key: "community" }, { authData: A.owner })).toMatchObject({
      source: "store",
    });
  });

  it("a capability read (the AI engine's hot path) answers from the store", async () => {
    expect(
      (await config.capabilityValues({ keys: ["academyBranding"] }, { authData: A.owner })).source,
    ).toBe("store");
  });

  it("the Ops console's attestation list answers, with the record in force", async () => {
    const { attestations } = await config.listFlagAttestations({ authData: op });
    expect(attestations.find((x) => x.key === KEY)).toMatchObject({ key: KEY, status: "current" });
  });
});
