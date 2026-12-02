#!/usr/bin/env node
/* The phone app's link files on the sign-in host (ACA-2726): the OAuth consent link
 * (`/oauth/authorize`) opens the app's consent sheet; nothing else on any host does. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  APP_LINK_PATH,
  APPLE_APP_ID,
  appLinks,
  certFingerprints,
} from "../../src/worker/app-links.ts";

const APEX = "academorix.com";
const CERT = Array.from({ length: 32 }, (_, i) =>
  i.toString(16).padStart(2, "0").toUpperCase(),
).join(":");
const at = (href) => new URL(href);

test("the sign-in host serves the Apple file for the consent path only", async () => {
  const res = appLinks(
    at("https://auth.academorix.com/.well-known/apple-app-site-association"),
    APEX,
    "",
  );
  assert.ok(res);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /application\/json/);
  const body = await res.json();
  assert.deepEqual(body.applinks.details, [
    { appIDs: [APPLE_APP_ID], components: [{ "/": APP_LINK_PATH }] },
  ]);
  assert.equal(APP_LINK_PATH, "/oauth/authorize");
  assert.equal(body.webcredentials, undefined);
});

test("the Android file lists the signing certificates, or is 404 without a valid one", async () => {
  const none = appLinks(
    at("https://auth.academorix.com/.well-known/assetlinks.json"),
    APEX,
    undefined,
  );
  assert.equal(none?.status, 404);
  const junk = appLinks(
    at("https://auth.academorix.com/.well-known/assetlinks.json"),
    APEX,
    "nope, 12:34",
  );
  assert.equal(junk?.status, 404);
  const ok = appLinks(
    at("https://auth.academorix.com/.well-known/assetlinks.json"),
    APEX,
    ` ${CERT.toLowerCase()} , bad`,
  );
  assert.equal(ok?.status, 200);
  const [entry] = await ok.json();
  assert.deepEqual(entry.relation, ["delegate_permission/common.handle_all_urls"]);
  assert.equal(entry.target.package_name, "app.academorix.mobile");
  assert.deepEqual(entry.target.sha256_cert_fingerprints, [CERT]);
});

test("other hosts and paths are left alone (null)", () => {
  for (const href of [
    "https://console.academorix.com/.well-known/apple-app-site-association",
    "https://falcons.academorix.com/.well-known/assetlinks.json",
    "https://auth.academorix.com/oauth/authorize?client_id=x",
    "https://auth.academorix.com/.well-known/openid-configuration",
    "https://auth.example.com/.well-known/apple-app-site-association",
  ])
    assert.equal(appLinks(at(href), APEX, CERT), null, href);
  // No host map (dev, previews): never served.
  assert.equal(
    appLinks(at("https://auth./.well-known/apple-app-site-association"), "", CERT),
    null,
  );
});

test("certFingerprints keeps upper-case 32-byte values only", () => {
  assert.deepEqual(certFingerprints(`${CERT.toLowerCase()},AB:CD`), [CERT]);
  assert.deepEqual(certFingerprints(undefined), []);
});
