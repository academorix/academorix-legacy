import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { OWN_HOSTS, internalHref, isAppScheme, isExternal } from "../link-url.ts";

describe("isExternal", () => {
  it("is true for another host, including the site's own subdomains", () => {
    assert.equal(isExternal("https://www.google.com/maps/place/x"), true);
    assert.equal(isExternal("https://console.academorix.com/sign-in"), true);
    assert.equal(isExternal("https://status.academorix.com"), true);
    assert.equal(isExternal("https://help.academorix.com/en"), true);
    assert.equal(isExternal("http://example.org"), true);
    assert.equal(isExternal("//cdn.example.org/a"), true);
    assert.equal(isExternal("HTTPS://Example.org"), true);
  });

  it("is false for paths, anchors, queries and the site's own host", () => {
    assert.equal(isExternal("/pricing"), false);
    assert.equal(isExternal("/ar/pricing?x=1#top"), false);
    assert.equal(isExternal("#faq"), false);
    assert.equal(isExternal("?tab=2"), false);
    assert.equal(isExternal("https://academorix.com/pricing"), false);
    assert.equal(isExternal("https://www.academorix.com/"), false);
    assert.equal(isExternal("https://ACADEMORIX.com/x"), false);
  });

  it("is false for mailto, tel and sms", () => {
    assert.equal(isExternal("mailto:hello@academorix.com"), false);
    assert.equal(isExternal("tel:+97150000000"), false);
    assert.equal(isExternal("sms:+97150000000"), false);
  });

  it("treats an absolute URL that does not parse as leaving the site", () => {
    assert.equal(isExternal("https://"), true);
  });

  it("takes the host list as an argument", () => {
    assert.equal(isExternal("https://staging.example.test/x", ["staging.example.test"]), false);
    assert.equal(isExternal("https://academorix.com/x", ["staging.example.test"]), true);
  });
});

describe("isAppScheme", () => {
  it("names the links that open the person's own app", () => {
    assert.equal(isAppScheme("mailto:a@b.c"), true);
    assert.equal(isAppScheme(" tel:123"), true);
    assert.equal(isAppScheme("/mailto"), false);
    assert.equal(isAppScheme("https://x.y"), false);
  });
});

describe("internalHref", () => {
  it("turns the site's own absolute links into paths and leaves the rest", () => {
    assert.equal(internalHref("https://academorix.com/pricing#x?y"), "/pricing#x?y");
    assert.equal(internalHref("https://www.academorix.com"), "/");
    assert.equal(internalHref("https://academorix.com/a?b=1"), "/a?b=1");
    assert.equal(internalHref("/pricing"), "/pricing");
    assert.equal(
      internalHref("https://console.academorix.com/x"),
      "https://console.academorix.com/x",
    );
    assert.equal(internalHref("mailto:a@b.c"), "mailto:a@b.c");
  });

  it("exports the site's hosts", () => {
    assert.ok(OWN_HOSTS.includes("academorix.com"));
  });
});
