import { describe, expect, it } from "vitest";

import { endpointKey } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { heldInviteKeys } from "../held-invites";

/*
 * ACA-183: the held-invite count is generated. It keeps the "invites" key root the family-invite
 * writes refresh, so sending or revoking an invite updates the count.
 */

const E = endpointSpecs.heldInvites;

describe("generated held-invites hook", () => {
  it("the count is keyed under the invites root", () => {
    expect(endpointKey(E.heldInviteCount, {}).slice(0, 2)).toEqual(["invites", "heldCount"]);
  });

  it("heldInviteKeys.count is the generated key", () => {
    expect(heldInviteKeys.count).toEqual(endpointKey(E.heldInviteCount, {}));
  });
});
