import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../endpoint-registry";
import { endpointSpecs } from "../generated/query-keys";
import { accessKeys } from "./access";
import { auditKeys } from "./audit";
import { settingsFwKeys } from "./settings-fw";
import { siteOfferKeys } from "./site-offers";
import { siteTeamKeys } from "./site-teams";

/*
 * ACA-183: the audit summary and reveal, the custom roles and plain access writes, the settings
 * scope switcher, the website's offer choices and teams page, and the session lock are generated.
 * What carries a target scope (the audit log filter, grants, setting values) stays hand-written
 * and says why.
 */

const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

describe("generated audit, access and settings hooks", () => {
  it("the keys of the hand file are the generated ones", () => {
    expect(auditKeys.summary).toEqual(endpointKey(endpointSpecs.audit.auditSummary, {}));
    expect(accessKeys.customRoles()).toEqual(endpointKey(endpointSpecs.access.customRoles, {}));
    expect(settingsFwKeys.scopes).toEqual(endpointKey(endpointSpecs.settingsFw.settingsScopes, {}));
    expect(siteOfferKeys.choices).toEqual(
      endpointKey(endpointSpecs.marketing.siteOfferChoices, {}),
    );
    expect(siteTeamKeys.page).toEqual(endpointKey(endpointSpecs.marketing.siteTeams, {}));
  });

  it("an access write refreshes access and me; a reveal refreshes the audit log", () => {
    for (const w of [
      endpointSpecs.access.createCustomRole,
      endpointSpecs.access.updateCustomRole,
      endpointSpecs.access.changeAccessGrant,
    ])
      expect(invalidationKeys(w)).toEqual([["access"], ["me"]]);
    expect(invalidationKeys(endpointSpecs.audit.revealAuditEvent)).toEqual([["audit"]]);
  });

  it("the session lock state is never stale and locking refreshes it", () => {
    const gen = read("../generated/hooks/session-lock.ts");
    expect(gen).toContain("staleTime: 0");
    expect(invalidationKeys(endpointSpecs.sessionLock.lockSession)).toEqual([["session-lock"]]);
    expect(invalidationKeys(endpointSpecs.identity.confirmSecondFactorWithPasskey)).toEqual([
      ["me"],
    ]);
  });

  it("the hand files keep what carries a scope, each with a reason", () => {
    for (const file of ["audit.tsx", "access.tsx", "settings-fw.tsx", "site-teams.tsx"])
      expect(read(file)).toContain("Stays here, with its reason");
  });
});
