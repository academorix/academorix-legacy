import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { organizationKeys } from "../organizations";

/*
 * ACA-183: the organization reads are generated. Every key sits under "organizations", and the
 * members read is not retried (permission_denied is an answer, not a blip).
 */

const E = endpointSpecs.organizations;
const gen = readFileSync(
  new URL("../../generated/hooks/organizations.ts", import.meta.url),
  "utf8",
);

describe("generated organizations hooks", () => {
  it("every read sits under the organizations root, each under its own name", () => {
    const specs = Object.values(E);
    expect(specs.length).toBe(3);
    const prefixes = specs.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of specs) expect(endpointKey(s, {})[0]).toBe("organizations");
  });

  it("organizationKeys are the generated keys", () => {
    expect(organizationKeys.home("org_1")).toEqual(
      endpointKey(E.organizationHome, { id: "org_1" }),
    );
    expect(organizationKeys.members("org_1")).toEqual(
      endpointKey(E.organizationMembers, { id: "org_1" }),
    );
    expect(organizationKeys.mine).toEqual(endpointKey(E.myOrganizations, {}));
  });

  it("the members read waits for an id and is not retried", () => {
    const members = gen.slice(gen.indexOf("export const useOrganizationMembers"));
    expect(members).toContain("enabled: id != null");
    expect(members).toContain("retry: false");
  });
});
