import { describe, expect, it } from "vitest";

import {
  APP_STORE_CATEGORIES,
  APP_STORE_CATEGORY_IDS,
  STORE_CATEGORY_OF_ADD_ON,
  STORE_CATEGORY_OF_INTEGRATION_CATEGORY,
  appStoreCategoryById,
  appStoreCategoryBySlug,
  storeCategoryOfAddOn,
  storeCategoryOfIntegration,
} from "../app-store";
import { INTEGRATIONS } from "../../integrations";
import { ADD_ON_IDS, type AddOnId } from "../../billing/pricing-catalogue";

describe("the Apps store's categories (ACA-2603)", () => {
  it("are the seven of the board, in its order", () => {
    expect(APP_STORE_CATEGORY_IDS).toEqual([
      "grow",
      "money",
      "brand",
      "reach",
      "pitch",
      "developers",
      "room",
    ]);
  });

  it("each has one address segment, unique, lower case words joined by a hyphen", () => {
    const slugs = APP_STORE_CATEGORIES.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
    expect(appStoreCategoryBySlug("reach-families")?.id).toBe("reach");
  });

  it("are sport-agnostic: the sessions category is served as sessions-and-events (CTO ruling 2)", () => {
    expect(appStoreCategoryBySlug("sessions-and-events")?.id).toBe("pitch");
    for (const c of APP_STORE_CATEGORIES)
      expect(c.slug).not.toMatch(/pitch|football|court|field|pool|rink|mat\b/);
  });

  it("finds a category by id or slug, and answers null for anything else", () => {
    for (const c of APP_STORE_CATEGORIES) {
      expect(appStoreCategoryById(c.id)).toEqual(c);
      expect(appStoreCategoryBySlug(c.slug)).toEqual(c);
    }
    expect(appStoreCategoryById("popular")).toBeNull();
    expect(appStoreCategoryBySlug("")).toBeNull();
    expect(appStoreCategoryBySlug(undefined)).toBeNull();
    expect(appStoreCategoryById(null)).toBeNull();
  });

  it("carry an id and an address only: no words, ratings, popularity or install counts", () => {
    for (const c of APP_STORE_CATEGORIES) expect(Object.keys(c).sort()).toEqual(["id", "slug"]);
  });
});

describe("the console mapping", () => {
  it("puts every integration of the console's directory on a store category", () => {
    for (const item of INTEGRATIONS) {
      const category = storeCategoryOfIntegration(item.id);
      expect(category, item.id).not.toBeNull();
      expect(APP_STORE_CATEGORY_IDS).toContain(category);
    }
  });

  it("maps every integration category, each onto one of the seven", () => {
    const used = new Set(INTEGRATIONS.map((i) => i.category));
    for (const c of used) expect(STORE_CATEGORY_OF_INTEGRATION_CATEGORY[c]).toBeDefined();
    for (const target of Object.values(STORE_CATEGORY_OF_INTEGRATION_CATEGORY))
      expect(APP_STORE_CATEGORY_IDS).toContain(target);
  });

  it("files each connector where the board draws it", () => {
    expect(storeCategoryOfIntegration("stripe")).toBe("money");
    expect(storeCategoryOfIntegration("accounting")).toBe("money");
    expect(storeCategoryOfIntegration("unifonic")).toBe("reach");
    expect(storeCategoryOfIntegration("calendar")).toBe("pitch");
    expect(storeCategoryOfIntegration("footbar")).toBe("pitch");
    expect(storeCategoryOfIntegration("webhooks")).toBe("developers");
    expect(storeCategoryOfIntegration("intercom")).toBeNull();
  });

  it("has an answer for every add-on of the price book, and no other key", () => {
    expect(Object.keys(STORE_CATEGORY_OF_ADD_ON).sort()).toEqual([...ADD_ON_IDS].sort());
    const categories = ADD_ON_IDS.map((id) => storeCategoryOfAddOn(id)).filter((c) => c !== null);
    for (const category of categories) expect(APP_STORE_CATEGORY_IDS).toContain(category);
  });

  it("leaves plan parts and capacity out of the store", () => {
    const notApps: readonly AddOnId[] = [
      "basic_look",
      "e_signatures",
      "extra_academy",
      "extra_branch",
      "extra_staff_login",
    ];
    for (const id of notApps) expect(storeCategoryOfAddOn(id)).toBeNull();
    expect(storeCategoryOfAddOn("wearables")).toBe("pitch");
    expect(storeCategoryOfAddOn("payroll")).toBe("money");
    expect(storeCategoryOfAddOn("white_label")).toBe("brand");
  });

  it("leaves no category empty: each holds an add-on or a connector", () => {
    const filled = new Set([
      ...Object.values(STORE_CATEGORY_OF_ADD_ON).filter((c) => c !== null),
      ...INTEGRATIONS.map((i) => storeCategoryOfIntegration(i.id)),
    ]);
    for (const id of APP_STORE_CATEGORY_IDS) expect(filled.has(id), id).toBe(true);
  });
});
