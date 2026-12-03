import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointKeys, endpointSpecs } from "../../generated/query-keys";
import { websiteKeys } from "../website";

/*
 * ACA-183: the Website editor (website.tsx), the website revamp (website-revamp.tsx) and the Ops
 * website content (ops-website.tsx) are generated. The reads keep their key roots, so the hand-
 * written writes that refresh "marketing" still reach them; the editor's autosave refreshes no read.
 */

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("generated website editor hooks", () => {
  it("the editor read keeps the marketing root, and websiteKeys are the generated keys", () => {
    const E = endpointSpecs.websiteEditor;
    expect(endpointKey(E.siteEditorV2, {})[0]).toBe("marketing");
    expect(websiteKeys.editor).toEqual(endpointKey(E.siteEditorV2, {}));
    expect(websiteKeys.version("v1")).toEqual(endpointKey(E.siteVersion, { id: "v1" }));
    expect(websiteKeys.references("team")).toEqual(
      endpointKey(E.siteReferencesFor, { kind: "team" }),
    );
  });

  it("the autosave, the restore and the share image refresh no read; a publish refreshes the editor", () => {
    const E = endpointSpecs.websiteEditor;
    for (const w of [E.saveSiteV2, E.restoreSiteVersion, E.attachSiteShareImage])
      expect(invalidationKeys(w)).toEqual([["siteAnswers"]]);
    for (const w of [E.publishSiteV2, E.revertSiteV2, E.unpublishSite])
      expect(invalidationKeys(w)).toEqual(
        expect.arrayContaining([["websiteEditor"], ["marketing"]]),
      );
  });

  it("the save, publish, revert and restore hooks take the screen's own onSuccess", () => {
    const gen = read("../../generated/hooks/website-editor.ts");
    expect(gen.match(/Takes the screen's own `onSuccess`/g)?.length).toBe(4);
  });
});

describe("generated website revamp hooks", () => {
  const E = endpointSpecs.websiteRevamp;

  it("each root keeps where it was: marketing, competition for results, tenancy for the hub", () => {
    for (const s of [E.siteNews, E.siteSchedule, E.widgetKeys, E.siteImages])
      expect(endpointKey(s, {})[0]).toBe("marketing");
    expect(endpointKey(E.siteResultTeams, {})[0]).toBe("competition");
    expect(endpointKey(E.orgSiteHub, {})[0]).toBe("tenancy");
  });

  it("a results write refreshes only the competition reads, a hub write only the hub's root", () => {
    expect(invalidationKeys(E.saveTeamSite)).toEqual([["websiteResults"], ["competition"]]);
    expect(invalidationKeys(E.saveOrgSiteHub)).toEqual([["orgSiteHub"], ["tenancy"]]);
    expect(invalidationKeys(E.createSiteNews)).toEqual([["websiteRevamp"], ["marketing"]]);
  });

  it("a bare id and the fields the hook fills in keep the shape screens call them with", () => {
    const gen = read("../../generated/hooks/website-revamp.ts");
    expect(gen).toContain("`mutate` takes the bare `id`");
    expect(gen).toContain('(id: In<"deleteSiteNews">["id"]) => ({ id })');
    expect(gen).toContain("at: input.at ?? null");
    expect(gen).toContain("sites: input.sites ?? []");
    expect(gen).toContain("reason: input.reason ?? null");
  });

  it("the keys of the cache writes are the generated read keys", () => {
    expect(endpointKeys.websiteRevamp.siteNews()).toEqual(endpointKey(E.siteNews, {}));
    expect(endpointKeys.websiteRevamp.teamSite("tea_1")).toEqual(
      endpointKey(E.teamSite, { teamId: "tea_1" }),
    );
  });
});

describe("generated ops website hooks", () => {
  const E = endpointSpecs.opsWebsite;

  it("every read and write sits under one ops-website root", () => {
    const all = Object.values(E);
    const reads = all.filter((s) => s.method === "GET");
    const writes = all.filter((s) => s.method !== "GET");
    expect(reads.map((s) => endpointKey(s, {})[0])).toEqual(reads.map(() => "ops-website"));
    expect(writes.map((s) => invalidationKeys(s))).toEqual(writes.map(() => [["ops-website"]]));
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  it("the hand file keeps the bulk import and the export, each with a reason", () => {
    const src = read("../ops-website.tsx");
    expect(src).toContain("Stays here, with its reason");
    for (const name of ["useOpsImportSiteWords", "useOpsExportSiteTemplate"])
      expect(src).toContain(`export function ${name}`);
  });
});
