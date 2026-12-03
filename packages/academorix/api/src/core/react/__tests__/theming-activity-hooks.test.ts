import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { activityKeys, recordKeys } from "../activity";
import { appearanceAfter, themingKeys } from "../theming";

/*
 * ACA-183: the theming reads, and the activity lookups, QR and comment writes, are generated. The
 * theming keys are the generated ones, so the hand-written writes that put their answer into the
 * cache (`setQueryData`) still hit the read; a comment write refreshes every thread.
 */

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("generated theming and activity hooks", () => {
  it("themingKeys are the generated keys, so a write that sets the cache reaches the read", () => {
    expect(themingKeys.tenant).toEqual(endpointKey(endpointSpecs.theming.tenantTheme, {}));
    expect(themingKeys.appearance).toEqual(endpointKey(endpointSpecs.theming.myAppearance, {}));
    expect(themingKeys.draft).toEqual(endpointKey(endpointSpecs.theming.themeDraft, {}));
  });

  it("the theming reads keep their freshness: a minute, five minutes, no focus refetch", () => {
    const gen = read("../../generated/hooks/theming.ts");
    expect(gen).toContain("staleTime: 60000");
    expect(gen).toContain("staleTime: 300000");
    expect(gen).toContain("refetchOnWindowFocus: false");
  });

  it("the four theming writes are generated: they refresh theming, the theme also the tenancy snapshot", () => {
    const E = endpointSpecs.theming;
    expect(invalidationKeys(E.saveTenantTheme)).toEqual(
      expect.arrayContaining([["theming"], ["tenant"]]),
    );
    for (const w of [E.saveMyAppearance, E.stageThemeDraft, E.discardThemeDraft])
      expect(invalidationKeys(w)).toEqual([["theming"]]);
    const gen = read("../../generated/hooks/theming.ts");
    for (const name of [
      "SaveTenantTheme",
      "SaveMyAppearance",
      "StageThemeDraft",
      "DiscardThemeDraft",
    ])
      expect(gen).toMatch(new RegExp(`use${name}Mutation = <C = unknown>`));
    // what the screen adds (the answer in the cache, the optimistic appearance) rides the typed callbacks
    expect(read("../theming.tsx")).not.toContain("useMutation(");
  });

  it("the appearance shown at once is what was there with the fields the person changed", () => {
    const prev = { mode: "dark", preset: "club", textSize: "lg", updatedAt: "2026-11-30" };
    expect(appearanceAfter(prev, { mode: "light" })).toEqual({ ...prev, mode: "light" });
    expect(appearanceAfter(prev, { preset: "academy", textSize: "md" })).toEqual({
      ...prev,
      preset: "academy",
      textSize: "md",
    });
    // nothing saved yet: the defaults, with only what was changed on top
    expect(appearanceAfter(null, { mode: "dark" })).toEqual({
      mode: "dark",
      preset: "academy",
      textSize: "md",
      updatedAt: "",
    });
    expect(appearanceAfter(undefined, undefined)).toEqual(appearanceAfter(null, {}));
    // an empty field does not wipe the stored one
    expect(appearanceAfter(prev, { mode: "" })).toEqual(prev);
  });

  it("a comment write refreshes every thread and the audit log; a QR write the records", () => {
    const E = endpointSpecs.activity;
    for (const w of [
      E.addActivityComment,
      E.editActivityComment,
      E.setActivityCommentState,
      E.setActivityReaction,
    ])
      expect(invalidationKeys(w)).toEqual([["activity"], ["audit"]]);
    for (const w of [E.issueRecordQr, E.revokeRecordQr])
      expect(invalidationKeys(w)).toEqual([["records"]]);
    expect(activityKeys.thread("athlete", "ath_1")[0]).toBe("activity");
  });

  it("the QR list and the display-id lookup sit under records and are not retried", () => {
    const E = endpointSpecs.activity;
    expect(endpointKey(E.recordQrTokens, {})[0]).toBe("records");
    expect(recordKeys.qr("ath_1")).toEqual(endpointKey(E.recordQrTokens, { publicId: "ath_1" }));
    const gen = read("../../generated/hooks/activity.ts");
    expect(gen.match(/retry: false/g)?.length).toBe(2);
    expect(gen).toContain("staleTime: Infinity");
  });

  it("the hand files keep what cannot be generated, each with a reason", () => {
    expect(read("../theming.tsx")).toContain("Stays here, with its reason");
    expect(read("../activity.tsx")).toContain("Stays here, with its reason");
  });
});
