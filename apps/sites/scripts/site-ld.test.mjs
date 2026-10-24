/** Row 11.4: the academy site's SportsOrganization JSON-LD. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { academyLd, ldJson } from "../lib/ld.ts";

const site = (sections) => ({
  defaultLocale: "en",
  menus: { header: [], footer: [] },
  pages: [{ path: "/", title: { en: "Falcons" }, sections }],
  seo: { description: { en: "Football for ages 5-16", ar: "كرة القدم" } },
});

test("a SportsOrganization with the first contact section's details", () => {
  const ld = academyLd({
    name: "Falcons FC",
    logo: "https://cdn.example/logo.png",
    url: "https://falcons.example/",
    locale: "ar",
    site: site([
      { kind: "hero", title: { en: "Falcons" } },
      {
        kind: "contact",
        email: "hi@falcons.example",
        phone: "+971 4 000 0000",
        address: { en: "Dubai" },
      },
    ]),
  });
  assert.equal(ld["@context"], "https://schema.org");
  assert.equal(ld["@type"], "SportsOrganization");
  assert.equal(ld.name, "Falcons FC");
  assert.equal(ld.url, "https://falcons.example/");
  assert.equal(ld.logo, "https://cdn.example/logo.png");
  assert.equal(ld.description, "كرة القدم");
  assert.equal(ld.email, "hi@falcons.example");
  assert.equal(ld.telephone, "+971 4 000 0000");
  assert.equal(ld.address, "Dubai"); // falls back to the default language
});

test("missing details are left out, never empty", () => {
  const ld = academyLd({
    name: "A",
    logo: null,
    url: "https://a.example/",
    locale: "en",
    site: { ...site([]), seo: {} },
  });
  assert.deepEqual(Object.keys(ld).sort(), ["@context", "@type", "name", "url"]);
});

test("ld+json text can never close the script tag", () => {
  const out = ldJson({ name: "</script><script>alert(1)</script>" });
  assert.equal(out.includes("<"), false);
  assert.equal(JSON.parse(out).name, "</script><script>alert(1)</script>");
});
