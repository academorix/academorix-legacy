import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";

import { deviceKeyOf } from "../src/device-key.ts";
import {
  discover,
  parseProbeMatch,
  probeMessage,
  rtspAddress,
  securityHeader,
} from "../src/onvif.ts";

/* ONVIF on the venue's network (ACA-2832), against canned answers: no camera, no socket. */

const match = (uuid: string, xaddr: string, scopes: string) =>
  `<?xml version="1.0"?><SOAP-ENV:Envelope xmlns:SOAP-ENV="http://www.w3.org/2003/05/soap-envelope" xmlns:wsa="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery"><SOAP-ENV:Body><d:ProbeMatches><d:ProbeMatch><wsa:EndpointReference><wsa:Address>urn:uuid:${uuid}</wsa:Address></wsa:EndpointReference><d:Types>dn:NetworkVideoTransmitter</d:Types><d:Scopes>${scopes}</d:Scopes><d:XAddrs>${xaddr}</d:XAddrs></d:ProbeMatch></d:ProbeMatches></SOAP-ENV:Body></SOAP-ENV:Envelope>`;

describe("discovery", () => {
  it("the probe asks for network video transmitters", () => {
    const m = probeMessage("1234");
    assert.ok(m.includes("dn:NetworkVideoTransmitter"));
    assert.ok(m.includes("uuid:1234"));
  });

  it("an answer becomes a found camera: a hash of its address, its make and model; the address stays local", () => {
    const cam = parseProbeMatch(
      match(
        "abc",
        "http://192.168.1.20/onvif/device_service",
        "onvif://www.onvif.org/name/Acme onvif://www.onvif.org/hardware/IPC%201 onvif://www.onvif.org/type/video_encoder",
      ),
    );
    assert.equal(cam?.deviceKey, deviceKeyOf("urn:uuid:abc"));
    assert.equal(cam?.deviceKey, createHash("sha256").update("urn:uuid:abc").digest("hex"));
    assert.equal(cam?.manufacturer, "Acme");
    assert.equal(cam?.model, "IPC 1");
    assert.equal(cam?.xaddr, "http://192.168.1.20/onvif/device_service");
  });

  it("anything that is not a camera answer is ignored; a camera answering twice is one camera", async () => {
    assert.equal(parseProbeMatch("<hello/>"), null);
    const answers = [
      match("abc", "http://192.168.1.20/onvif/device_service", ""),
      match("abc", "http://192.168.1.20/onvif/device_service", ""),
      match("def", "http://192.168.1.21/onvif/device_service", ""),
      "not xml",
    ];
    const found = await discover(() => Promise.resolve(answers), 10);
    assert.equal(found.length, 2);
  });
});

describe("the stream address", () => {
  it("the password digest is base64(SHA-1(nonce + created + password))", () => {
    const nonce = Buffer.from("0123456789abcdef");
    const created = new Date("2026-11-12T14:00:00.000Z");
    const h = securityHeader({ username: "admin", password: "pw" }, nonce, created);
    const expected = createHash("sha1")
      .update(Buffer.concat([nonce, Buffer.from(created.toISOString()), Buffer.from("pw")]))
      .digest("base64");
    assert.ok(h.includes(`>${expected}</Password>`));
    assert.ok(!h.includes(">pw<"));
  });

  it("asks the media service for the first profile's RTSP address and puts the login in it, for ffmpeg only", async () => {
    const asked: string[] = [];
    const url = await rtspAddress(
      { xaddr: "http://192.168.1.20/onvif/device_service" },
      { username: "admin", password: "p@ss" },
      (to, xml) => {
        asked.push(to);
        if (xml.includes("GetCapabilities"))
          return Promise.resolve(
            "<tds:Capabilities><tt:Media><tt:XAddr>http://192.168.1.20/onvif/media</tt:XAddr></tt:Media></tds:Capabilities>",
          );
        if (xml.includes("GetProfiles"))
          return Promise.resolve(
            '<trt:GetProfilesResponse><trt:Profiles token="main" fixed="true"></trt:Profiles></trt:GetProfilesResponse>',
          );
        return Promise.resolve(
          "<trt:MediaUri><tt:Uri>rtsp://192.168.1.20:554/stream1?a=1&amp;b=2</tt:Uri></trt:MediaUri>",
        );
      },
    );
    assert.deepEqual(asked, [
      "http://192.168.1.20/onvif/device_service",
      "http://192.168.1.20/onvif/media",
      "http://192.168.1.20/onvif/media",
    ]);
    assert.equal(url, "rtsp://admin:p%40ss@192.168.1.20:554/stream1?a=1&b=2");
  });

  it("a camera with no profile or no RTSP address is refused", async () => {
    await assert.rejects(
      rtspAddress({ xaddr: "http://x" }, { username: "a", password: "b" }, () =>
        Promise.resolve("<x/>"),
      ),
    );
  });
});
