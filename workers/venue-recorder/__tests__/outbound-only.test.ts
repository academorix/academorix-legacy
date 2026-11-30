import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { HttpsCloud, uploadUrl } from "../src/cloud.ts";
import { assertOutboundOnly } from "../src/outbound.ts";

/*
 * Outbound only (ACA-2832, DPIA addendum T4): the box never accepts a connection. The cloud address must be https
 * and public; the code has no server, no listen and no explicit bind; the image's firewall drops every incoming
 * connection it did not start.
 */

const root = fileURLToPath(new URL("..", import.meta.url));

describe("outbound only", () => {
  it("the Academorix address must be public https, without a login or a query", () => {
    assert.equal(assertOutboundOnly("https://api.academorix.com").hostname, "api.academorix.com");
    for (const bad of [
      "http://api.academorix.com",
      "https://user:pw@api.academorix.com",
      "https://localhost:4000",
      "https://192.168.1.10",
      "https://10.0.0.5",
      "https://172.20.1.1",
      "https://api.academorix.com/?x=1",
      "ftp://api.academorix.com",
      "not a url",
    ])
      assert.throws(() => assertOutboundOnly(bad), bad);
    assert.throws(() => new HttpsCloud("http://api.academorix.com"));
  });

  it("an upload link must be https, absolute or on the API's own host", () => {
    const api = new URL("https://api.academorix.com/");
    assert.equal(
      uploadUrl("https://storage.example/u?sig=1", api),
      "https://storage.example/u?sig=1",
    );
    assert.equal(
      uploadUrl("/file-uploads/tok", api),
      "https://api.academorix.com/file-uploads/tok",
    );
    assert.throws(() => uploadUrl("http://storage.example/u", api));
  });

  it("the recorder's code opens no server and listens on no port", () => {
    const src = join(root, "src");
    for (const f of readdirSync(src).filter((x) => x.endsWith(".ts"))) {
      const text = readFileSync(join(src, f), "utf8");
      for (const banned of [
        "createServer",
        ".listen(",
        ".bind(",
        "node:http'",
        'node:http"',
        "node:net",
        "0.0.0.0",
      ])
        assert.ok(!text.includes(banned), `${f} contains ${banned}`);
    }
  });

  it("the image's firewall drops incoming connections and allows only answers and camera discovery replies", () => {
    const nft = readFileSync(join(root, "image", "nftables.conf"), "utf8");
    assert.match(nft, /chain input \{[\s\S]*policy drop;/);
    assert.match(nft, /ct state established,related accept/);
    assert.doesNotMatch(nft, /tcp dport/);
  });
});
