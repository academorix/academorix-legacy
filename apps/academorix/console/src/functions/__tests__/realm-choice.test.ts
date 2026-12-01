import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  landingAfterSignIn,
  preferredRealm,
  readRealmChoice,
  realmName,
  realmOpenUrl,
  realmRoleKey,
  REALM_CHOICE_KEY,
  shouldChooseRealm,
  writeRealmChoice,
  type RealmPlace,
} from "../realm-choice";

/* "Choose where to go" (board AuthRealmStates E; realm-choice.ts). */

const place = (over: Partial<RealmPlace> & Pick<RealmPlace, "kind" | "id">): RealmPlace => ({
  name: over.id,
  names: null,
  role: "member",
  host: null,
  logoUrl: null,
  ...over,
});

const elite = place({
  kind: "academy",
  id: "ten_elite",
  name: "Elite Sports Academy",
  role: "coach",
  host: "elitesports.academorix.com",
});
const nysa = place({
  kind: "authority",
  id: "aut_nysa",
  name: "NYSA Oversight",
  names: { en: "NYSA Oversight", ar: "رقابة نيسا" },
  role: "auditor",
  host: "oversight.nysa.example",
});

describe("when to ask", () => {
  it("asks a person with an academy and an authority place", () => {
    assert.equal(shouldChooseRealm([elite, nysa]), true);
  });

  it("asks for an academy and an organization too", () => {
    assert.equal(
      shouldChooseRealm([elite, place({ kind: "organization", id: "acc_elite" })]),
      true,
    );
  });

  it("never asks for one place, or for academies alone (the console's own switcher)", () => {
    assert.equal(shouldChooseRealm([elite]), false);
    assert.equal(shouldChooseRealm([]), false);
    assert.equal(shouldChooseRealm([elite, place({ kind: "academy", id: "ten_zayed" })]), false);
  });
});

describe("where a place opens", () => {
  it("on its own address over https", () => {
    assert.equal(realmOpenUrl(elite), "https://elitesports.academorix.com/");
    assert.equal(realmOpenUrl(nysa), "https://oversight.nysa.example/");
  });

  it("nowhere without a clean host", () => {
    assert.equal(realmOpenUrl({ host: null }), null);
    assert.equal(realmOpenUrl({ host: "javascript:alert(1)" }), null);
    assert.equal(realmOpenUrl({ host: "https://evil.example/x" }), null);
  });
});

describe("which place is picked first", () => {
  it("the remembered one while it is listed and can open, else the first that can", () => {
    assert.equal(preferredRealm([elite, nysa], "aut_nysa"), "aut_nysa");
    assert.equal(preferredRealm([elite, nysa], "aut_gone"), "ten_elite");
    assert.equal(
      preferredRealm([place({ kind: "academy", id: "ten_new" }), nysa], null),
      "aut_nysa",
    );
    assert.equal(preferredRealm([], null), null);
  });
});

describe("words", () => {
  it("names an authority in the reader's language, else English", () => {
    assert.equal(realmName(nysa, "ar"), "رقابة نيسا");
    assert.equal(realmName(nysa, "ru"), "NYSA Oversight");
    assert.equal(realmName(elite, "ar"), "Elite Sports Academy");
  });

  it("words the role from the catalogue, by kind", () => {
    assert.equal(realmRoleKey(elite), "console.shell.role.coach");
    assert.equal(
      realmRoleKey({ kind: "organization", role: "owner" }),
      "console.settings.organization.role.owner",
    );
    assert.equal(realmRoleKey(nysa), "auth.realm.choose.authorityRole.auditor");
    assert.equal(realmRoleKey({ kind: "academy", role: "member" }), "auth.realm.choose.member");
    assert.equal(
      realmRoleKey({ kind: "authority", role: "Bad Role!" }),
      "auth.realm.choose.member",
    );
  });
});

describe("Open this one first next time", () => {
  it("remembers a place id on this device, and forgets it", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    writeRealmChoice(storage, "aut_nysa");
    assert.equal(store.get(REALM_CHOICE_KEY), "aut_nysa");
    assert.equal(readRealmChoice(storage), "aut_nysa");
    writeRealmChoice(storage, null);
    assert.equal(readRealmChoice(storage), null);
  });

  it("reads nothing from blocked or odd storage", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
    };
    assert.equal(readRealmChoice(blocked), null);
    assert.equal(readRealmChoice({ getItem: () => "<script>" }), null);
    assert.equal(readRealmChoice(null), null);
  });
});

describe("where a platform sign-in lands", () => {
  it("the chooser for the plain start on the platform's own sign-in", () => {
    assert.equal(landingAfterSignIn("/", { platform: true, workspaceHint: null }), "/realms");
  });

  it("where it was going otherwise", () => {
    assert.equal(
      landingAfterSignIn("/athletes", { platform: true, workspaceHint: null }),
      "/athletes",
    );
    assert.equal(landingAfterSignIn("/", { platform: true, workspaceHint: "elite" }), "/");
    assert.equal(landingAfterSignIn("/", { platform: false, workspaceHint: null }), "/");
  });
});
